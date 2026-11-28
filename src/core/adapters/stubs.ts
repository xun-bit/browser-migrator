import os from 'node:os';
import path from 'node:path';
import { BrowserEngine, BrowserId, BrowserInfo, BrowserProfile } from '../../shared/types';
import { ChromiumBrowserAdapter } from './chromium-base';
import { BrowserAdapter } from './types';

/**
 * Pre-wired Chromium adapter stub for Brave — ready to be enabled in v0.2.
 */
export class BraveAdapter extends ChromiumBrowserAdapter {
  readonly id = 'brave' as const;
  readonly name = 'Brave Browser';
  readonly supported = false;
  readonly canBeSource = false;
  readonly canBeTarget = false;
  readonly processNames = ['brave.exe'];
  readonly accentColor = '#FB542B';

  getDefaultUserDataDir(): string {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data');
  }
}

/**
 * Pre-wired Chromium adapter stub for Arc on Windows — ready to be enabled in v0.2.
 */
export class ArcAdapter extends ChromiumBrowserAdapter {
  readonly id = 'arc' as const;
  readonly name = 'Arc Browser';
  readonly supported = false;
  readonly canBeSource = false;
  readonly canBeTarget = false;
  readonly processNames = ['Arc.exe'];
  readonly accentColor = '#5E5CE6';

  getDefaultUserDataDir(): string {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Packages', 'TheBrowserCompany.Arc_ttt1ap7aakyb4', 'LocalCache', 'Local', 'Arc', 'User Data');
  }
}

/**
 * Pre-wired Gecko adapter stub for Firefox — demonstrates non-Chromium extensibility.
 */
export class FirefoxAdapter implements BrowserAdapter {
  readonly id: BrowserId = 'firefox';
  readonly name = 'Mozilla Firefox';
  readonly engine: BrowserEngine = 'gecko';
  readonly supported = false;
  readonly canBeSource = false;
  readonly canBeTarget = false;
  readonly processNames = ['firefox.exe'];
  readonly accentColor = '#FF7139';

  getUserDataDir(): string {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Mozilla', 'Firefox', 'Profiles');
  }

  getLocalStatePath(): string {
    return path.join(this.getUserDataDir(), '..', 'profiles.ini');
  }

  getProfilePath(profileDir: string): string {
    return path.join(this.getUserDataDir(), profileDir);
  }

  async isInstalled(): Promise<boolean> {
    return false;
  }

  async listProfiles(): Promise<BrowserProfile[]> {
    return [];
  }

  async isRunning(): Promise<boolean> {
    return false;
  }

  async closeBrowser(): Promise<boolean> {
    return false;
  }

  async inspect(): Promise<BrowserInfo> {
    return {
      id: this.id,
      name: this.name,
      engine: this.engine,
      supported: this.supported,
      canBeSource: this.canBeSource,
      canBeTarget: this.canBeTarget,
      installed: false,
      running: false,
      userDataDir: this.getUserDataDir(),
      profiles: [],
      accentColor: this.accentColor,
    };
  }
}
