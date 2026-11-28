import os from 'node:os';
import path from 'node:path';
import {
  CategoryMigrationResult,
  MigrationCategory,
  MigrationOptions,
  MigrationProgressEvent,
  MigrationSummary,
  ProfileScanResult,
} from '../shared/types';
import { BrowserRegistry } from './adapters/registry';
import { BackupManager } from './backup';
import { openDefaultBrowserSettings } from './browser-launch';
import { DpapiProvider, windowsDpapiProvider } from './crypto/dpapi';
import { migrateAutofill, scanAutofill } from './migrators/autofill';
import { migrateBookmarks, scanBookmarks } from './migrators/bookmarks';
import { FetchTextFn } from './migrators/cws-lookup';
import { migrateExtensions, scanExtensions } from './migrators/extensions';
import { migrateFavicons, scanFavicons } from './migrators/favicons';
import { migrateHistory, scanHistory } from './migrators/history';
import { migratePasswords, scanPasswords } from './migrators/passwords';
import { migratePreferences, scanPreferences } from './migrators/preferences';

const CATEGORY_LABELS: Record<MigrationCategory, string> = {
  bookmarks: '书签与收藏夹',
  history: '浏览历史与下载记录',
  favicons: '网站图标 (Favicons)',
  passwords: '保存的密码',
  autofill: '表单自动填充与搜索引擎',
  extensions: '扩展程序与配置',
  preferences: '基础偏好设置',
};

export interface EngineDependencies {
  registry?: BrowserRegistry;
  backupManager?: BackupManager;
  dpapi?: DpapiProvider;
  exportRootDir?: string;
  registerExtensionFn?: (chromeExtensionId: string) => Promise<void>;
  fetchTextFn?: FetchTextFn;
  openDefaultBrowserFn?: (browserId: MigrationOptions['targetBrowserId']) => Promise<boolean>;
}

export class MigrationEngine {
  readonly registry: BrowserRegistry;
  readonly backupManager: BackupManager;
  private readonly dpapi: DpapiProvider;
  private readonly exportRootDir: string;
  private readonly registerExtensionFn?: (chromeExtensionId: string) => Promise<void>;
  private readonly fetchTextFn?: FetchTextFn;
  private readonly openDefaultBrowserFn: (browserId: MigrationOptions['targetBrowserId']) => Promise<boolean>;

  constructor(deps: EngineDependencies = {}) {
    this.registry = deps.registry ?? new BrowserRegistry();
    this.backupManager = deps.backupManager ?? new BackupManager();
    this.dpapi = deps.dpapi ?? windowsDpapiProvider;
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    this.exportRootDir = deps.exportRootDir ?? path.join(localAppData, 'BrowserMigrator', 'exports');
    this.registerExtensionFn = deps.registerExtensionFn;
    this.fetchTextFn = deps.fetchTextFn;
    this.openDefaultBrowserFn = deps.openDefaultBrowserFn ?? openDefaultBrowserSettings;
  }

  async scanSourceProfile(
    sourceBrowserId: MigrationOptions['sourceBrowserId'],
    sourceProfileDir: string,
  ): Promise<ProfileScanResult> {
    const sourceAdapter = this.registry.get(sourceBrowserId);
    const sourceProfilePath = sourceAdapter.getProfilePath(sourceProfileDir);

    const [bookmarks, history, favicons, passwordScan, autofill, extScan, preferences] =
      await Promise.all([
        scanBookmarks(sourceProfilePath),
        scanHistory(sourceProfilePath),
        scanFavicons(sourceProfilePath),
        scanPasswords(sourceProfilePath),
        scanAutofill(sourceProfilePath),
        scanExtensions(sourceProfilePath),
        scanPreferences(sourceProfilePath),
      ]);

    return {
      sourceBrowserId,
      sourceProfileDir,
      scannedAt: new Date().toISOString(),
      categories: {
        bookmarks,
        history,
        favicons,
        passwords: passwordScan.stats,
        autofill,
        extensions: extScan.stats,
        preferences,
      },
      extensions: extScan.extensions,
      passwordBreakdown: passwordScan.breakdown,
    };
  }

