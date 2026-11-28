import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Copy, KeyRound, RefreshCw, XCircle } from 'lucide-react';
import type { BrowserId, BrowserInfo } from '../../shared/types';

const PASSWORD_URLS: Record<BrowserId, { exportUrl: string; importUrl: string }> = {
  edge: {
    exportUrl: 'edge://settings/autofill/passwords',
    importUrl: 'edge://settings/autofill/passwords',
  },
  chrome: {
    exportUrl: 'chrome://password-manager/settings',
    importUrl: 'chrome://password-manager/settings',
  },
  brave: {
    exportUrl: 'brave://password-manager/settings',
    importUrl: 'brave://password-manager/settings',
  },
  arc: {
    exportUrl: 'arc://password-manager/settings',
    importUrl: 'arc://password-manager/settings',
  },
  firefox: {
    exportUrl: 'about:logins',
    importUrl: 'about:logins',
  },
};

interface Props {
  browsers: BrowserInfo[];
  loading: boolean;
  sourceBrowserId: BrowserId;
  sourceProfileDir: string;
  targetBrowserId: BrowserId;
  targetProfileDir: string;
  onSelectSourceBrowser: (id: BrowserId) => void;
  onSelectSourceProfile: (dir: string) => void;
  onSelectTargetBrowser: (id: BrowserId) => void;
  onSelectTargetProfile: (dir: string) => void;
  onRefresh: () => void;
  onCloseBrowser: (id: BrowserId) => Promise<void>;
}

