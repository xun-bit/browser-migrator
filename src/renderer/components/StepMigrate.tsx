import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Loader2,
  Rocket,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { BrowserId, MigrationProgressEvent, MigrationSummary } from '../../shared/types';

interface Props {
  running: boolean;
  progress: MigrationProgressEvent | null;
  logs: MigrationProgressEvent[];
  summary: MigrationSummary | null;
  onRollback: (backupId: string) => Promise<void>;
  onOpenPath: (path: string) => void;
  onShowInFolder: (path: string) => void;
  onLaunchBrowser: (browserId: BrowserId, opts?: { profileDir?: string; urls?: string[] }) => void;
  onOpenDefaultSettings: (browserId: BrowserId) => void;
  onSecureDeleteCsv: (csvPath: string) => Promise<boolean>;
}

const CATEGORY_TITLES: Record<string, string> = {
  bookmarks: '书签与收藏夹',
  history: '浏览历史与下载记录',
  favicons: '网站图标 (Favicons)',
  passwords: '保存的密码',
  autofill: '自动填充与搜索引擎',
  extensions: '扩展程序与配置',
  preferences: '基础偏好设置',
};

const PASSWORD_SETTINGS_URL: Record<BrowserId, string> = {
  edge: 'edge://settings/autofill/passwords',
  chrome: 'chrome://password-manager/settings',
  brave: 'brave://password-manager/settings',
  arc: 'arc://password-manager/settings',
  firefox: 'about:logins',
};

const BROWSER_DISPLAY_NAME: Record<BrowserId, string> = {
  edge: 'Edge',
  chrome: 'Chrome',
  brave: 'Brave',
  arc: 'Arc',
  firefox: 'Firefox',
};

