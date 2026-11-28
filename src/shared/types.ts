export type BrowserId = 'edge' | 'chrome' | 'brave' | 'arc' | 'firefox';

export type BrowserEngine = 'chromium' | 'gecko';

export type MigrationCategory =
  | 'bookmarks'
  | 'history'
  | 'favicons'
  | 'passwords'
  | 'autofill'
  | 'extensions'
  | 'preferences';

export interface BrowserProfile {
  dirName: string;
  displayName: string;
  userName?: string;
  path: string;
  isDefault: boolean;
}

export interface BrowserInfo {
  id: BrowserId;
  name: string;
  engine: BrowserEngine;
  supported: boolean;
  canBeSource: boolean;
  canBeTarget: boolean;
  installed: boolean;
  running: boolean;
  userDataDir: string;
  profiles: BrowserProfile[];
  accentColor: string;
}

export interface ExtensionItem {
  id: string;
  name: string;
  version: string;
  sourceStore: 'cws' | 'edge' | 'local';
  chromeStoreId?: string;
  chromeStoreUrl?: string;
  mappedViaTable?: boolean;
  mappedViaOnline?: boolean;
  hasLocalSettings: boolean;
}

export interface CategoryScanStats {
  available: boolean;
  count: number;
  detail: string;
  warning?: string;
}

export interface ProfileScanResult {
  sourceBrowserId: BrowserId;
  sourceProfileDir: string;
  scannedAt: string;
  categories: Record<MigrationCategory, CategoryScanStats>;
  extensions: ExtensionItem[];
  passwordBreakdown: {
    total: number;
    v10Decryptable: number;
    v20AppBound: number;
    emptyOrPlain: number;
  };
}

export interface MigrationOptions {
  sourceBrowserId: BrowserId;
  sourceProfileDir: string;
  targetBrowserId: BrowserId;
  targetProfileDir: string;
  categories: MigrationCategory[];
  /** Place imported bookmarks into a dedicated folder or merge directly */
  bookmarksMode: 'folder' | 'merge';
  /** Also export a Chrome-compatible passwords CSV as backup/fallback */
  exportPasswordsCsv: boolean;
  /** Write HKCU Chrome External Extensions registry keys for automatic install */
  registerChromeExtensions: boolean;
  /** Online lookup Chrome Web Store IDs for Edge Add-ons not in the built-in map */
  onlineExtensionLookup: boolean;
  /** Copy extension Local/Sync Extension Settings for matching CWS IDs */
  copyExtensionSettings: boolean;
  /** Automatically create a full backup of target profile before writing */
  createBackup: boolean;
  /** Automatically close running target browser before writing files to avoid SQLite file locks */
  autoCloseTargetBrowser?: boolean;
  /** Open Windows Default Apps Settings after migration to set target browser as default */
  setDefaultBrowser: boolean;
}

export interface MigrationProgressEvent {
  step: MigrationCategory | 'backup' | 'prepare' | 'finish';
  label: string;
  percent: number;
  status: 'running' | 'done' | 'warning' | 'error';
  message: string;
}

export interface CategoryMigrationResult {
  category: MigrationCategory;
  status: 'success' | 'partial' | 'skipped' | 'error';
  migratedCount: number;
  skippedCount: number;
  message: string;
  warnings: string[];
  artifacts?: {
    label: string;
    path: string;
  }[];
}

export interface MigrationSummary {
  success: boolean;
  startedAt: string;
  finishedAt: string;
  backupId?: string;
  backupPath?: string;
  results: CategoryMigrationResult[];
  exportDir?: string;
  targetBrowserId: BrowserId;
  targetProfileDir: string;
  sourceBrowserId: BrowserId;
  sourceProfileDir: string;
  defaultBrowserPrompted?: boolean;
  hasV20Passwords?: boolean;
}

export interface BackupRecord {
  id: string;
  createdAt: string;
  targetBrowserId: BrowserId;
  targetProfileDir: string;
  targetProfilePath: string;
  backupPath: string;
  sizeBytes: number;
  files: string[];
}