export const StepBrowserSelect: React.FC<Props> = ({
  browsers,
  loading,
  sourceBrowserId,
  sourceProfileDir,
  targetBrowserId,
  targetProfileDir,
  onSelectSourceBrowser,
  onSelectSourceProfile,
  onSelectTargetBrowser,
  onSelectTargetProfile,
  onRefresh,
  onCloseBrowser,
}) => {
  const [copiedKey, setCopiedKey] = useState<'source' | 'target' | null>(null);
  const sourceBrowser = browsers.find((b) => b.id === sourceBrowserId);
  const targetBrowser = browsers.find((b) => b.id === targetBrowserId);
  const runningBrowsers = [sourceBrowser, targetBrowser].filter(
    (b): b is BrowserInfo => Boolean(b && b.running),
  );

  const handleCopy = async (key: 'source' | 'target', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Fallback: user can still select-all on the code text
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h2 className="section-title">选择源浏览器与目标浏览器</h2>
          <p className="section-desc">
            自动检测本机已安装的浏览器及多用户配置文件。架构已预留 Brave、Arc、Firefox 适配器，后续可直接扩展。
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          重新检测
        </button>
      </div>

      <div className="two-col">
        {/* Source Panel */}
        <div className="panel">
          <div className="panel-header">
            <h3>源浏览器（迁出）</h3>
            {sourceBrowser?.running && <span className="badge badge-warn">运行中</span>}
          </div>
          <div className="browser-list">
            {browsers.map((b) => {
              const disabled = !b.supported || !b.installed || b.id === targetBrowserId;
              const selected = b.id === sourceBrowserId;
              return (
                <div
                  key={b.id}
                  className={`browser-card ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}
                  onClick={() => !disabled && onSelectSourceBrowser(b.id)}
                >
                  <div className="browser-left">
                    <span className="browser-dot" style={{ background: b.accentColor }} />
                    <div>
                      <div className="browser-name">{b.name}</div>
                      <div className="browser-sub">
                        {!b.supported
                          ? '适配器已预留 · 即将支持'
                          : b.installed
                            ? `检测到 ${b.profiles.length} 个配置文件`
                            : '未检测到安装目录'}
                      </div>
                    </div>
                  </div>
                  {!b.supported ? (
                    <span className="badge badge-muted">即将支持</span>
                  ) : b.installed ? (
                    <span className="badge badge-ok">就绪</span>
                  ) : (
                    <span className="badge badge-muted">未安装</span>
                  )}
                </div>
              );
            })}
          </div>

          {sourceBrowser && sourceBrowser.profiles.length > 0 && (
            <div className="profile-select">
              <label>源配置文件 (Profile)</label>
              <select
                className="select-input"
                value={sourceProfileDir}
                onChange={(e) => onSelectSourceProfile(e.target.value)}
              >
                {sourceBrowser.profiles.map((p) => (
                  <option key={p.dirName} value={p.dirName}>
                    {p.displayName} {p.userName ? `(${p.userName})` : ''} — {p.dirName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="arrow-divider">
          <ArrowRight size={28} />
        </div>

        {/* Target Panel */}
        <div className="panel">
          <div className="panel-header">
            <h3>目标浏览器（迁入）</h3>
            {targetBrowser?.running && <span className="badge badge-warn">运行中</span>}
          </div>
          <div className="browser-list">
            {browsers.map((b) => {
              const disabled = !b.supported || !b.installed || b.id === sourceBrowserId;
              const selected = b.id === targetBrowserId;
              return (
                <div
                  key={b.id}
                  className={`browser-card ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}
                  onClick={() => !disabled && onSelectTargetBrowser(b.id)}
                >
                  <div className="browser-left">
                    <span className="browser-dot" style={{ background: b.accentColor }} />
                    <div>
                      <div className="browser-name">{b.name}</div>
                      <div className="browser-sub">
                        {!b.supported
                          ? '适配器已预留 · 即将支持'
                          : b.installed
                            ? `检测到 ${b.profiles.length} 个配置文件`
                            : '未检测到安装目录'}
                      </div>
                    </div>
                  </div>
                  {!b.supported ? (
                    <span className="badge badge-muted">即将支持</span>
                  ) : b.installed ? (
                    <span className="badge badge-ok">就绪</span>
                  ) : (
                    <span className="badge badge-muted">未安装</span>
                  )}
                </div>
              );
            })}
          </div>

          {targetBrowser && targetBrowser.profiles.length > 0 && (
            <div className="profile-select">
              <label>目标配置文件 (Profile)</label>
              <select
                className="select-input"
                value={targetProfileDir}
                onChange={(e) => onSelectTargetProfile(e.target.value)}
              >
                {targetBrowser.profiles.map((p) => (
                  <option key={p.dirName} value={p.dirName}>
                    {p.displayName} {p.userName ? `(${p.userName})` : ''} — {p.dirName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {runningBrowsers.length > 0 && (
        <div className="alert-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={18} />
            <span>
              检测到{' '}
              <strong>{runningBrowsers.map((b) => b.name).join('、')}</strong>{' '}
              正在运行。为避免 SQLite 数据库文件被占用锁定，建议在迁移前关闭浏览器。
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            {runningBrowsers.map((b) => (
              <button
                key={b.id}
                className="btn btn-warn btn-sm"
                onClick={() => onCloseBrowser(b.id)}
              >
                <XCircle size={14} />
                关闭 {b.name.split(' ').pop()}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Copyable Password Export / Import URLs */}
      <div className="url-guide-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
          <KeyRound size={15} style={{ color: 'var(--primary)' }} />
          <span>密码导出 / 导入地址（如需手动导出 CSV 或核对密码，复制粘贴到对应浏览器地址栏）</span>
        </div>

        <div className="url-guide-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="badge badge-info" style={{ flexShrink: 0 }}>
              {sourceBrowser?.name ?? sourceBrowserId} · 密码导出
            </span>
            <code className="url-code">{PASSWORD_URLS[sourceBrowserId].exportUrl}</code>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            style={{ flexShrink: 0 }}
            onClick={() => handleCopy('source', PASSWORD_URLS[sourceBrowserId].exportUrl)}
          >
            {copiedKey === 'source' ? <Check size={13} /> : <Copy size={13} />}
            {copiedKey === 'source' ? '已复制' : '复制地址'}
          </button>
        </div>

        <div className="url-guide-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="badge badge-ok" style={{ flexShrink: 0 }}>
              {targetBrowser?.name ?? targetBrowserId} · 密码导入
            </span>
            <code className="url-code">{PASSWORD_URLS[targetBrowserId].importUrl}</code>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            style={{ flexShrink: 0 }}
            onClick={() => handleCopy('target', PASSWORD_URLS[targetBrowserId].importUrl)}
          >
            {copiedKey === 'target' ? <Check size={13} /> : <Copy size={13} />}
            {copiedKey === 'target' ? '已复制' : '复制地址'}
          </button>
        </div>
      </div>
    </div>
  );
};
