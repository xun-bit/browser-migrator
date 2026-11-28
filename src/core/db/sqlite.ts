import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';

let sqlPromise: Promise<SqlJsStatic> | null = null;

/**
 * Lazily initializes sql.js WASM engine, locating sql-wasm.wasm in both dev and packaged Electron apps.
 */
export async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file: string) => {
        // Handle Electron packaged app (asarUnpack) as well as standard node_modules
        const candidates = [
          path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', file),
          path.join(__dirname, '..', '..', '..', 'node_modules', 'sql.js', 'dist', file),
          path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
        ];
        for (const candidate of candidates) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            if (require('node:fs').existsSync(candidate)) {
              return candidate;
            }
          } catch {
            // continue
          }
        }
        return file;
      },
    });
  }
  return sqlPromise;
}

/**
 * Opens an existing SQLite file into an in-memory sql.js Database.
 * Falls back to a temp copy if the source file has a shared lock.
 */
export async function openSqliteFile(filePath: string): Promise<Database> {
  const SQL = await getSqlJs();
  let buffer: Buffer;
  try {
    buffer = await fs.readFile(filePath);
  } catch (err) {
    // Attempt copy to temp file in case of Windows file sharing lock
    const tmpCopy = path.join(os.tmpdir(), `bm-read-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    try {
      await fs.copyFile(filePath, tmpCopy);
      buffer = await fs.readFile(tmpCopy);
    } finally {
      await fs.unlink(tmpCopy).catch(() => {});
    }
    if (!buffer) throw err;
  }
  return new SQL.Database(new Uint8Array(buffer));
}

/**
 * Creates a brand-new empty in-memory SQLite Database.
 */
export async function createEmptySqlite(): Promise<Database> {
  const SQL = await getSqlJs();
  return new SQL.Database();
}

/**
 * Atomically writes a sql.js Database back to disk using a temporary file + rename.
 * Retries briefly if Windows temporarily holds a handle, always cleans up tmp files on error,
 * and removes stale WAL/SHM/journal files so Chromium reads the updated main DB cleanly.
 */
export async function saveSqliteFile(db: Database, targetPath: string): Promise<void> {
  const data = db.export();
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });

  const tmpPath = `${targetPath}.bm-tmp-${Date.now()}`;
  await fs.writeFile(tmpPath, Buffer.from(data));

  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await fs.rename(tmpPath, targetPath);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  if (lastErr) {
    await fs.unlink(tmpPath).catch(() => {});
    const code = (lastErr as NodeJS.ErrnoException)?.code;
    if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
      throw new Error(
        `目标文件「${path.basename(targetPath)}」正被浏览器占用锁定（${code}），请完全关闭目标浏览器后重试`,
      );
    }
    throw lastErr;
  }

  // Clean up any leftover SQLite WAL/SHM/journal files from before migration
  await Promise.all([
    fs.unlink(`${targetPath}-wal`).catch(() => {}),
    fs.unlink(`${targetPath}-shm`).catch(() => {}),
    fs.unlink(`${targetPath}-journal`).catch(() => {}),
  ]);
}

/**
 * Helper to query rows as plain objects from sql.js.
 */
export function queryAll<T extends Record<string, unknown>>(
  db: Database,
  sql: string,
  params: (string | number | Uint8Array | null)[] = [],
): T[] {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

/**
 * Checks whether a table exists in the given SQLite database.
 */
export function tableExists(db: Database, tableName: string): boolean {
  const rows = queryAll<{ name: string }>(
    db,
    "SELECT name FROM sqlite_master WHERE type='table' AND name = ?",
    [tableName],
  );
  return rows.length > 0;
}

/**
 * Returns the list of column names for a given table.
 */
export function getTableColumns(db: Database, tableName: string): string[] {
  if (!tableExists(db, tableName)) return [];
  const rows = queryAll<{ name: string }>(db, `PRAGMA table_info("${tableName}")`);
  return rows.map((r) => String(r.name));
}
