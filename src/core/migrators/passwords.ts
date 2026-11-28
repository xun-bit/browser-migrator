import fs from 'node:fs/promises';
import path from 'node:path';
import { CategoryMigrationResult, CategoryScanStats } from '../../shared/types';
import {
  classifyPasswordBlob,
  decryptChromiumV10,
  DpapiProvider,
  encryptChromiumV10,
  readChromiumMasterKey,
  windowsDpapiProvider,
} from '../crypto/dpapi';
import {
  getTableColumns,
  openSqliteFile,
  queryAll,
  saveSqliteFile,
  tableExists,
} from '../db/sqlite';

export interface PasswordScanDetail {
  stats: CategoryScanStats;
  breakdown: {
    total: number;
    v10Decryptable: number;
    v20AppBound: number;
    emptyOrPlain: number;
  };
}

export async function scanPasswords(sourceProfilePath: string): Promise<PasswordScanDetail> {
  const srcPath = path.join(sourceProfilePath, 'Login Data');
  try {
    await fs.access(srcPath);
    const db = await openSqliteFile(srcPath);
    try {
      if (!tableExists(db, 'logins')) {
        return {
          stats: { available: false, count: 0, detail: '未检测到密码表' },
          breakdown: { total: 0, v10Decryptable: 0, v20AppBound: 0, emptyOrPlain: 0 },
        };
      }

      const rows = queryAll<{ password_value: Uint8Array | null; blacklisted_by_user?: number }>(
        db,
        'SELECT password_value, blacklisted_by_user FROM logins',
      );

      let v10 = 0;
      let v20 = 0;
      let emptyOrPlain = 0;
      for (const row of rows) {
        if (Number(row.blacklisted_by_user ?? 0) === 1) continue;
        const kind = classifyPasswordBlob(row.password_value);
        if (kind === 'v10' || kind === 'v11' || kind === 'dpapi_legacy') v10 += 1;
        else if (kind === 'v20') v20 += 1;
        else emptyOrPlain += 1;
      }

      const total = v10 + v20 + emptyOrPlain;
      const warning =
        v20 > 0
          ? `检测到 ${v20} 条 v20（App-Bound 加密）密码，受系统安全限制无法直接解密，建议在 Edge 中导出 CSV 后一键导入 Chrome`
          : undefined;

      return {
        stats: {
          available: total > 0,
          count: total,
          detail: `${total} 条已保存密码（${v10} 条可直接重加密迁移${v20 > 0 ? `，${v20} 条需 CSV 导出` : ''}）`,
          warning,
        },
        breakdown: {
          total,
          v10Decryptable: v10,
          v20AppBound: v20,
          emptyOrPlain,
        },
      };
    } finally {
      db.close();
    }
  } catch {
    return {
      stats: { available: false, count: 0, detail: '未检测到 Login Data 数据库' },
      breakdown: { total: 0, v10Decryptable: 0, v20AppBound: 0, emptyOrPlain: 0 },
    };
  }
}