export const StepMigrate: React.FC<Props> = ({
  running,
  progress,
  logs,
  summary,
  onRollback,
  onOpenPath,
  onShowInFolder,
  onLaunchBrowser,
  onOpenDefaultSettings,
  onSecureDeleteCsv,
}) => {
  const [copiedKey, setCopiedKey] = useState<'source' | 'target' | null>(null);
  const [csvDeleted, setCsvDeleted] = useState(false);
  const percent = summary ? 100 : (progress?.percent ?? 0);
  const passwordCsvPath = summary?.results
    .find((r) => r.category === 'passwords')
    ?.artifacts?.find((a) => a.path.toLowerCase().endsWith('.csv'))?.path;

  const handleCopy = async (key: 'source' | 'target', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div>
      <h2 className="section-title">
        {running ? '正在执行无痛迁移...' : summary?.success ? '迁移完成！' : '迁移完成（存在部分提示）'}
      </h2>
      <p className="section-desc">
        {running
          ? progress?.message || '请稍候，正在安全合并数据库与重加密凭证...'
          : '现在可以直接打开 Google Chrome 查看书签、历史、密码与自动弹出的扩展安装提示。'}
      </p>

      <div className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
          <span>{running ? progress?.label || '执行中' : '全部任务已结束'}</span>
          <strong>{percent}%</strong>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${percent}%` }} />
        </div>
      </div>

      {/* Live logs while running */}
      {running && (
        <div className="log-list">
          {logs.map((item, idx) => (
            <div key={idx} className="log-item">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {item.status === 'running' ? (
                  <Loader2 size={16} className="spin" style={{ color: 'var(--primary)' }} />
                ) : item.status === 'error' ? (
                  <XCircle size={16} style={{ color: 'var(--danger)' }} />
                ) : item.status === 'warning' ? (
                  <AlertTriangle size={16} style={{ color: 'var(--warning)' }} />
                ) : (
                  <CheckCircle2 size={16} style={{ color: 'var(--success)' }} />
                )}
                <div>
                  <strong>{item.label}</strong>
                  <div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 2 }}>
                    {item.message}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quick Post-Migration Actions — Copyable Password URLs + Launch / Default Browser */}
      {summary && (
        <div
          className="panel"
          style={{
            marginTop: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {summary.hasV20Passwords && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                paddingBottom: 12,
                borderBottom: '1px solid var(--border)',
              }}
            >
              <div style={{ fontSize: 12.5, color: '#fde68a' }}>
                <strong>第 1 步（先导出再导入密码）：</strong>
                检测到受系统保护的 v20 密码，请复制下方地址粘贴到对应浏览器地址栏完成导出与导入，最后再切换默认浏览器：
              </div>

              <div className="url-guide-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className="badge badge-warn" style={{ flexShrink: 0 }}>
                    1. {BROWSER_DISPLAY_NAME[summary.sourceBrowserId]} 密码导出
                  </span>
                  <code className="url-code">{PASSWORD_SETTINGS_URL[summary.sourceBrowserId]}</code>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={() => handleCopy('source', PASSWORD_SETTINGS_URL[summary.sourceBrowserId])}
                >
                  {copiedKey === 'source' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === 'source' ? '已复制' : '复制'}
                </button>
              </div>

              <div className="url-guide-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className="badge badge-ok" style={{ flexShrink: 0 }}>
                    2. {BROWSER_DISPLAY_NAME[summary.targetBrowserId]} 密码导入
                  </span>
                  <code className="url-code">{PASSWORD_SETTINGS_URL[summary.targetBrowserId]}</code>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  {passwordCsvPath && !csvDeleted && (
                    <>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => onShowInFolder(passwordCsvPath)}
                      >
                        <FolderOpen size={13} />
                        定位本地 CSV
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          const ok = await onSecureDeleteCsv(passwordCsvPath);
                          if (ok) setCsvDeleted(true);
                        }}
                      >
                        <Trash2 size={13} />
                        粉碎明文 CSV
                      </button>
                    </>
                  )}
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleCopy('target', PASSWORD_SETTINGS_URL[summary.targetBrowserId])}
                  >
                    {copiedKey === 'target' ? <Check size={13} /> : <Copy size={13} />}
                    {copiedKey === 'target' ? '已复制' : '复制'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() =>
                  onLaunchBrowser(summary.targetBrowserId, {
                    profileDir: summary.targetProfileDir,
                  })
                }
              >
                <Rocket size={14} />
                立即启动 {BROWSER_DISPLAY_NAME[summary.targetBrowserId]}（触发扩展自动安装）
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => onOpenDefaultSettings(summary.targetBrowserId)}
              >
                <Globe size={14} />
                {summary.hasV20Passwords
                  ? `3. 切换默认浏览器为 ${BROWSER_DISPLAY_NAME[summary.targetBrowserId]}`
                  : `设为 Windows 默认浏览器（${BROWSER_DISPLAY_NAME[summary.targetBrowserId]}）`}
              </button>
              {!summary.hasV20Passwords && passwordCsvPath && !csvDeleted && (
                <button
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    const ok = await onSecureDeleteCsv(passwordCsvPath);
                    if (ok) setCsvDeleted(true);
                  }}
                >
                  <Trash2 size={13} />
                  安全粉碎明文 CSV
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Detailed summary after finish */}
      {summary && (
        <div className="log-list">
          {summary.results.map((res) => (
            <div key={res.category} className="log-item" style={{ flexDirection: 'column' }}>
              <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  {res.status === 'success' ? (
                    <CheckCircle2 size={17} style={{ color: 'var(--success)' }} />
                  ) : res.status === 'error' ? (
                    <XCircle size={17} style={{ color: 'var(--danger)' }} />
                  ) : (
                    <AlertTriangle size={17} style={{ color: 'var(--warning)' }} />
                  )}
                  <strong>{CATEGORY_TITLES[res.category] ?? res.category}</strong>
                </div>
                <span
                  className={`badge ${
                    res.status === 'success'
                      ? 'badge-ok'
                      : res.status === 'error'
                        ? 'badge-err'
                        : res.status === 'partial'
                          ? 'badge-warn'
                          : 'badge-muted'
                  }`}
                >
                  {res.status === 'success'
                    ? '成功'
                    : res.status === 'partial'
                      ? '部分完成'
                      : res.status === 'skipped'
                        ? '已跳过'
                        : '失败'}
                </span>
              </div>

              <div style={{ color: 'var(--text-muted)', fontSize: 12.5, paddingLeft: 26 }}>
                {res.message}
              </div>

              {res.warnings.length > 0 && (
                <div style={{ paddingLeft: 26, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {res.warnings.map((w, i) => (
                    <div key={i} style={{ color: '#fbbf24', fontSize: 12 }}>
                      ⚠ {w}
                    </div>
                  ))}
                </div>
              )}

              {res.artifacts && res.artifacts.length > 0 && res.category !== 'passwords' && (
                <div style={{ paddingLeft: 26, display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                  {res.artifacts.map((art, i) => (
                    <React.Fragment key={i}>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => onOpenPath(art.path)}
                      >
                        <ExternalLink size={13} />
                        打开：{art.label}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => onShowInFolder(art.path)}
                      >
                        <FolderOpen size={13} />
                        定位文件
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          ))}

          {summary.backupId && (
            <div className="alert-banner info" style={{ marginTop: 8 }}>
              <div>
                <strong>已创建安全快照：</strong> {summary.backupId}
                <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>
                  如迁移结果不符合预期，可随时一键恢复到迁移前的 Chrome 原始状态。
                </div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => onRollback(summary.backupId!)}
              >
                <RotateCcw size={14} />
                一键回滚此次迁移
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
