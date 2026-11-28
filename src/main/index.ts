import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchBrowser, openDefaultBrowserSettings } from '../core/browser-launch';
import { MigrationEngine } from '../core/engine';
import { BrowserId, MigrationOptions, MigrationProgressEvent } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
const engine = new MigrationEngine();

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 920,
    minHeight: 660,
    title: 'Browser Migrator — 无痛浏览器数据迁移',
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('browsers:list', async () => {
    return engine.registry.inspectAll();
  });

  ipcMain.handle('browsers:close', async (_event, browserId: BrowserId) => {
    const adapter = engine.registry.get(browserId);
    return adapter.closeBrowser();
  });

  ipcMain.handle(
    'browsers:launch',
    async (_event, browserId: BrowserId, opts?: { profileDir?: string; urls?: string[] }) => {
      const internalUrl = opts?.urls?.find((u) => /^(edge|chrome|brave|arc|about):\/\//i.test(u));
      if (internalUrl) {
        clipboard.writeText(internalUrl);
      }
      return launchBrowser(browserId, opts);
    },
  );

  ipcMain.handle('browsers:openDefaultSettings', async (_event, browserId: BrowserId) => {
    return openDefaultBrowserSettings(browserId);
  });

  ipcMain.handle('profile:scan', async (_event, browserId: BrowserId, profileDir: string) => {
    return engine.scanSourceProfile(browserId, profileDir);
  });

  ipcMain.handle('migration:execute', async (_event, options: MigrationOptions) => {
    return engine.execute(options, (progress: MigrationProgressEvent) => {
      mainWindow?.webContents.send('migration:progress', progress);
    });
  });

  ipcMain.handle('backups:list', async () => {
    return engine.backupManager.listBackups();
  });

  ipcMain.handle('backups:restore', async (_event, backupId: string) => {
    return engine.backupManager.restoreBackup(backupId);
  });

  ipcMain.handle('backups:delete', async (_event, backupId: string) => {
    await engine.backupManager.deleteBackup(backupId);
    return true;
  });

  ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  ipcMain.handle('shell:showItemInFolder', async (_event, targetPath: string) => {
    shell.showItemInFolder(targetPath);
    return true;
  });

  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    await shell.openExternal(url);
    return true;
  });

  // Overwrite plaintext export file (e.g. password CSV) with zeros before unlinking
  ipcMain.handle('file:secureDelete', async (_event, targetPath: string) => {
    try {
      const normalized = path.resolve(targetPath);
      const allowedRoot = path.resolve(
        process.env.LOCALAPPDATA || '',
        'BrowserMigrator',
        'exports',
      );
      if (!normalized.toLowerCase().startsWith(allowedRoot.toLowerCase())) {
        throw new Error('仅允许清理 BrowserMigrator 导出目录内的文件');
      }
      const stat = await fs.stat(normalized);
      if (stat.isFile() && stat.size > 0) {
        await fs.writeFile(normalized, Buffer.alloc(stat.size, 0));
      }
      await fs.unlink(normalized);
      return true;
    } catch {
      return false;
    }
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
