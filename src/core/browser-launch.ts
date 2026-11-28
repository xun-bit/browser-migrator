import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BrowserId } from '../shared/types';

const execFileAsync = promisify(execFile);

const BROWSER_EXECUTABLE_CANDIDATES: Record<BrowserId, string[]> = {
  chrome: [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ],
  edge: [
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ],
  brave: [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ],
  arc: [],
  firefox: [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Mozilla Firefox', 'firefox.exe'),
  ],
};

const WINDOWS_DEFAULT_APPS_URI: Record<BrowserId, string> = {
  chrome: 'ms-settings:defaultapps?registeredAppUser=Google%20Chrome',
  edge: 'ms-settings:defaultapps?registeredAppUser=Microsoft%20Edge',
  brave: 'ms-settings:defaultapps?registeredAppUser=Brave',
  arc: 'ms-settings:defaultapps',
  firefox: 'ms-settings:defaultapps?registeredAppUser=Firefox',
};

export const BROWSER_PASSWORD_SETTINGS_URL: Record<BrowserId, string> = {
  edge: 'edge://settings/autofill/passwords',
  chrome: 'chrome://password-manager/settings',
  brave: 'brave://password-manager/settings',
  arc: 'arc://password-manager/settings',
  firefox: 'about:logins',
};

export async function findBrowserExecutable(browserId: BrowserId): Promise<string | null> {
  const candidates = BROWSER_EXECUTABLE_CANDIDATES[browserId] ?? [];
  for (const exe of candidates) {
    try {
      await fs.access(exe);
      return exe;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Launches the specified browser detached with optional profile directory and URLs to open.
 */
export async function launchBrowser(
  browserId: BrowserId,
  options: { profileDir?: string; urls?: string[] } = {},
): Promise<boolean> {
  const exe = await findBrowserExecutable(browserId);
  if (!exe) return false;

  const args: string[] = [];
  if (options.profileDir) {
    args.push(`--profile-directory=${options.profileDir}`);
  }
  if (options.urls && options.urls.length > 0) {
    args.push(...options.urls);
  }

  const child = spawn(exe, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return true;
}

/**
 * Opens Windows Default Apps Settings directly to the target browser so the user can
 * click "Set default" in one click (compliant with Windows UserChoice hash protection).
 */
export async function openDefaultBrowserSettings(browserId: BrowserId): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  const uri = WINDOWS_DEFAULT_APPS_URI[browserId] ?? 'ms-settings:defaultapps';
  try {
    await execFileAsync('cmd.exe', ['/c', 'start', '', uri], {
      windowsHide: true,
      timeout: 5000,
    });
    return true;
  } catch {
    try {
      await execFileAsync('cmd.exe', ['/c', 'start', '', 'ms-settings:defaultapps'], {
        windowsHide: true,
        timeout: 5000,
      });
      return true;
    } catch {
      return false;
    }
  }
}
