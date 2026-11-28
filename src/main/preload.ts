import { contextBridge, ipcRenderer } from 'electron';
import {
  BackupRecord,
  BrowserId,
  BrowserInfo,
  MigrationOptions,
  MigrationProgressEvent,
  MigrationSummary,
  ProfileScanResult,
} from '../shared/types';

export interface MigratorApi {
  listBrowsers: () => Promise<BrowserInfo[]>;
  closeBrowser: (browserId: BrowserId) => Promise<boolean>;
  launchBrowser: (
    browserId: BrowserId,
    opts?: { profileDir?: string; urls?: string[] },
  ) => Promise<boolean>;
  openDefaultBrowserSettings: (browserId: BrowserId) => Promise<boolean>;
  scanProfile: (browserId: BrowserId, profileDir: string) => Promise<ProfileScanResult>;
  executeMigration: (options: MigrationOptions) => Promise<MigrationSummary>;
  onMigrationProgress: (callback: (event: MigrationProgressEvent) => void) => () => void;
  listBackups: () => Promise<BackupRecord[]>;
  restoreBackup: (backupId: string) => Promise<BackupRecord>;
  deleteBackup: (backupId: string) => Promise<boolean>;
  openPath: (targetPath: string) => Promise<string>;
  showItemInFolder: (targetPath: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  secureDeleteExportFile: (targetPath: string) => Promise<boolean>;
}

const api: MigratorApi = {
  listBrowsers: () => ipcRenderer.invoke('browsers:list'),
  closeBrowser: (browserId) => ipcRenderer.invoke('browsers:close', browserId),
  launchBrowser: (browserId, opts) => ipcRenderer.invoke('browsers:launch', browserId, opts),
  openDefaultBrowserSettings: (browserId) =>
    ipcRenderer.invoke('browsers:openDefaultSettings', browserId),
  scanProfile: (browserId, profileDir) => ipcRenderer.invoke('profile:scan', browserId, profileDir),
  executeMigration: (options) => ipcRenderer.invoke('migration:execute', options),
  onMigrationProgress: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, data: MigrationProgressEvent) => {
      callback(data);
    };
    ipcRenderer.on('migration:progress', handler);
    return () => ipcRenderer.removeListener('migration:progress', handler);
  },
  listBackups: () => ipcRenderer.invoke('backups:list'),
  restoreBackup: (backupId) => ipcRenderer.invoke('backups:restore', backupId),
  deleteBackup: (backupId) => ipcRenderer.invoke('backups:delete', backupId),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  showItemInFolder: (targetPath) => ipcRenderer.invoke('shell:showItemInFolder', targetPath),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  secureDeleteExportFile: (targetPath) => ipcRenderer.invoke('file:secureDelete', targetPath),
};

contextBridge.exposeInMainWorld('migratorApi', api);
