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

export async function scanAutofill(sourceProfilePath: string): Promise<CategoryScanStats> {
  const srcPath = path.join(sourceProfilePath, 'Web Data');
  try {
    await fs.access(srcPath);
    const db = await openSqliteFile(srcPath);
    try {
      const autofillCount = tableExists(db, 'autofill')
        ? Number(queryAll<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM autofill')[0]?.c ?? 0)
        : 0;
      const keywordsCount = tableExists(db, 'keywords')
        ? Number(
            queryAll<{ c: number }>(
              db,
              'SELECT COUNT(*) AS c FROM keywords WHERE prepopulate_id = 0',
            )[0]?.c ?? 0,
          )
        : 0;
      return {
        available: autofillCount > 0 || keywordsCount > 0,
        count: autofillCount + keywordsCount,
        detail: `${autofillCount} 条表单自动填充，${keywordsCount} 个自定义搜索引擎`,
      };
    } finally {
      db.close();
    }
  } catch {
    return {
      available: false,
      count: 0,
      detail: '未检测到自动填充数据库',
    };
  }
}

export async function migrateAutofill(
  sourceProfilePath: string,
  targetProfilePath: string,
): Promise<CategoryMigrationResult> {
  const srcPath = path.join(sourceProfilePath, 'Web Data');
  const dstPath = path.join(targetProfilePath, 'Web Data');

  try {
    await fs.access(srcPath);
  } catch {
    return {
      category: 'autofill',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有 Web Data 数据库，已跳过',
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
    const stats = await scanAutofill(targetProfilePath);
    return {
      category: 'autofill',
      status: 'success',
      migratedCount: stats.count,
      skippedCount: 0,
      message: `目标无自动填充库，已直接初始化迁移（${stats.detail}）`,
      warnings: [],
    };
  }

  const srcDb = await openSqliteFile(srcPath);
  const dstDb = await openSqliteFile(dstPath);

  let migratedAutofill = 0;
  let skippedAutofill = 0;
  let migratedKeywords = 0;
  let skippedKeywords = 0;

  try {
    dstDb.run('BEGIN TRANSACTION');

    // 1. Merge autofill table (primary key: name, value)
    if (tableExists(srcDb, 'autofill') && tableExists(dstDb, 'autofill')) {
      const existing = new Set<string>(
        queryAll<{ name: string; value: string }>(dstDb, 'SELECT name, value FROM autofill').map(
          (r) => `${r.name}\u0000${r.value}`,
        ),
      );
      const srcCols = getTableColumns(srcDb, 'autofill');
      const dstCols = getTableColumns(dstDb, 'autofill');
      const commonCols = srcCols.filter((c) => dstCols.includes(c));

      const srcRows = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT ${commonCols.map((c) => `"${c}"`).join(', ')} FROM autofill`,
      );
      const insertStmt = dstDb.prepare(
        `INSERT OR IGNORE INTO autofill (${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${commonCols.map(() => '?').join(', ')})`,
      );
      try {
        for (const row of srcRows) {
          const key = `${row.name ?? ''}\u0000${row.value ?? ''}`;
          if (existing.has(key)) {
            skippedAutofill += 1;
            continue;
          }
          insertStmt.run(commonCols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null))));
          existing.add(key);
          migratedAutofill += 1;
        }
      } finally {
        insertStmt.free();
      }
    }

    // 2. Merge custom search engines (keywords where prepopulate_id = 0)
    if (tableExists(srcDb, 'keywords') && tableExists(dstDb, 'keywords')) {
      const existingKeywords = new Set<string>(
        queryAll<{ keyword: string }>(dstDb, 'SELECT keyword FROM keywords').map((r) =>
          String(r.keyword).toLowerCase(),
        ),
      );
      const maxRow = queryAll<{ m: number | null }>(dstDb, 'SELECT MAX(id) AS m FROM keywords')[0];
      let maxId = Number(maxRow?.m ?? 0);

      const srcCols = getTableColumns(srcDb, 'keywords');
      const dstCols = getTableColumns(dstDb, 'keywords');
      const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

      const srcRows = queryAll<Record<string, unknown>>(
        srcDb,
        `SELECT ${commonCols.map((c) => `"${c}"`).join(', ')} FROM keywords WHERE prepopulate_id = 0`,
      );
      const insertStmt = dstDb.prepare(
        `INSERT INTO keywords (id, ${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${['?', ...commonCols.map(() => '?')].join(', ')})`,
      );
      try {
        for (const row of srcRows) {
          const kw = String(row.keyword ?? '').toLowerCase();
          if (!kw || existingKeywords.has(kw)) {
            skippedKeywords += 1;
            continue;
          }
          maxId += 1;
          insertStmt.run([
            maxId,
            ...commonCols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null))),
          ]);
          existingKeywords.add(kw);
          migratedKeywords += 1;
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
    category: 'autofill',
    status: 'success',
    migratedCount: migratedAutofill + migratedKeywords,
    skippedCount: skippedAutofill + skippedKeywords,
    message: `迁移 ${migratedAutofill} 条表单自动填充、${migratedKeywords} 个自定义搜索引擎（跳过 ${skippedAutofill + skippedKeywords} 条重复项）`,
    warnings: [],
  };
}
