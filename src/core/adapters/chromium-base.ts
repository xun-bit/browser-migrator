import fs from 'node:fs/promises';
import path from 'node:path';
import { BrowserEngine, BrowserId, BrowserInfo, BrowserProfile } from '../../shared/types';
import { closeProcesses, isAnyProcessRunning } from '../process';
import { BrowserAdapter } from './types';

interface LocalStateInfoCacheEntry {
  name?: string;
  user_name?: string;
  shortcut_name?: string;
}

interface LocalStateJson {
  profile?: {
    info_cache?: Record<string, LocalStateInfoCacheEntry>;
  };
}

export abstract class ChromiumBrowserAdapter implements BrowserAdapter {
  abstract readonly id: BrowserId;
  abstract readonly name: string;
  readonly engine: BrowserEngine = 'chromium';
  abstract readonly supported: boolean;
  abstract readonly canBeSource: boolean;
  abstract readonly canBeTarget: boolean;
  abstract readonly processNames: string[];
  abstract readonly accentColor: string;

  protected readonly customUserDataDir?: string;

  constructor(customUserDataDir?: string) {
    this.customUserDataDir = customUserDataDir;
  }

  abstract getDefaultUserDataDir(): string;

  getUserDataDir(): string {
    return this.customUserDataDir ?? this.getDefaultUserDataDir();
  }

  getLocalStatePath(): string {
    return path.join(this.getUserDataDir(), 'Local State');
  }

  getProfilePath(profileDir: string): string {
    return path.join(this.getUserDataDir(), profileDir);
  }

  async isInstalled(): Promise<boolean> {
    try {
      const stat = await fs.stat(this.getUserDataDir());
      return stat.isDirectory();
    } catch {
      return false;
    }
  }

  async listProfiles(): Promise<BrowserProfile[]> {
    const userDataDir = this.getUserDataDir();
    if (!(await this.isInstalled())) {
      return [];
    }

    let infoCache: Record<string, LocalStateInfoCacheEntry> = {};
    try {
      const raw = await fs.readFile(this.getLocalStatePath(), 'utf-8');
      const parsed = JSON.parse(raw) as LocalStateJson;
      infoCache = parsed.profile?.info_cache ?? {};
    } catch {
      // Fallback to directory scanning if Local State is missing or unreadable
    }

    const entries = await fs.readdir(userDataDir, { withFileTypes: true });
    const profiles: BrowserProfile[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dirName = entry.name;
      const isProfileDir =
        dirName === 'Default' ||
        /^Profile \d+$/i.test(dirName) ||
        Object.prototype.hasOwnProperty.call(infoCache, dirName);

      if (!isProfileDir) continue;
      // Skip system/guest pseudo-profiles
      if (dirName === 'System Profile' || dirName === 'Guest Profile') continue;

      const profilePath = path.join(userDataDir, dirName);
      const hasPreferences = await fileExists(path.join(profilePath, 'Preferences'));
      const hasHistory = await fileExists(path.join(profilePath, 'History'));
      const hasBookmarks = await fileExists(path.join(profilePath, 'Bookmarks'));
      if (!hasPreferences && !hasHistory && !hasBookmarks) continue;

      const meta = infoCache[dirName];
      profiles.push({
        dirName,
        displayName: meta?.name || meta?.shortcut_name || (dirName === 'Default' ? '默认配置文件 (Default)' : dirName),
        userName: meta?.user_name || undefined,
        path: profilePath,
        isDefault: dirName === 'Default',
      });
    }

    profiles.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.dirName.localeCompare(b.dirName, undefined, { numeric: true });
    });

    return profiles;
  }

  async isRunning(): Promise<boolean> {
    return isAnyProcessRunning(this.processNames);
  }

  async closeBrowser(): Promise<boolean> {
    return closeProcesses(this.processNames);
  }

  async inspect(): Promise<BrowserInfo> {
    const [installed, running] = await Promise.all([this.isInstalled(), this.isRunning()]);
    const profiles = installed ? await this.listProfiles() : [];
    return {
      id: this.id,
      name: this.name,
      engine: this.engine,
      supported: this.supported,
      canBeSource: this.canBeSource,
      canBeTarget: this.canBeTarget,
      installed,
      running,
      userDataDir: this.getUserDataDir(),
      profiles,
      accentColor: this.accentColor,
    };
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
