import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { CategoryMigrationResult, CategoryScanStats, ExtensionItem } from '../../shared/types';
import { defaultFetchText, FetchTextFn, lookupChromeWebStoreId } from './cws-lookup';
import { EDGE_TO_CHROME_EXTENSION_MAP } from './extension-map';

const execFileAsync = promisify(execFile);

const CHROME_UPDATE_URL = 'https://clients2.google.com/service/update2/crx';

interface EdgePrefExtensionEntry {
  location?: number;
  manifest?: {
    name?: string;
    version?: string;
    update_url?: string;
  };
  path?: string;
  state?: number;
  from_webstore?: boolean;
}

interface PreferencesJson {
  extensions?: {
    settings?: Record<string, EdgePrefExtensionEntry>;
  };
}

const IGNORED_EXTENSION_IDS = new Set([
  'nmmhkkegccagdldgiimedpiccmgmieda',
  'pkedcjkdefgpdelpbcmbmeomcjbeemfm',
  'mhjfbmdgcfjbbpaeojofohoefgiehjai',
  'ghbmnnjooekpmoecnnnilnnbdlolhkhi',
  'jmjflgjpcpepeafmmgdpfkogkghcpiha',
  'ihmafllikibpmigkcoadcmckbfhibefp',
]);

async function resolveLocalizedName(extVersionDir: string, rawName: string): Promise<string> {
  if (!rawName.startsWith('__MSG_') || !rawName.endsWith('__')) {
    return rawName;
  }
  const msgKey = rawName.slice(6, -2);
  const localesDir = path.join(extVersionDir, '_locales');
  const preferredLocales = ['zh_CN', 'zh', 'en', 'en_US'];

  try {
    const dirs = await fs.readdir(localesDir);
    const ordered = [
      ...preferredLocales.filter((l) => dirs.includes(l)),
      ...dirs.filter((d) => !preferredLocales.includes(d)),
    ];
    for (const locale of ordered) {
      try {
        const raw = await fs.readFile(path.join(localesDir, locale, 'messages.json'), 'utf-8');
        const json = JSON.parse(raw) as Record<string, { message?: string }>;
        const match =
          json[msgKey] ??
          Object.entries(json).find(([k]) => k.toLowerCase() === msgKey.toLowerCase())?.[1];
        if (match?.message) {
          return match.message;
        }
      } catch {
        // try next locale
      }
    }
  } catch {
    // no _locales
  }
  return rawName;
}

