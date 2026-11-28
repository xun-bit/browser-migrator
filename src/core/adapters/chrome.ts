import os from 'node:os';
import path from 'node:path';
import { ChromiumBrowserAdapter } from './chromium-base';

export class ChromeAdapter extends ChromiumBrowserAdapter {
  readonly id = 'chrome' as const;
  readonly name = 'Google Chrome';
  readonly supported = true;
  readonly canBeSource = true;
  readonly canBeTarget = true;
  readonly processNames = ['chrome.exe'];
  readonly accentColor = '#4285F4';

  getDefaultUserDataDir(): string {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Google', 'Chrome', 'User Data');
  }
}
