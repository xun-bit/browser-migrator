import React from 'react';
import {
  Bookmark,
  FormInput,
  Globe,
  History,
  KeyRound,
  Loader2,
  Puzzle,
  Settings,
} from 'lucide-react';
import type { MigrationCategory, MigrationOptions, ProfileScanResult } from '../../shared/types';

interface Props {
  scanResult: ProfileScanResult | null;
  scanning: boolean;
  options: MigrationOptions;
  onChangeOptions: (patch: Partial<MigrationOptions>) => void;
}

const CATEGORY_META: {
  key: MigrationCategory;
  title: string;
  icon: React.ReactNode;
}[] = [
  { key: 'bookmarks', title: '书签与收藏夹', icon: <Bookmark size={18} /> },
  { key: 'history', title: '浏览历史与下载记录', icon: <History size={18} /> },
  { key: 'passwords', title: '保存的密码', icon: <KeyRound size={18} /> },
  { key: 'extensions', title: '扩展程序与配置', icon: <Puzzle size={18} /> },
  { key: 'autofill', title: '自动填充与搜索引擎', icon: <FormInput size={18} /> },
  { key: 'favicons', title: '网站图标 (Favicons)', icon: <Globe size={18} /> },
  { key: 'preferences', title: '基础偏好设置', icon: <Settings size={18} /> },
];

export const StepDataSelect: React.FC<Props> = ({
  scanResult,
  scanning,
  options,
  onChangeOptions,
}) => {
  if (scanning || !scanResult) {
    return (
      <div style={{ textAlign: 'center', padding: '72px 0', color: 'var(--text-muted)' }}>
        <Loader2 size={32} className="spin" style={{ color: 'var(--primary)', marginBottom: 12 }} />
        <div>正在扫描源浏览器数据（书签、历史、密码、扩展...）</div>
      </div>
    );
  }

  const toggleCategory = (cat: MigrationCategory) => {
    const exists = options.categories.includes(cat);
    const next = exists
      ? options.categories.filter((c) => c !== cat)
      : [...options.categories, cat];
    onChangeOptions({ categories: next });
  };

  return (
    <div>
      <h2 className="section-title">勾选需要迁移的数据项</h2>
      <p className="section-desc">
        已实时扫描源配置文件，所有迁移均采用增量合并与去重策略，并在写入前自动备份目标 Chrome 配置。
      </p>

      <div className="category-grid">
        {CATEGORY_META.map(({ key, title, icon }) => {
          const stat = scanResult.categories[key];
          const checked = options.categories.includes(key);
          return (
            <div
              key={key}
              className={`cat-card ${checked ? 'checked' : ''}`}
              onClick={() => toggleCategory(key)}
            >
              <div className="cat-icon">{icon}</div>
              <div className="cat-body">
                <div className="cat-title-row">
                  <span className="cat-title">{title}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {}}
                    style={{ width: 16, height: 16, accentColor: '#3b82f6' }}
                  />
                </div>
                <div className="cat-detail">{stat.detail}</div>
                {stat.warning && <div className="cat-warn">⚠ {stat.warning}</div>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Granular Migration Options */}
      <div className="options-box">
        <label className="option-row">
          <input
            type="checkbox"
            checked={options.createBackup}
            onChange={(e) => onChangeOptions({ createBackup: e.target.checked })}
          />
          <span>迁移前自动完整备份目标 Chrome 配置（支持一键回滚）</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.autoCloseTargetBrowser !== false}
            onChange={(e) => onChangeOptions({ autoCloseTargetBrowser: e.target.checked })}
          />
          <span>迁移开始时自动关闭目标浏览器（防止 SQLite 数据库被锁定失败）</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.exportPasswordsCsv}
            onChange={(e) => onChangeOptions({ exportPasswordsCsv: e.target.checked })}
          />
          <span>额外导出明文密码 CSV 备份（隐私提示：默认关闭，仅在需要手动导入时勾选）</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.registerChromeExtensions}
            onChange={(e) => onChangeOptions({ registerChromeExtensions: e.target.checked })}
          />
          <span>写入注册表触发 Chrome 启动时自动安装扩展</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.onlineExtensionLookup}
            onChange={(e) => onChangeOptions({ onlineExtensionLookup: e.target.checked })}
          />
          <span>联网查询 Chrome 商店匹配扩展 ID（仅发扩展名称，绝不上传历史/密码）</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.copyExtensionSettings}
            onChange={(e) => onChangeOptions({ copyExtensionSettings: e.target.checked })}
          />
          <span>同步复制同 ID 扩展的本地设置数据</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            checked={options.setDefaultBrowser}
            onChange={(e) => onChangeOptions({ setDefaultBrowser: e.target.checked })}
          />
          <span>迁移完成后拉起默认应用设置，一键将目标浏览器设为默认</span>
        </label>

        <div className="option-row" style={{ gridColumn: '1 / -1' }}>
          <span style={{ color: 'var(--text-muted)' }}>书签导入方式：</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="radio"
              name="bookmarksMode"
              checked={options.bookmarksMode === 'folder'}
              onChange={() => onChangeOptions({ bookmarksMode: 'folder' })}
            />
            放入独立「从 Edge 导入」文件夹（推荐，整洁不混乱）
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', marginLeft: 14 }}>
            <input
              type="radio"
              name="bookmarksMode"
              checked={options.bookmarksMode === 'merge'}
              onChange={() => onChangeOptions({ bookmarksMode: 'merge' })}
            />
            直接去重合并到对应书签栏
          </label>
        </div>
      </div>

      {/* Extensions Preview */}
      {scanResult.extensions.length > 0 && (
        <div className="ext-preview">
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            已识别的扩展程序预览（{scanResult.extensions.length} 个）
          </div>
          <div className="ext-list">
            {scanResult.extensions.map((ext) => (
              <span key={ext.id} className="ext-chip">
                <span>{ext.name}</span>
                {ext.chromeStoreId ? (
                  <span className="badge badge-ok">{ext.mappedViaTable ? '自动映射' : 'CWS'}</span>
                ) : (
                  <span className="badge badge-warn">清单直达</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
