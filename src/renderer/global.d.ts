import type { MigratorApi } from '../main/preload';

declare global {
  interface Window {
    migratorApi: MigratorApi;
  }
}

export {};
