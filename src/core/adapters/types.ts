import { BrowserEngine, BrowserId, BrowserInfo, BrowserProfile } from '../../shared/types';

/**
 * Extensible browser adapter contract.
 * Implementing this interface allows adding new browsers (Firefox, Brave, Arc, etc.)
 * without modifying the migration orchestrator or UI.
 */
export interface BrowserAdapter {
  readonly id: BrowserId;
  readonly name: string;
  readonly engine: BrowserEngine;
  readonly supported: boolean;
  readonly canBeSource: boolean;
  readonly canBeTarget: boolean;
  readonly processNames: string[];
  readonly accentColor: string;

  getUserDataDir(): string;
  getLocalStatePath(): string;
  getProfilePath(profileDir: string): string;
  isInstalled(): Promise<boolean>;
  listProfiles(): Promise<BrowserProfile[]>;
  isRunning(): Promise<boolean>;
  closeBrowser(): Promise<boolean>;
  inspect(): Promise<BrowserInfo>;
}
