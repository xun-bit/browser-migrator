import fs from 'node:fs/promises';
import path from 'node:path';
import { CategoryMigrationResult, CategoryScanStats } from '../../shared/types';

const SAFE_PREF_KEYS = [
  ['homepage'],
  ['homepage_is_newtabpage'],
  ['session', 'restore_on_startup'],
  ['session', 'startup_urls'],
  ['download', 'default_directory'],
  ['download', 'prompt_for_download'],
  ['intl', 'accept_languages'],
  ['spellcheck', 'dictionaries'],
  ['bookmark_bar', 'show_on_all_tabs'],
];

function getNested(obj: Record<string, unknown>, keyPath: string[]): unknown {
  let curr: unknown = obj;
  for (const key of keyPath) {
    if (!curr || typeof curr !== 'object' || !(key in (curr as Record<string, unknown>))) {
      return undefined;
    }
    curr = (curr as Record<string, unknown>)[key];
  }
  return curr;
}

function setNested(obj: Record<string, unknown>, keyPath: string[], value: unknown): void {
  let curr: Record<string, unknown> = obj;
  for (let i = 0; i < keyPath.length - 1; i++) {
    const key = keyPath[i];
    if (!curr[key] || typeof curr[key] !== 'object') {
      curr[key] = {};
    }
    curr = curr[key] as Record<string, unknown>;
  }
  curr[keyPath[keyPath.length - 1]] = value;
}

export async function scanPreferences(sourceProfilePath: string): Promise<CategoryScanStats> {
  const srcPath = path.join(sourceProfilePath, 'Preferences');
  try {
    const raw = await fs.readFile(srcPath, 'utf-8');
    const json = JSON.parse(raw) as Record<string, unknown>;
    let found = 0;
    for (const keyPath of SAFE_PREF_KEYS) {
      if (getNested(json, keyPath) !== undefined) {
        found += 1;
      }
    }
    return {
      available: found > 0,
      count: found,
      detail: `${found} 项通用偏好设置（主页、启动页、下载目录、语言等）`,
    };
  } catch {
    return {
      available: false,
      count: 0,
      detail: '未检测到 Preferences 配置文件',
    };
  }
}

export async function migratePreferences(
  sourceProfilePath: string,
  targetProfilePath: string,
): Promise<CategoryMigrationResult> {
  const srcPath = path.join(sourceProfilePath, 'Preferences');
  const dstPath = path.join(targetProfilePath, 'Preferences');

  let srcJson: Record<string, unknown>;
  try {
    srcJson = JSON.parse(await fs.readFile(srcPath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return {
      category: 'preferences',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有 Preferences 文件，已跳过',
      warnings: [],
    };
  }

  let dstJson: Record<string, unknown> = {};
  try {
    dstJson = JSON.parse(await fs.readFile(dstPath, 'utf-8')) as Record<string, unknown>;
  } catch {
    dstJson = {};
  }

  let migrated = 0;
  for (const keyPath of SAFE_PREF_KEYS) {
    const val = getNested(srcJson, keyPath);
    if (val !== undefined) {
      setNested(dstJson, keyPath, val);
      migrated += 1;
    }
  }

  await fs.mkdir(targetProfilePath, { recursive: true });
  const tmpPath = `${dstPath}.bm-tmp-${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(dstJson), 'utf-8');
  try {
    await fs.rename(tmpPath, dstPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  return {
    category: 'preferences',
    status: 'success',
    migratedCount: migrated,
    skippedCount: 0,
    message: `已同步 ${migrated} 项通用偏好设置`,
    warnings: [],
  };
}
