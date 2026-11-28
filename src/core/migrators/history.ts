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

export async function scanHistory(sourceProfilePath: string): Promise<CategoryScanStats> {
  const srcPath = path.join(sourceProfilePath, 'History');
  try {
    await fs.access(srcPath);
    const db = await openSqliteFile(srcPath);
    try {
      const urlCount = tableExists(db, 'urls')
        ? Number(queryAll<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM urls')[0]?.c ?? 0)
        : 0;
      const visitCount = tableExists(db, 'visits')
        ? Number(queryAll<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM visits')[0]?.c ?? 0)
        : 0;
      const dlCount = tableExists(db, 'downloads')
        ? Number(queryAll<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM downloads')[0]?.c ?? 0)
        : 0;

      return {
        available: urlCount > 0 || dlCount > 0,
        count: urlCount + dlCount,
        detail: `${urlCount} 条历史网址（${visitCount} 次访问），${dlCount} 条下载记录`,
      };
    } finally {
      db.close();
    }
  } catch {
    return {
      available: false,
      count: 0,
      detail: '未检测到历史记录数据库',
    };
  }
}

export async function migrateHistory(
  sourceProfilePath: string,
  targetProfilePath: string,
): Promise<CategoryMigrationResult> {
  const srcPath = path.join(sourceProfilePath, 'History');
  const dstPath = path.join(targetProfilePath, 'History');

  try {
    await fs.access(srcPath);
  } catch {
    return {
      category: 'history',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有 History 数据库，已跳过',
      warnings: [],
    };
  }

  let dstExists = true;
  try {
    await fs.access(dstPath);
  } catch {
    dstExists = false;
  }

  // If Chrome has never created a History DB yet, copy source DB directly (same Chromium schema!)
  if (!dstExists) {
    await fs.mkdir(targetProfilePath, { recursive: true });
    await fs.copyFile(srcPath, dstPath);
    const stats = await scanHistory(targetProfilePath);
    return {
      category: 'history',
      status: 'success',
      migratedCount: stats.count,
      skippedCount: 0,
      message: `目标无历史库，已直接初始化迁移（${stats.detail}）`,
      warnings: [],
    };
  }

  const srcDb = await openSqliteFile(srcPath);
  const dstDb = await openSqliteFile(dstPath);
  const warnings: string[] = [];

  let migratedUrls = 0;
  let skippedUrls = 0;
  let migratedVisits = 0;
  let migratedDownloads = 0;

  try {
    dstDb.run('BEGIN TRANSACTION');

    // 1. Merge urls table and build oldUrlId -> newUrlId map
    const urlIdMap = new Map<number, number>();
    if (tableExists(srcDb, 'urls') && tableExists(dstDb, 'urls')) {
      const existingUrlRows = queryAll<{ id: number; url: string; visit_count: number; last_visit_time: number }>(
        dstDb,
        'SELECT id, url, visit_count, last_visit_time FROM urls',
      );
      const existingByUrl = new Map<string, { id: number; visit_count: number; last_visit_time: number }>();
      let maxUrlId = 0;
      for (const row of existingUrlRows) {
        const id = Number(row.id);
        if (id > maxUrlId) maxUrlId = id;
        existingByUrl.set(String(row.url), {
          id,
          visit_count: Number(row.visit_count ?? 0),
          last_visit_time: Number(row.last_visit_time ?? 0),
        });
      }

      const srcCols = getTableColumns(srcDb, 'urls');
      const dstCols = getTableColumns(dstDb, 'urls');
      const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

      const srcUrls = queryAll<Record<string, unknown>>(srcDb, `SELECT id, ${commonCols.map((c) => `"${c}"`).join(', ')} FROM urls`);

      const insertSql = `INSERT INTO urls (id, ${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonCols.map(() => '?')].join(', ')})`;
      const insertStmt = dstDb.prepare(insertSql);
      const updateStmt = dstDb.prepare(
        'UPDATE urls SET visit_count = ?, last_visit_time = ? WHERE id = ?',
      );

      try {
        for (const row of srcUrls) {
          const oldId = Number(row.id);
          const url = String(row.url ?? '');
          if (!url) continue;

          const existing = existingByUrl.get(url);
          if (existing) {
            urlIdMap.set(oldId, existing.id);
            const mergedVisitCount = Math.max(existing.visit_count, Number(row.visit_count ?? 0));
            const mergedLastVisit = Math.max(existing.last_visit_time, Number(row.last_visit_time ?? 0));
            if (mergedVisitCount !== existing.visit_count || mergedLastVisit !== existing.last_visit_time) {
              updateStmt.run([mergedVisitCount, mergedLastVisit, existing.id]);
            }
            skippedUrls += 1;
          } else {
            maxUrlId += 1;
            const newId = maxUrlId;
            const values = [newId, ...commonCols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null)))];
            insertStmt.run(values);
            urlIdMap.set(oldId, newId);
            existingByUrl.set(url, {
              id: newId,
              visit_count: Number(row.visit_count ?? 0),
              last_visit_time: Number(row.last_visit_time ?? 0),
            });
            migratedUrls += 1;
          }
        }
      } finally {
        insertStmt.free();
        updateStmt.free();
      }
    }

    // 2. Merge visits table with remapped url IDs (dedupe by url + visit_time)
    if (tableExists(srcDb, 'visits') && tableExists(dstDb, 'visits')) {
      const existingVisits = new Set<string>();
      for (const v of queryAll<{ url: number; visit_time: number }>(dstDb, 'SELECT url, visit_time FROM visits')) {
        existingVisits.add(`${v.url}:${v.visit_time}`);
      }

      const maxVisitRow = queryAll<{ m: number | null }>(dstDb, 'SELECT MAX(id) AS m FROM visits')[0];
      let maxVisitId = Number(maxVisitRow?.m ?? 0);

      const srcCols = getTableColumns(srcDb, 'visits');
      const dstCols = getTableColumns(dstDb, 'visits');
      const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

      const srcVisits = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT id, ${commonCols.map((c) => `"${c}"`).join(', ')} FROM visits`,
      );

      const insertSql = `INSERT INTO visits (id, ${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonCols.map(() => '?')].join(', ')})`;
      const insertStmt = dstDb.prepare(insertSql);

      try {
        for (const row of srcVisits) {
          const oldUrlId = Number(row.url);
          const newUrlId = urlIdMap.get(oldUrlId);
          if (!newUrlId) continue;

          const key = `${newUrlId}:${row.visit_time}`;
          if (existingVisits.has(key)) continue;

          maxVisitId += 1;
          const values = [
            maxVisitId,
            ...commonCols.map((c) => {
              if (c === 'url') return newUrlId;
              if (c === 'from_visit' || c === 'opener_visit') return 0;
              return row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null);
            }),
          ];
          insertStmt.run(values);
          existingVisits.add(key);
          migratedVisits += 1;
        }
      } finally {
        insertStmt.free();
      }
    }

    // 3. Merge downloads & downloads_url_chains (dedupe by guid or target_path + start_time)
    if (tableExists(srcDb, 'downloads') && tableExists(dstDb, 'downloads')) {
      const existingGuids = new Set<string>();
      const existingKeys = new Set<string>();
      const dstDlCols = getTableColumns(dstDb, 'downloads');
      const hasGuid = dstDlCols.includes('guid');

      for (const d of queryAll<{ guid?: string; target_path?: string; start_time?: number }>(
        dstDb,
        hasGuid
          ? 'SELECT guid, target_path, start_time FROM downloads'
          : 'SELECT target_path, start_time FROM downloads',
      )) {
        if (d.guid) existingGuids.add(String(d.guid));
        existingKeys.add(`${d.target_path ?? ''}:${d.start_time ?? 0}`);
      }

      const maxDlRow = queryAll<{ m: number | null }>(dstDb, 'SELECT MAX(id) AS m FROM downloads')[0];
      let maxDlId = Number(maxDlRow?.m ?? 0);

      const srcDlCols = getTableColumns(srcDb, 'downloads');
      const commonDlCols = srcDlCols.filter((c) => dstDlCols.includes(c) && c !== 'id');

      const srcDownloads = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT id, ${commonDlCols.map((c) => `"${c}"`).join(', ')} FROM downloads`,
      );

      const dlIdMap = new Map<number, number>();
      const insertDlSql = `INSERT INTO downloads (id, ${commonDlCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonDlCols.map(() => '?')].join(', ')})`;
      const insertDlStmt = dstDb.prepare(insertDlSql);

      try {
        for (const row of srcDownloads) {
          const oldDlId = Number(row.id);
          const guid = row.guid ? String(row.guid) : '';
          const dedupeKey = `${row.target_path ?? ''}:${row.start_time ?? 0}`;
          if ((guid && existingGuids.has(guid)) || existingKeys.has(dedupeKey)) {
            continue;
          }

          maxDlId += 1;
          const values = [
            maxDlId,
            ...commonDlCols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null))),
          ];
          insertDlStmt.run(values);
          dlIdMap.set(oldDlId, maxDlId);
          if (guid) existingGuids.add(guid);
          existingKeys.add(dedupeKey);
          migratedDownloads += 1;
        }
      } finally {
        insertDlStmt.free();
      }

      if (
        dlIdMap.size > 0 &&
        tableExists(srcDb, 'downloads_url_chains') &&
        tableExists(dstDb, 'downloads_url_chains')
      ) {
        const srcChains = queryAll<{ id: number; chain_index: number; url: string }>(
          srcDb,
          'SELECT id, chain_index, url FROM downloads_url_chains',
        );
        const chainStmt = dstDb.prepare(
          'INSERT OR IGNORE INTO downloads_url_chains (id, chain_index, url) VALUES (?, ?, ?)',
        );
        try {
          for (const chain of srcChains) {
            const newId = dlIdMap.get(Number(chain.id));
            if (newId !== undefined) {
              chainStmt.run([newId, Number(chain.chain_index), String(chain.url ?? '')]);
            }
          }
        } finally {
          chainStmt.free();
        }
      }
    }

    dstDb.run('COMMIT');
    await saveSqliteFile(dstDb, dstPath);
  } catch (err) {
    try {
      dstDb.run('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    srcDb.close();
    dstDb.close();
  }

  return {
    category: 'history',
    status: 'success',
    migratedCount: migratedUrls + migratedDownloads,
    skippedCount: skippedUrls,
    message: `迁移 ${migratedUrls} 条新网址、${migratedVisits} 条访问记录、${migratedDownloads} 条下载记录（合并 ${skippedUrls} 条已有网址）`,
    warnings,
  };
}