export interface MigratePasswordsParams {
  sourceProfilePath: string;
  sourceLocalStatePath: string;
  targetProfilePath: string;
  targetLocalStatePath: string;
  exportCsv: boolean;
  exportDir?: string;
  dpapi?: DpapiProvider;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function migratePasswords(params: MigratePasswordsParams): Promise<CategoryMigrationResult> {
  const {
    sourceProfilePath,
    sourceLocalStatePath,
    targetProfilePath,
    targetLocalStatePath,
    exportCsv,
    exportDir,
    dpapi = windowsDpapiProvider,
  } = params;

  const srcPath = path.join(sourceProfilePath, 'Login Data');
  const dstPath = path.join(targetProfilePath, 'Login Data');
  const warnings: string[] = [];
  const artifacts: { label: string; path: string }[] = [];

  try {
    await fs.access(srcPath);
  } catch {
    return {
      category: 'passwords',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有 Login Data 数据库，已跳过',
      warnings: [],
    };
  }

  const srcKeyRes = await readChromiumMasterKey(sourceLocalStatePath, dpapi);
  if (!srcKeyRes.masterKey) {
    return {
      category: 'passwords',
      status: 'error',
      migratedCount: 0,
      skippedCount: 0,
      message: `无法读取源浏览器加密密钥：${srcKeyRes.error ?? '未知错误'}`,
      warnings: ['请在 Edge 中打开 edge://settings/autofill/passwords 导出 CSV，再到 Chrome 中导入。'],
    };
  }

  const dstKeyRes = await readChromiumMasterKey(targetLocalStatePath, dpapi);
  const canWriteDirectToChrome = Boolean(dstKeyRes.masterKey);
  if (!canWriteDirectToChrome) {
    warnings.push(
      `未读取到目标 Chrome 的 Local State 密钥（${dstKeyRes.error ?? 'Chrome 可能尚未首次启动'}），将自动导出 Chrome 兼容 CSV 供一键导入。`,
    );
  }

  const srcDb = await openSqliteFile(srcPath);
  let dstExists = true;
  try {
    await fs.access(dstPath);
  } catch {
    dstExists = false;
  }

  if (!dstExists && canWriteDirectToChrome) {
    await fs.mkdir(targetProfilePath, { recursive: true });
    await fs.copyFile(srcPath, dstPath);
    const initDst = await openSqliteFile(dstPath);
    try {
      if (tableExists(initDst, 'logins')) {
        initDst.run('DELETE FROM logins');
      }
      await saveSqliteFile(initDst, dstPath);
    } finally {
      initDst.close();
    }
    dstExists = true;
  }

  const dstDb = canWriteDirectToChrome && dstExists ? await openSqliteFile(dstPath) : null;

  let migratedCount = 0;
  let skippedCount = 0;
  let v20Skipped = 0;
  let failedDecrypt = 0;
  const csvRows: string[] = ['name,url,username,password,note'];

  try {
    if (!tableExists(srcDb, 'logins')) {
      return {
        category: 'passwords',
        status: 'skipped',
        migratedCount: 0,
        skippedCount: 0,
        message: '源 Login Data 中没有 logins 表',
        warnings,
      };
    }

    const srcCols = getTableColumns(srcDb, 'logins');
    const dstCols = dstDb && tableExists(dstDb, 'logins') ? getTableColumns(dstDb, 'logins') : [];
    const commonCols = srcCols.filter((c) => dstCols.includes(c) && c !== 'id');

    const existingKeys = new Set<string>();
    if (dstDb && tableExists(dstDb, 'logins')) {
      for (const row of queryAll<{
        origin_url: string;
        username_value: string;
        signon_realm: string;
      }>(dstDb, 'SELECT origin_url, username_value, signon_realm FROM logins')) {
        existingKeys.add(`${row.signon_realm ?? ''}|${row.origin_url ?? ''}|${row.username_value ?? ''}`);
      }
    }

    const srcRows = queryAll<Record<string, unknown>>(srcDb, 'SELECT * FROM logins');

    let insertStmt: ReturnType<NonNullable<typeof dstDb>['prepare']> | null = null;
    if (dstDb && commonCols.length > 0) {
      dstDb.run('BEGIN TRANSACTION');
      insertStmt = dstDb.prepare(
        `INSERT OR IGNORE INTO logins (${commonCols.map((c) => `"${c}"`).join(', ')}) VALUES (${commonCols.map(() => '?').join(', ')})`,
      );
    }

    try {
      for (const row of srcRows) {
        if (Number(row.blacklisted_by_user ?? 0) === 1) continue;

        const originUrl = String(row.origin_url ?? '');
        const signonRealm = String(row.signon_realm ?? originUrl);
        const username = String(row.username_value ?? '');
        const rawBlob = row.password_value as Uint8Array | null | undefined;
        const kind = classifyPasswordBlob(rawBlob);

        let plaintext = '';
        if (kind === 'v20') {
          v20Skipped += 1;
          continue;
        } else if (kind === 'v10' || kind === 'v11') {
          try {
            plaintext = decryptChromiumV10(rawBlob!, srcKeyRes.masterKey);
          } catch {
            failedDecrypt += 1;
            continue;
          }
        } else if (kind === 'dpapi_legacy' && rawBlob) {
          try {
            const dec = await dpapi.unprotect(Buffer.from(rawBlob));
            plaintext = dec.toString('utf-8');
          } catch {
            failedDecrypt += 1;
            continue;
          }
        }

        if (exportCsv || !canWriteDirectToChrome) {
          let siteName = signonRealm;
          try {
            siteName = new URL(originUrl || signonRealm).hostname;
          } catch {
            // keep signonRealm
          }
          csvRows.push(
            [siteName, originUrl || signonRealm, username, plaintext, '']
              .map((v) => escapeCsvCell(v))
              .join(','),
          );
        }

        const dedupeKey = `${signonRealm}|${originUrl}|${username}`;
        if (existingKeys.has(dedupeKey)) {
          skippedCount += 1;
          continue;
        }

        if (insertStmt && dstKeyRes.masterKey) {
          const reEncrypted =
            plaintext.length > 0 ? encryptChromiumV10(plaintext, dstKeyRes.masterKey) : Buffer.alloc(0);
          const values = commonCols.map((c) => {
            if (c === 'password_value') return new Uint8Array(reEncrypted);
            return row[c] === undefined ? null : (row[c] as string | number | Uint8Array | null);
          });
          insertStmt.run(values);
          existingKeys.add(dedupeKey);
          migratedCount += 1;
        }
      }

      if (dstDb && insertStmt) {
        dstDb.run('COMMIT');
        await saveSqliteFile(dstDb, dstPath);
      }
    } catch (err) {
      if (dstDb) {
        try {
          dstDb.run('ROLLBACK');
        } catch {
          // ignore
        }
      }
      throw err;
    } finally {
      insertStmt?.free();
    }

    if ((exportCsv || !canWriteDirectToChrome) && csvRows.length > 1 && exportDir) {
      await fs.mkdir(exportDir, { recursive: true });
      const csvPath = path.join(exportDir, 'edge-passwords-export.csv');
      await fs.writeFile(csvPath, csvRows.join('\r\n'), 'utf-8');
      artifacts.push({ label: '源浏览器导出密码 CSV（拖入或选择导入目标浏览器）', path: csvPath });
    }
  } finally {
    srcDb.close();
    dstDb?.close();
  }

  if (v20Skipped > 0) {
    warnings.push(
      `有 ${v20Skipped} 条密码使用 Windows App-Bound (v20) 加密，需在 Edge 打开 edge://settings/autofill/passwords 手动导出 CSV 后导入 Chrome。`,
    );
  }
  if (failedDecrypt > 0) {
    warnings.push(`有 ${failedDecrypt} 条密码解密失败（可能属于其他 Windows 账户或已损坏）。`);
  }

  const status =
    !canWriteDirectToChrome && artifacts.length > 0
      ? 'partial'
      : v20Skipped > 0 || failedDecrypt > 0
        ? 'partial'
        : 'success';

  const message = canWriteDirectToChrome
    ? `直接重加密迁移 ${migratedCount} 条密码（跳过 ${skippedCount} 条重复项${v20Skipped > 0 ? `，${v20Skipped} 条 v20 需手动导出` : ''}）`
    : `已导出 ${csvRows.length - 1} 条密码至 Chrome 兼容 CSV`;

  return {
    category: 'passwords',
    status,
    migratedCount: canWriteDirectToChrome ? migratedCount : csvRows.length - 1,
    skippedCount,
    message,
    warnings,
    artifacts,
  };
}
