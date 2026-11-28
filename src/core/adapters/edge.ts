import os from 'node:os';
import path from 'node:path';
import { ChromiumBrowserAdapter } from './chromium-base';

export class EdgeAdapter extends ChromiumBrowserAdapter {
  readonly id = 'edge' as const;
  readonly name = 'Microsoft Edge';
  readonly supported = true;
  readonly canBeSource = true;
  readonly canBeTarget = true;
  readonly processNames = ['msedge.exe'];
  readonly accentColor = '#0078D4';

  getDefaultUserDataDir(): string {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Microsoft', 'Edge', 'User Data');
  }
}