  async execute(
    options: MigrationOptions,
    onProgress?: (event: MigrationProgressEvent) => void,
  ): Promise<MigrationSummary> {
    const startedAt = new Date().toISOString();
    const sourceAdapter = this.registry.get(options.sourceBrowserId);
    const targetAdapter = this.registry.get(options.targetBrowserId);
    const sourceProfilePath = sourceAdapter.getProfilePath(options.sourceProfileDir);
    const targetProfilePath = targetAdapter.getProfilePath(options.targetProfileDir);

    const exportDir = path.join(
      this.exportRootDir,
      `migration-${startedAt.replace(/[:.]/g, '-')}`,
    );

    const totalSteps = options.categories.length + (options.createBackup ? 1 : 0);
    let completedSteps = 0;
    const calcPercent = () =>
      totalSteps === 0 ? 100 : Math.min(99, Math.round((completedSteps / totalSteps) * 100));

    onProgress?.({
      step: 'prepare',
      label: '准备迁移环境',
      percent: 2,
      status: 'running',
      message: `正在准备从 ${sourceAdapter.name} (${options.sourceProfileDir}) 迁移至 ${targetAdapter.name} (${options.targetProfileDir})`,
    });

    // Automatically close running target browser before writing to prevent Windows SQLite EPERM/EBUSY locks
    const shouldAutoClose = options.autoCloseTargetBrowser !== false;
    if (await targetAdapter.isRunning()) {
      if (shouldAutoClose) {
        onProgress?.({
          step: 'prepare',
          label: '关闭目标浏览器解除文件锁定',
          percent: 4,
          status: 'running',
          message: `检测到 ${targetAdapter.name} 正在运行，正在自动安全关闭以解除数据库锁定...`,
        });
        const closed = await targetAdapter.closeBrowser();
        if (!closed) {
          throw new Error(
            `${targetAdapter.name} 仍在运行且无法自动关闭，请手动彻底退出 ${targetAdapter.name}（含系统托盘后台进程）后再试`,
          );
        }
        onProgress?.({
          step: 'prepare',
          label: '关闭目标浏览器解除文件锁定',
          percent: 5,
          status: 'done',
          message: `已安全关闭 ${targetAdapter.name}，文件锁已释放`,
        });
      }
    }

    let backupId: string | undefined;
    let backupPath: string | undefined;

    if (options.createBackup) {
      onProgress?.({
        step: 'backup',
        label: '备份目标浏览器配置',
        percent: Math.max(5, calcPercent()),
        status: 'running',
        message: '正在为目标浏览器配置文件创建完整快照，以便随时一键回滚...',
      });
      const backup = await this.backupManager.createBackup(
        options.targetBrowserId,
        options.targetProfileDir,
        targetProfilePath,
      );
      backupId = backup.id;
      backupPath = backup.backupPath;
      completedSteps += 1;
      onProgress?.({
        step: 'backup',
        label: '备份目标浏览器配置',
        percent: calcPercent(),
        status: 'done',
        message: `备份完成（共 ${backup.files.length} 个文件/目录）`,
      });
    }

    const results: CategoryMigrationResult[] = [];

    for (const category of options.categories) {
      const label = CATEGORY_LABELS[category];
      onProgress?.({
        step: category,
        label,
        percent: calcPercent(),
        status: 'running',
        message: `正在迁移${label}...`,
      });

      let result: CategoryMigrationResult;
      try {
        switch (category) {
          case 'bookmarks':
            result = await migrateBookmarks(
              sourceProfilePath,
              targetProfilePath,
              options.bookmarksMode,
              sourceAdapter.name,
            );
            break;
          case 'history':
            result = await migrateHistory(sourceProfilePath, targetProfilePath);
            break;
          case 'favicons':
            result = await migrateFavicons(sourceProfilePath, targetProfilePath);
            break;
          case 'passwords':
            result = await migratePasswords({
              sourceProfilePath,
              sourceLocalStatePath: sourceAdapter.getLocalStatePath(),
              targetProfilePath,
              targetLocalStatePath: targetAdapter.getLocalStatePath(),
              exportCsv: options.exportPasswordsCsv,
              exportDir,
              dpapi: this.dpapi,
            });
            break;
          case 'autofill':
            result = await migrateAutofill(sourceProfilePath, targetProfilePath);
            break;
          case 'extensions':
            result = await migrateExtensions({
              sourceProfilePath,
              targetProfilePath,
              registerChromeExtensions: options.registerChromeExtensions,
              onlineExtensionLookup: options.onlineExtensionLookup,
              copyExtensionSettings: options.copyExtensionSettings,
              exportDir,
              registerExtensionFn: this.registerExtensionFn,
              fetchTextFn: this.fetchTextFn,
            });
            break;
          case 'preferences':
            result = await migratePreferences(sourceProfilePath, targetProfilePath);
            break;
        }
      } catch (err) {
        result = {
          category,
          status: 'error',
          migratedCount: 0,
          skippedCount: 0,
          message: err instanceof Error ? err.message : String(err),
          warnings: [],
        };
      }

      results.push(result);
      completedSteps += 1;

      onProgress?.({
        step: category,
        label,
        percent: calcPercent(),
        status:
          result.status === 'error'
            ? 'error'
            : result.status === 'partial'
              ? 'warning'
              : 'done',
        message: result.message,
      });
    }

    const finishedAt = new Date().toISOString();
    const hasError = results.some((r) => r.status === 'error');
    const hasV20Passwords = results.some(
      (r) => r.category === 'passwords' && r.warnings.some((w) => w.includes('v20')),
    );

    // Only auto-open Windows Default Browser Settings immediately when no manual v20 password export is pending.
    // Otherwise let the user finish exporting passwords from the source browser and importing into target first.
    let defaultBrowserPrompted = false;
    if (options.setDefaultBrowser && !hasV20Passwords) {
      defaultBrowserPrompted = await this.openDefaultBrowserFn(options.targetBrowserId);
    }

    onProgress?.({
      step: 'finish',
      label: '迁移完成',
      percent: 100,
      status: hasError ? 'warning' : 'done',
      message: hasError ? '迁移已完成，部分模块存在错误，请查看详情' : '所有选中数据已迁移完成！',
    });

    return {
      success: !hasError,
      startedAt,
      finishedAt,
      backupId,
      backupPath,
      results,
      exportDir,
      targetBrowserId: options.targetBrowserId,
      targetProfileDir: options.targetProfileDir,
      sourceBrowserId: options.sourceBrowserId,
      sourceProfileDir: options.sourceProfileDir,
      defaultBrowserPrompted,
      hasV20Passwords,
    };
  }
}
