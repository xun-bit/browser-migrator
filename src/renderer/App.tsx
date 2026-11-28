import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, History, Play, ShieldCheck, Sparkles } from 'lucide-react';
import type {
  BackupRecord,
  BrowserId,
  BrowserInfo,
  MigrationOptions,
  MigrationProgressEvent,
  MigrationSummary,
  ProfileScanResult,
} from '../shared/types';
import { BackupModal } from './components/BackupModal';
import { StepBrowserSelect } from './components/StepBrowserSelect';
import { StepDataSelect } from './components/StepDataSelect';
import { StepMigrate } from './components/StepMigrate';

type Step = 1 | 2 | 3;

export default function App() {
  const [step, setStep] = useState<Step>(1);
  const [browsers, setBrowsers] = useState<BrowserInfo[]>([]);
  const [loadingBrowsers, setLoadingBrowsers] = useState(true);

  const [options, setOptions] = useState<MigrationOptions>({
    sourceBrowserId: 'edge',
    sourceProfileDir: 'Default',
    targetBrowserId: 'chrome',
    targetProfileDir: 'Default',
    categories: ['bookmarks', 'history', 'favicons', 'passwords', 'autofill', 'extensions', 'preferences'],
    bookmarksMode: 'folder',
    exportPasswordsCsv: false,
    registerChromeExtensions: true,
    onlineExtensionLookup: true,
    copyExtensionSettings: true,
    createBackup: true,
    autoCloseTargetBrowser: true,
    setDefaultBrowser: true,
  });

  const [scanResult, setScanResult] = useState<ProfileScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState<MigrationProgressEvent | null>(null);
  const [logs, setLogs] = useState<MigrationProgressEvent[]>([]);
  const [summary, setSummary] = useState<MigrationSummary | null>(null);

  const [showBackups, setShowBackups] = useState(false);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const refreshBrowsers = useCallback(async () => {
    setLoadingBrowsers(true);
    try {
      const list = await window.migratorApi.listBrowsers();
      setBrowsers(list);

      setOptions((prev) => {
        const src = list.find((b) => b.id === prev.sourceBrowserId);
        const dst = list.find((b) => b.id === prev.targetBrowserId);
        return {
          ...prev,
          sourceProfileDir: src?.profiles[0]?.dirName ?? prev.sourceProfileDir,
          targetProfileDir: dst?.profiles[0]?.dirName ?? prev.targetProfileDir,
        };
      });
    } finally {
      setLoadingBrowsers(false);
    }
  }, []);

  useEffect(() => {
    refreshBrowsers();
  }, [refreshBrowsers]);

  useEffect(() => {
    return window.migratorApi.onMigrationProgress((evt) => {
      setProgress(evt);
      setLogs((prev) => {
        const idx = prev.findIndex((p) => p.step === evt.step);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = evt;
          return copy;
        }
        return [...prev, evt];
      });
    });
  }, []);

  const handleCloseBrowser = async (id: BrowserId) => {
    await window.migratorApi.closeBrowser(id);
    await refreshBrowsers();
    showToast(`已尝试关闭 ${id.toUpperCase()} 进程`);
  };

  const handleGoToStep2 = async () => {
    setStep(2);
    setScanning(true);
    setScanResult(null);
    try {
      const result = await window.migratorApi.scanProfile(
        options.sourceBrowserId,
        options.sourceProfileDir,
      );
      setScanResult(result);
    } finally {
      setScanning(false);
    }
  };

  const handleStartMigration = async () => {
    setStep(3);
    setMigrating(true);
    setSummary(null);
    setLogs([]);
    setProgress(null);
    try {
      const res = await window.migratorApi.executeMigration(options);
      setSummary(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
      setStep(2);
    } finally {
      setMigrating(false);
    }
  };

  const openBackupModal = async () => {
    const list = await window.migratorApi.listBackups();
    setBackups(list);
    setShowBackups(true);
  };

  const handleRestoreBackup = async (backupId: string) => {
    await window.migratorApi.restoreBackup(backupId);
    showToast(`已成功恢复快照：${backupId}`);
    setShowBackups(false);
  };

  const handleDeleteBackup = async (backupId: string) => {
    await window.migratorApi.deleteBackup(backupId);
    const list = await window.migratorApi.listBackups();
    setBackups(list);
    showToast('备份已删除');
  };

  const sourceInfo = browsers.find((b) => b.id === options.sourceBrowserId);
  const targetInfo = browsers.find((b) => b.id === options.targetBrowserId);
  const canProceedStep1 = Boolean(
    sourceInfo?.installed &&
      targetInfo?.installed &&
      sourceInfo.profiles.length > 0 &&
      targetInfo.profiles.length > 0,
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Sparkles size={19} />
          </div>
          <div>
            <h1>Browser Migrator</h1>
            <p>Edge → Chrome 无痛迁移 · 多浏览器可扩展架构</p>
          </div>
        </div>

        <div className="stepper">
          <div className={`step-pill ${step === 1 ? 'active' : step > 1 ? 'done' : ''}`}>
            <span className="step-num">1</span>选择浏览器
          </div>
          <div className={`step-pill ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>
            <span className="step-num">2</span>扫描与勾选
          </div>
          <div className={`step-pill ${step === 3 ? 'active' : ''}`}>
            <span className="step-num">3</span>执行迁移
          </div>
        </div>

        <button className="btn btn-ghost btn-sm" onClick={openBackupModal}>
          <History size={14} />
          备份与回滚
        </button>
      </header>

      <main className="main-content">
        {toast && (
          <div className="alert-banner info" style={{ marginTop: 0, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} />
              <span>{toast}</span>
            </div>
          </div>
        )}

        {step === 1 && (
          <StepBrowserSelect
            browsers={browsers}
            loading={loadingBrowsers}
            sourceBrowserId={options.sourceBrowserId}
            sourceProfileDir={options.sourceProfileDir}
            targetBrowserId={options.targetBrowserId}
            targetProfileDir={options.targetProfileDir}
            onSelectSourceBrowser={(id) => {
              const info = browsers.find((b) => b.id === id);
              setOptions((p) => ({
                ...p,
                sourceBrowserId: id,
                sourceProfileDir: info?.profiles[0]?.dirName ?? 'Default',
              }));
            }}
            onSelectSourceProfile={(dir) => setOptions((p) => ({ ...p, sourceProfileDir: dir }))}
            onSelectTargetBrowser={(id) => {
              const info = browsers.find((b) => b.id === id);
              setOptions((p) => ({
                ...p,
                targetBrowserId: id,
                targetProfileDir: info?.profiles[0]?.dirName ?? 'Default',
              }));
            }}
            onSelectTargetProfile={(dir) => setOptions((p) => ({ ...p, targetProfileDir: dir }))}
            onRefresh={refreshBrowsers}
            onCloseBrowser={handleCloseBrowser}
          />
        )}

        {step === 2 && (
          <StepDataSelect
            scanResult={scanResult}
            scanning={scanning}
            options={options}
            onChangeOptions={(patch) => setOptions((p) => ({ ...p, ...patch }))}
          />
        )}

        {step === 3 && (
          <StepMigrate
            running={migrating}
            progress={progress}
            logs={logs}
            summary={summary}
            onRollback={handleRestoreBackup}
            onOpenPath={(p) => window.migratorApi.openPath(p)}
            onShowInFolder={(p) => window.migratorApi.showItemInFolder(p)}
            onLaunchBrowser={async (browserId, opts) => {
              const ok = await window.migratorApi.launchBrowser(browserId, opts);
              if (!ok) {
                showToast(`未找到 ${browserId.toUpperCase()} 可执行程序，请手动打开`);
                return;
              }
              const internalUrl = opts?.urls?.find((u) =>
                /^(edge|chrome|brave|arc|about):\/\//i.test(u),
              );
              if (internalUrl) {
                showToast(
                  `已启动 ${browserId.toUpperCase()} 并复制地址 ${internalUrl}（若浏览器因安全策略未自动跳转，地址栏 Ctrl+V 回车即可）`,
                );
              }
            }}
            onOpenDefaultSettings={async (browserId) => {
              await window.migratorApi.openDefaultBrowserSettings(browserId);
              showToast('已打开 Windows 默认应用设置，点击顶部「设为默认值」即可完成切换');
            }}
            onSecureDeleteCsv={async (csvPath) => {
              const ok = await window.migratorApi.secureDeleteExportFile(csvPath);
              showToast(ok ? '已覆写并安全粉碎明文密码 CSV 文件' : '该 CSV 文件已被清理或不存在');
              return ok;
            }}
          />
        )}
      </main>

      <footer className="footer-bar">
        <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
          100% 本地处理隐私数据 · 密码与历史永不上传服务器
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          {step === 2 && (
            <button className="btn btn-ghost" onClick={() => setStep(1)}>
              <ArrowLeft size={15} />
              上一步
            </button>
          )}

          {step === 1 && (
            <button
              className="btn btn-primary"
              disabled={!canProceedStep1 || loadingBrowsers}
              onClick={handleGoToStep2}
            >
              下一步：扫描源数据
              <ArrowRight size={15} />
            </button>
          )}

          {step === 2 && (
            <button
              className="btn btn-primary"
              disabled={scanning || options.categories.length === 0}
              onClick={handleStartMigration}
            >
              <Play size={15} />
              开始无痛迁移（{options.categories.length} 项）
            </button>
          )}

          {step === 3 && !migrating && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setStep(1);
                refreshBrowsers();
              }}
            >
              返回首页
            </button>
          )}
        </div>
      </footer>

      {showBackups && (
        <BackupModal
          backups={backups}
          onClose={() => setShowBackups(false)}
          onRestore={handleRestoreBackup}
          onDelete={handleDeleteBackup}
          onOpenFolder={(p) => window.migratorApi.openPath(p)}
        />
      )}
    </div>
  );
}
