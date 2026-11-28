import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BackupRecord, BrowserId } from '../shared/types';

const BACKUP_TARGETS = [
  'Bookmarks',
  'Bookmarks.bak',
  'History',
  'Favicons',
  'Login Data',
  'Web Data',
  'Preferences',
  'Local Extension Settings',
  'Sync Extension Settings',
];

export class BackupManager {
  private readonly rootDir: string;

  constructor(customRootDir?: string) {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    this.rootDir = customRootDir ?? path.join(localAppData, 'BrowserMigrator', 'backups');
  }

  getRootDir(): string {
    return this.rootDir;
  }

  async createBackup(
    targetBrowserId: BrowserId,
    targetProfileDir: string,
    targetProfilePath: string,
  ): Promise<BackupRecord> {
    const now = new Date();
    const id = `${targetBrowserId}-${targetProfileDir.replace(/\s+/g, '_')}-${now
      .toISOString()
      .replace(/[:.]/g, '-')}`;
    const backupPath = path.join(this.rootDir, id);
    const filesDir = path.join(backupPath, 'profile');
    await fs.mkdir(filesDir, { recursive: true });

    const backedUpFiles: string[] = [];
    let totalSize = 0;

    for (const rel of BACKUP_TARGETS) {
      const src = path.join(targetProfilePath, rel);
      try {
        const stat = await fs.stat(src);
        const dest = path.join(filesDir, rel);
        if (stat.isDirectory()) {
          await fs.cp(src, dest, { recursive: true });
          totalSize += await getDirSize(dest);
        } else {
          await fs.copyFile(src, dest);
          totalSize += stat.size;
        }
        backedUpFiles.push(rel);
      } catch {
        // File/folder does not exist in target profile yet — skip
      }
    }

    const record: BackupRecord = {
      id,
      createdAt: now.toISOString(),
      targetBrowserId,
      targetProfileDir,
      targetProfilePath,
      backupPath,
      sizeBytes: totalSize,
      files: backedUpFiles,
    };

    await fs.writeFile(path.join(backupPath, 'manifest.json'), JSON.stringify(record, null, 2), 'utf-8');
    return record;
  }

  async listBackups(): Promise<BackupRecord[]> {
    try {
      const entries = await fs.readdir(this.rootDir, { withFileTypes: true });
      const records: BackupRecord[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const manifestPath = path.join(this.rootDir, entry.name, 'manifest.json');
        try {
          const raw = await fs.readFile(manifestPath, 'utf-8');
          records.push(JSON.parse(raw) as BackupRecord);
        } catch {
          // Ignore malformed backup dir
        }
      }
      records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return records;
    } catch {
      return [];
    }
  }

  async restoreBackup(backupId: string): Promise<BackupRecord> {
    const backupPath = path.join(this.rootDir, backupId);
    const manifestPath = path.join(backupPath, 'manifest.json');
    const raw = await fs.readFile(manifestPath, 'utf-8');
    const record = JSON.parse(raw) as BackupRecord;
    const filesDir = path.join(backupPath, 'profile');

    await fs.mkdir(record.targetProfilePath, { recursive: true });

    for (const rel of record.files) {
      const src = path.join(filesDir, rel);
      const dest = path.join(record.targetProfilePath, rel);
      const stat = await fs.stat(src);
      if (stat.isDirectory()) {
        await fs.rm(dest, { recursive: true, force: true });
        await fs.cp(src, dest, { recursive: true });
      } else {
        await fs.copyFile(src, dest);
        // Remove any WAL/SHM files left over from migrated SQLite DBs
        await Promise.all([
          fs.unlink(`${dest}-wal`).catch(() => {}),
          fs.unlink(`${dest}-shm`).catch(() => {}),
          fs.unlink(`${dest}-journal`).catch(() => {}),
        ]);
      }
    }

    return record;
  }

  async deleteBackup(backupId: string): Promise<void> {
    const backupPath = path.join(this.rootDir, backupId);
    await fs.rm(backupPath, { recursive: true, force: true });
  }
}

async function getDirSize(dirPath: string): Promise<number> {
  let total = 0;
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await getDirSize(full);
    } else {
      const stat = await fs.stat(full);
      total += stat.size;
    }
  }
  return total;
}
