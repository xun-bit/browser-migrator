import fs from 'node:fs/promises';
import path from 'node:path';
import { CategoryMigrationResult, CategoryScanStats } from '../../shared/types';
import {
  getTableColumns,
  openSqliteFile,
  queryAll,
  saveSqliteFile,
  tableExists,
} from '../db/sqlite';

export async function scanFavicons(sourceProfilePath: string): Promise<CategoryScanStats> {
  const srcPath = path.join(sourceProfilePath, 'Favicons');
  try {
    await fs.access(srcPath);
    const db = await openSqliteFile(srcPath);
    try {
      const iconCount = tableExists(db, 'favicons')
        ? Number(queryAll<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM favicons')[0]?.c ?? 0)
        : 0;
      return {
        available: iconCount > 0,
        count: iconCount,
        detail: `${iconCount} 个网站图标缓存`,
      };
    } finally {
      db.close();
    }
  } catch {
    return {
      available: false,
      count: 0,
      detail: '未检测到网站图标数据库',
    };
  }
}

export async function migrateFavicons(
  sourceProfilePath: string,
  targetProfilePath: string,
): Promise<CategoryMigrationResult> {
  const srcPath = path.join(sourceProfilePath, 'Favicons');
  const dstPath = path.join(targetProfilePath, 'Favicons');

  try {
    await fs.access(srcPath);
  } catch {
    return {
      category: 'favicons',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有 Favicons 数据库，已跳过',
      warnings: [],
    };
  }

  let dstExists = true;
  try {
    await fs.access(dstPath);
  } catch {
    dstExists = false;
  }

  if (!dstExists) {
    await fs.mkdir(targetProfilePath, { recursive: true });
    await fs.copyFile(srcPath, dstPath);
    const stats = await scanFavicons(targetProfilePath);
    return {
      category: 'favicons',
      status: 'success',
      migratedCount: stats.count,
      skippedCount: 0,
      message: `已直接初始化迁移 ${stats.count} 个网站图标`,
      warnings: [],
    };
  }

  const srcDb = await openSqliteFile(srcPath);
  let dstDb: Awaited<ReturnType<typeof openSqliteFile>>;
  try {
    dstDb = await openSqliteFile(dstPath);
    // Run full quick_check across all tables & indexes (Chrome's Favicons cache can have corrupt pages in bitmaps/mapping)
    const checkRows = queryAll<{ quick_check?: string }>(dstDb, 'PRAGMA quick_check');
    if (checkRows[0]?.quick_check !== 'ok') {
      dstDb.close();
      throw new Error('database disk image is malformed');
    }
  } catch {
    // Favicons is a replaceable icon cache; rebuild cleanly from source DB
    try {
      await saveSqliteFile(srcDb, dstPath);
      const stats = await scanFavicons(targetProfilePath);
      return {
        category: 'favicons',
        status: 'success',
        migratedCount: stats.count,
        skippedCount: 0,
        message: `目标图标缓存异常，已使用源浏览器图标库重建（${stats.count} 个网站图标）`,
        warnings: ['原目标 Favicons 缓存文件损坏或未提交日志，已自动重建（原文件已保留在备份快照中）。'],
      };
    } finally {
      srcDb.close();
    }
  }

  let migratedIcons = 0;
  let skippedIcons = 0;

  try {
    dstDb.run('BEGIN TRANSACTION');

    const iconIdMap = new Map<number, number>();
    if (tableExists(srcDb, 'favicons') && tableExists(dstDb, 'favicons')) {
      const existingByUrl = new Map<string, number>();
      let maxId = 0;
      for (const row of queryAll<{ id: number; url: string }>(dstDb, 'SELECT id, url FROM favicons')) {
        const id = Number(row.id);
        if (id > maxId) maxId = id;
        existingByUrl.set(String(row.url), id);
      }

      const srcCols = getTableColumns(srcDb, 'favicons');
      const dstCols = getTableColumns(dstDb, 'favicons');
      const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

      const srcRows = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT id, ${commonCols.map((c) => `"${c}"`).join(', ')} FROM favicons`,
      );

      const insertStmt = dstDb.prepare(
        `INSERT INTO favicons (id, ${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonCols.map(() => '?')].join(', ')})`,
      );
      try {
        for (const row of srcRows) {
          const oldId = Number(row.id);
          const url = String(row.url ?? '');
          const existingId = existingByUrl.get(url);
          if (existingId !== undefined) {
            iconIdMap.set(oldId, existingId);
            skippedIcons += 1;
          } else {
            maxId += 1;
            insertStmt.run([
              maxId,
              ...commonCols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null))),
            ]);
            iconIdMap.set(oldId, maxId);
            existingByUrl.set(url, maxId);
            migratedIcons += 1;
          }
        }
      } finally {
        insertStmt.free();
      }
    }

    // Copy favicon_bitmaps for newly added icons
    if (tableExists(srcDb, 'favicon_bitmaps') && tableExists(dstDb, 'favicon_bitmaps')) {
      const existingIconIds = new Set<number>(
        queryAll<{ icon_id: number }>(dstDb, 'SELECT DISTINCT icon_id FROM favicon_bitmaps').map((r) =>
          Number(r.icon_id),
        ),
      );
      const maxRow = queryAll<{ m: number | null }>(dstDb, 'SELECT MAX(id) AS m FROM favicon_bitmaps')[0];
      let maxBitmapId = Number(maxRow?.m ?? 0);

      const srcCols = getTableColumns(srcDb, 'favicon_bitmaps');
      const dstCols = getTableColumns(dstDb, 'favicon_bitmaps');
      const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

      const srcBitmaps = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT id, ${commonCols.map((c) => `"${c}"`).join(', ')} FROM favicon_bitmaps`,
      );
      const insertStmt = dstDb.prepare(
        `INSERT INTO favicon_bitmaps (id, ${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonCols.map(() => '?')].join(', ')})`,
      );
      try {
        for (const row of srcBitmaps) {
          const newIconId = iconIdMap.get(Number(row.icon_id));
          if (!newIconId || existingIconIds.has(newIconId)) continue;
          maxBitmapId += 1;
          insertStmt.run([
            maxBitmapId,
            ...commonCols.map((c) => {
              if (c === 'icon_id') return newIconId;
              return row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null);
            }),
          ]);
        }
      } finally {
        insertStmt.free();
      }
    }

    // Copy icon_mapping
    if (tableExists(srcDb, 'icon_mapping') && tableExists(dstDb, 'icon_mapping')) {
      const existingPairs = new Set<string>(
        queryAll<{ page_url: string; icon_id: number }>(dstDb, 'SELECT page_url, icon_id FROM icon_mapping').map(
          (r) => `${r.page_url}|${r.icon_id}`,
        ),
      );
      const maxRow = queryAll<{ m: number | null }>(dstDb, 'SELECT MAX(id) AS m FROM icon_mapping')[0];
      let maxMapId = Number(maxRow?.m ?? 0);

      const srcMaps = queryAll<{ page_url: string; icon_id: number }>(
        srcDb,
        'SELECT page_url, icon_id FROM icon_mapping',
      );
      const insertStmt = dstDb.prepare(
        'INSERT INTO icon_mapping (id, page_url, icon_id) VALUES (?, ?, ?)',
      );
      try {
        for (const row of srcMaps) {
          const newIconId = iconIdMap.get(Number(row.icon_id));
          if (!newIconId) continue;
          const key = `${row.page_url}|${newIconId}`;
          if (existingPairs.has(key)) continue;
          maxMapId += 1;
          insertStmt.run([maxMapId, String(row.page_url), newIconId]);
          existingPairs.add(key);
        }
      } finally {
        insertStmt.free();
      }
    }

    dstDb.run('COMMIT');
    await saveSqliteFile(dstDb, dstPath);
  } catch (err) {
    try {
      dstDb.run('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    srcDb.close();
    dstDb.close();
  }

  return {
    category: 'favicons',
    status: 'success',
    migratedCount: migratedIcons,
    skippedCount: skippedIcons,
    message: `迁移 ${migratedIcons} 个网站图标（跳过 ${skippedIcons} 个已存在图标）`,
    warnings: [],
  };
}