async function dirExists(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function scanExtensions(sourceProfilePath: string): Promise<{
  stats: CategoryScanStats;
  extensions: ExtensionItem[];
}> {
  const extensions: ExtensionItem[] = [];
  const seenIds = new Set<string>();

  let prefSettings: Record<string, EdgePrefExtensionEntry> = {};
  try {
    const raw = await fs.readFile(path.join(sourceProfilePath, 'Preferences'), 'utf-8');
    const parsed = JSON.parse(raw) as PreferencesJson;
    prefSettings = parsed.extensions?.settings ?? {};
  } catch {
    // Fallback to Extensions/ directory scan
  }

  const extRootDir = path.join(sourceProfilePath, 'Extensions');
  let extDirNames: string[] = [];
  try {
    const entries = await fs.readdir(extRootDir, { withFileTypes: true });
    extDirNames = entries.filter((e) => e.isDirectory() && e.name !== 'Temp').map((e) => e.name);
  } catch {
    // No Extensions directory
  }

  const allIds = new Set<string>([...Object.keys(prefSettings), ...extDirNames]);

  for (const id of allIds) {
    if (seenIds.has(id) || IGNORED_EXTENSION_IDS.has(id)) continue;
    if (!/^[a-p]{32}$/.test(id)) continue;

    const pref = prefSettings[id];
    if (pref?.location === 5 || pref?.location === 10) continue;

    let name = pref?.manifest?.name ?? '';
    let version = pref?.manifest?.version ?? '';
    let updateUrl = pref?.manifest?.update_url ?? '';

    const extIdDir = path.join(extRootDir, id);
    let versionDir = '';
    try {
      const versions = (await fs.readdir(extIdDir)).sort().reverse();
      if (versions.length > 0) {
        versionDir = path.join(extIdDir, versions[0]);
        const manifestRaw = await fs.readFile(path.join(versionDir, 'manifest.json'), 'utf-8');
        const manifest = JSON.parse(manifestRaw) as {
          name?: string;
          version?: string;
          update_url?: string;
        };
        name = name || manifest.name || id;
        version = version || manifest.version || versions[0];
        updateUrl = updateUrl || manifest.update_url || '';
      }
    } catch {
      // Extension might only exist in Preferences
    }

    if (!name) continue;
    if (versionDir) {
      name = await resolveLocalizedName(versionDir, name);
    }

    const lowerUpdate = updateUrl.toLowerCase();
    let sourceStore: 'cws' | 'edge' | 'local' = 'local';
    let chromeStoreId: string | undefined;
    let mappedViaTable = false;

    if (lowerUpdate.includes('clients2.google.com')) {
      sourceStore = 'cws';
      chromeStoreId = id;
    } else if (lowerUpdate.includes('edge.microsoft.com')) {
      sourceStore = 'edge';
      const mapped = EDGE_TO_CHROME_EXTENSION_MAP[id];
      if (mapped) {
        chromeStoreId = mapped.chromeId;
        mappedViaTable = true;
      }
    } else if (EDGE_TO_CHROME_EXTENSION_MAP[id]) {
      sourceStore = 'edge';
      chromeStoreId = EDGE_TO_CHROME_EXTENSION_MAP[id].chromeId;
      mappedViaTable = true;
    }

    const hasLocalSettings =
      (await dirExists(path.join(sourceProfilePath, 'Local Extension Settings', id))) ||
      (await dirExists(path.join(sourceProfilePath, 'Sync Extension Settings', id)));

    seenIds.add(id);
    extensions.push({
      id,
      name,
      version: version || 'unknown',
      sourceStore,
      chromeStoreId,
      chromeStoreUrl: chromeStoreId
        ? `https://chromewebstore.google.com/detail/${chromeStoreId}`
        : `https://chromewebstore.google.com/search/${encodeURIComponent(name)}`,
      mappedViaTable,
      hasLocalSettings,
    });
  }

  extensions.sort((a, b) => a.name.localeCompare(b.name));

  const autoInstallable = extensions.filter((e) => Boolean(e.chromeStoreId)).length;
  const manualCount = extensions.length - autoInstallable;

  return {
    stats: {
      available: extensions.length > 0,
      count: extensions.length,
      detail: `${extensions.length} 个扩展（${autoInstallable} 个可自动在 Chrome 商店触发安装${manualCount > 0 ? `，${manualCount} 个生成一键直达清单` : ''}）`,
    },
    extensions,
  };
}

export interface MigrateExtensionsParams {
  sourceProfilePath: string;
  targetProfilePath: string;
  registerChromeExtensions: boolean;
  onlineExtensionLookup?: boolean;
  copyExtensionSettings: boolean;
  exportDir?: string;
  registerExtensionFn?: (chromeExtensionId: string) => Promise<void>;
  fetchTextFn?: FetchTextFn;
}

async function registerChromeExtensionWindows(chromeExtensionId: string): Promise<void> {
  if (process.platform !== 'win32') return;
  const regKey = `HKCU\\Software\\Google\\Chrome\\Extensions\\${chromeExtensionId}`;
  await execFileAsync(
    'reg.exe',
    ['add', regKey, '/v', 'update_url', '/t', 'REG_SZ', '/d', CHROME_UPDATE_URL, '/f'],
    { windowsHide: true, timeout: 5000 },
  );
}

function buildExtensionsHtmlReport(extensions: ExtensionItem[]): string {
  const rows = extensions
    .map((ext) => {
      const badge = ext.chromeStoreId
        ? ext.mappedViaOnline
          ? '<span class="badge mapped">已联网匹配 CWS · 自动安装</span>'
          : ext.mappedViaTable
            ? '<span class="badge mapped">已内置映射 CWS · 自动安装</span>'
            : '<span class="badge cws">Chrome 商店原生 ID · 自动安装</span>'
        : '<span class="badge manual">商店未找到 · 需手动安装</span>';
      const btnLabel = ext.chromeStoreId ? '打开 Chrome 商店页面' : '在 Chrome 商店搜索';
      return `<tr>
        <td><strong>${escapeHtml(ext.name)}</strong><br/><small>${escapeHtml(ext.id)} · v${escapeHtml(ext.version)}</small></td>
        <td>${badge}</td>
        <td><a class="btn" href="${escapeHtml(ext.chromeStoreUrl ?? '#')}" target="_blank" rel="noopener">${btnLabel}</a></td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Chrome 扩展迁移清单 — Browser Migrator</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 32px; }
  .wrap { max-width: 920px; margin: 0 auto; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  p { color: #94a3b8; margin-top: 0; }
  table { width: 100%; border-collapse: collapse; background: #1e293b; border-radius: 12px; overflow: hidden; margin-top: 20px; }
  th, td { padding: 14px 16px; border-bottom: 1px solid #334155; text-align: left; }
  th { background: #0b1220; font-size: 13px; color: #94a3b8; }
  small { color: #64748b; font-family: ui-monospace, monospace; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  .cws { background: rgba(34,197,94,.18); color: #4ade80; }
  .mapped { background: rgba(59,130,246,.2); color: #60a5fa; }
  .manual { background: rgba(245,158,11,.2); color: #fbbf24; }
  .btn { display: inline-block; padding: 7px 14px; border-radius: 8px; background: #3b82f6; color: #fff; text-decoration: none; font-size: 13px; font-weight: 500; }
  .btn:hover { background: #2563eb; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>Chrome 扩展迁移清单</h1>
    <p>已通过 Windows 注册表（HKCU\\Software\\Google\\Chrome\\Extensions）注册的扩展将在下次打开 Chrome 时自动提示安装；其余扩展可点击下方按钮快速直达 Chrome 商店。</p>
    <table>
      <thead><tr><th>扩展名称 / ID</th><th>识别状态</th><th>快速安装</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</body>
</html>`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function migrateExtensions(params: MigrateExtensionsParams): Promise<CategoryMigrationResult> {
  const {
    sourceProfilePath,
    targetProfilePath,
    registerChromeExtensions,
    onlineExtensionLookup = true,
    copyExtensionSettings,
    exportDir,
    registerExtensionFn = registerChromeExtensionWindows,
    fetchTextFn = defaultFetchText,
  } = params;

  const { extensions } = await scanExtensions(sourceProfilePath);
  if (extensions.length === 0) {
    return {
      category: 'extensions',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '未检测到用户安装的扩展程序',
      warnings: [],
    };
  }

  // Online lookup Chrome Web Store IDs for Edge Add-ons not found in the built-in map
  let onlineMatchedCount = 0;
  if (onlineExtensionLookup) {
    const unmapped = extensions.filter((e) => !e.chromeStoreId);
    await Promise.all(
      unmapped.map(async (ext) => {
        const foundId = await lookupChromeWebStoreId(ext.name, fetchTextFn);
        if (foundId) {
          ext.chromeStoreId = foundId;
          ext.chromeStoreUrl = `https://chromewebstore.google.com/detail/${foundId}`;
          ext.mappedViaOnline = true;
          onlineMatchedCount += 1;
        }
      }),
    );
  }

  let registeredCount = 0;
  let settingsCopiedCount = 0;
  let unmappedCount = 0;
  const warnings: string[] = [];
  const artifacts: { label: string; path: string }[] = [];

  for (const ext of extensions) {
    if (ext.chromeStoreId) {
      if (registerChromeExtensions) {
        try {
          await registerExtensionFn(ext.chromeStoreId);
          registeredCount += 1;
        } catch (err) {
          warnings.push(`注册扩展 ${ext.name} 失败：${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (copyExtensionSettings && ext.hasLocalSettings) {
        for (const folder of ['Local Extension Settings', 'Sync Extension Settings']) {
          const srcDir = path.join(sourceProfilePath, folder, ext.id);
          const dstDir = path.join(targetProfilePath, folder, ext.chromeStoreId);
          if (await dirExists(srcDir)) {
            await fs.mkdir(path.dirname(dstDir), { recursive: true });
            await fs.cp(srcDir, dstDir, { recursive: true, force: true });
            settingsCopiedCount += 1;
          }
        }
      }
    } else {
      unmappedCount += 1;
    }
  }

  if (exportDir) {
    await fs.mkdir(exportDir, { recursive: true });
    const reportPath = path.join(exportDir, 'extensions-migration-report.html');
    await fs.writeFile(reportPath, buildExtensionsHtmlReport(extensions), 'utf-8');
    artifacts.push({ label: '扩展一键安装清单 (HTML)', path: reportPath });
  }

  if (unmappedCount > 0) {
    warnings.push(`有 ${unmappedCount} 个扩展在 Chrome 应用商店未匹配到，已列入 HTML 清单供手动安装。`);
  }

  const onlineNote = onlineMatchedCount > 0 ? `（含 ${onlineMatchedCount} 个联网自动匹配）` : '';

  return {
    category: 'extensions',
    status: unmappedCount > 0 && registeredCount === 0 ? 'partial' : 'success',
    migratedCount: registeredCount,
    skippedCount: unmappedCount,
    message: `已注册 ${registeredCount} 个扩展供 Chrome 启动时自动安装${onlineNote}，迁移 ${settingsCopiedCount} 份扩展本地配置`,
    warnings,
    artifacts,
  };
}
