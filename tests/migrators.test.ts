import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChromeAdapter } from '../src/core/adapters/chrome';
import { EdgeAdapter } from '../src/core/adapters/edge';
import { BrowserRegistry } from '../src/core/adapters/registry';
import { BackupManager } from '../src/core/backup';
import {
  decryptChromiumV10,
  DpapiProvider,
  encryptChromiumV10,
} from '../src/core/crypto/dpapi';
import { createEmptySqlite, openSqliteFile, queryAll, saveSqliteFile } from '../src/core/db/sqlite';
import { MigrationEngine } from '../src/core/engine';

// Deterministic mock DPAPI provider (replaces Windows ProtectedData in unit tests)
const mockDpapi: DpapiProvider = {
  async protect(plain: Buffer): Promise<Buffer> {
    return Buffer.from(plain.map((b) => b ^ 0x5a));
  },
  async unprotect(encrypted: Buffer): Promise<Buffer> {
    return Buffer.from(encrypted.map((b) => b ^ 0x5a));
  },
};

async function createMockLocalState(userDataDir: string, masterKey: Buffer, profileName: string): Promise<void> {
  const protectedKey = await mockDpapi.protect(masterKey);
  const fullKey = Buffer.concat([Buffer.from('DPAPI', 'ascii'), protectedKey]);
  await fs.mkdir(userDataDir, { recursive: true });
  await fs.writeFile(
    path.join(userDataDir, 'Local State'),
    JSON.stringify({
      os_crypt: { encrypted_key: fullKey.toString('base64') },
      profile: {
        info_cache: {
          Default: { name: profileName, user_name: 'user@example.com' },
        },
      },
    }),
    'utf-8',
  );
}

describe('Edge -> Chrome Migration Engine', () => {
  let tmpRoot: string;
  let edgeUserData: string;
  let chromeUserData: string;
  let edgeProfile: string;
  let chromeProfile: string;
  let backupRoot: string;
  let exportRoot: string;
  let edgeKey: Buffer;
  let chromeKey: Buffer;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bm-test-'));
    edgeUserData = path.join(tmpRoot, 'Edge', 'User Data');
    chromeUserData = path.join(tmpRoot, 'Chrome', 'User Data');
    edgeProfile = path.join(edgeUserData, 'Default');
    chromeProfile = path.join(chromeUserData, 'Default');
    backupRoot = path.join(tmpRoot, 'backups');
    exportRoot = path.join(tmpRoot, 'exports');

    await fs.mkdir(edgeProfile, { recursive: true });
    await fs.mkdir(chromeProfile, { recursive: true });

    edgeKey = crypto.randomBytes(32);
    chromeKey = crypto.randomBytes(32);
    await createMockLocalState(edgeUserData, edgeKey, 'Edge Work');
    await createMockLocalState(chromeUserData, chromeKey, 'Chrome Personal');

    // 1. Seed Bookmarks
    await fs.writeFile(
      path.join(edgeProfile, 'Bookmarks'),
      JSON.stringify({
        version: 1,
        roots: {
          bookmark_bar: {
            id: '1',
            name: 'Bookmarks bar',
            type: 'folder',
            children: [
              { id: '10', name: 'GitHub', type: 'url', url: 'https://github.com' },
              { id: '11', name: 'Duplicate', type: 'url', url: 'https://google.com' },
            ],
          },
          other: { id: '2', name: 'Other', type: 'folder', children: [] },
          synced: { id: '3', name: 'Mobile', type: 'folder', children: [] },
        },
      }),
    );

    await fs.writeFile(
      path.join(chromeProfile, 'Bookmarks'),
      JSON.stringify({
        version: 1,
        roots: {
          bookmark_bar: {
            id: '1',
            name: 'Bookmarks bar',
            type: 'folder',
            children: [{ id: '4', name: 'Google', type: 'url', url: 'https://google.com' }],
          },
          other: { id: '2', name: 'Other', type: 'folder', children: [] },
          synced: { id: '3', name: 'Mobile', type: 'folder', children: [] },
        },
      }),
    );

    // 2. Seed History SQLite
    const edgeHist = await createEmptySqlite();
    edgeHist.run(`
      CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER);
      CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER, from_visit INTEGER, transition INTEGER);
      CREATE TABLE downloads (id INTEGER PRIMARY KEY, guid TEXT, target_path TEXT, start_time INTEGER);
      CREATE TABLE downloads_url_chains (id INTEGER, chain_index INTEGER, url TEXT);
    `);
    edgeHist.run(`INSERT INTO urls VALUES (1, 'https://github.com', 'GitHub', 5, 13300000000000000)`);
    edgeHist.run(`INSERT INTO urls VALUES (2, 'https://google.com', 'Google', 10, 13300000000000005)`);
    edgeHist.run(`INSERT INTO visits VALUES (1, 1, 13300000000000000, 0, 0)`);
    edgeHist.run(`INSERT INTO downloads VALUES (1, 'dl-guid-1', 'C:\\Downloads\\app.exe', 13300000000000001)`);
    edgeHist.run(`INSERT INTO downloads_url_chains VALUES (1, 0, 'https://example.com/app.exe')`);
    await saveSqliteFile(edgeHist, path.join(edgeProfile, 'History'));
    edgeHist.close();

    const chromeHist = await createEmptySqlite();
    chromeHist.run(`
      CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER);
      CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER, from_visit INTEGER, transition INTEGER);
      CREATE TABLE downloads (id INTEGER PRIMARY KEY, guid TEXT, target_path TEXT, start_time INTEGER);
      CREATE TABLE downloads_url_chains (id INTEGER, chain_index INTEGER, url TEXT);
    `);
    chromeHist.run(`INSERT INTO urls VALUES (1, 'https://google.com', 'Google', 2, 13300000000000001)`);
    await saveSqliteFile(chromeHist, path.join(chromeProfile, 'History'));
    chromeHist.close();

    // 3. Seed Login Data SQLite (1 v10 password + 1 v20 App-Bound password)
    const edgeLogin = await createEmptySqlite();
    edgeLogin.run(`
      CREATE TABLE logins (
        origin_url TEXT NOT NULL,
        signon_realm TEXT NOT NULL,
        username_value TEXT,
        password_value BLOB,
        blacklisted_by_user INTEGER DEFAULT 0
      );
    `);
    const encPass = encryptChromiumV10('SuperSecret!2026', edgeKey);
    const fakeV20 = Buffer.concat([Buffer.from('v20', 'ascii'), crypto.randomBytes(32)]);
    edgeLogin.run(
      'INSERT INTO logins (origin_url, signon_realm, username_value, password_value, blacklisted_by_user) VALUES (?, ?, ?, ?, 0)',
      ['https://github.com/login', 'https://github.com/', 'alice', new Uint8Array(encPass)],
    );
    edgeLogin.run(
      'INSERT INTO logins (origin_url, signon_realm, username_value, password_value, blacklisted_by_user) VALUES (?, ?, ?, ?, 0)',
      ['https://bank.example.com', 'https://bank.example.com/', 'alice', new Uint8Array(fakeV20)],
    );
    await saveSqliteFile(edgeLogin, path.join(edgeProfile, 'Login Data'));
    edgeLogin.close();

    const chromeLogin = await createEmptySqlite();
    chromeLogin.run(`
      CREATE TABLE logins (
        origin_url TEXT NOT NULL,
        signon_realm TEXT NOT NULL,
        username_value TEXT,
        password_value BLOB,
        blacklisted_by_user INTEGER DEFAULT 0
      );
    `);
    await saveSqliteFile(chromeLogin, path.join(chromeProfile, 'Login Data'));
    chromeLogin.close();

    // 4. Seed Web Data (Autofill + Custom Search Engine)
    const edgeWeb = await createEmptySqlite();
    edgeWeb.run(`
      CREATE TABLE autofill (name TEXT, value TEXT, count INTEGER);
      CREATE TABLE keywords (id INTEGER PRIMARY KEY, short_name TEXT, keyword TEXT, url TEXT, prepopulate_id INTEGER);
    `);
    edgeWeb.run(`INSERT INTO autofill VALUES ('email', 'alice@example.com', 3)`);
    edgeWeb.run(`INSERT INTO keywords VALUES (10, 'GitHub Search', 'gh', 'https://github.com/search?q={searchTerms}', 0)`);
    await saveSqliteFile(edgeWeb, path.join(edgeProfile, 'Web Data'));
    edgeWeb.close();

    // 5. Seed Preferences + Extensions (1 Edge-mapped uBlock Origin + 1 Edge unmapped resolved via online lookup + 1 CWS native)
    const edgeUblockId = 'odfafepnkmbhccpbejgmiehpchacaeak';
    const edgeOnlineExtId = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const cwsExtId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    await fs.writeFile(
      path.join(edgeProfile, 'Preferences'),
      JSON.stringify({
        homepage: 'https://github.com',
        download: { default_directory: 'C:\\Downloads' },
        extensions: {
          settings: {
            [edgeUblockId]: {
              location: 1,
              manifest: {
                name: 'uBlock Origin',
                version: '1.60.0',
                update_url: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx',
              },
            },
            [edgeOnlineExtId]: {
              location: 1,
              manifest: {
                name: 'FeHelper Web Tool',
                version: '3.0.0',
                update_url: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx',
              },
            },
            [cwsExtId]: {
              location: 1,
              manifest: {
                name: 'My CWS Tool',
                version: '2.0.0',
                update_url: 'https://clients2.google.com/service/update2/crx',
              },
            },
          },
        },
      }),
    );

    await fs.writeFile(path.join(chromeProfile, 'Preferences'), JSON.stringify({ existing_chrome_key: true }));
    const extSettingDir = path.join(edgeProfile, 'Local Extension Settings', cwsExtId);
    await fs.mkdir(extSettingDir, { recursive: true });
    await fs.writeFile(path.join(extSettingDir, 'CURRENT'), 'MANIFEST-000001');
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('discovers profiles, scans data, migrates everything cleanly, and supports one-click rollback', async () => {
    const edgeAdapter = new EdgeAdapter(edgeUserData);
    const chromeAdapter = new ChromeAdapter(chromeUserData);
    const registry = new BrowserRegistry([edgeAdapter, chromeAdapter]);
    const backupManager = new BackupManager(backupRoot);

    const registeredExtensions: string[] = [];
    const defaultBrowserCalls: string[] = [];
    const mockOnlineCwsId = 'cccccccccccccccccccccccccccccccc';
    const engine = new MigrationEngine({
      registry,
      backupManager,
      dpapi: mockDpapi,
      exportRootDir: exportRoot,
      registerExtensionFn: async (id) => {
        registeredExtensions.push(id);
      },
      fetchTextFn: async () =>
        `<a href="/detail/fehelper-web-tool/${mockOnlineCwsId}">FeHelper Web Tool</a>`,
      openDefaultBrowserFn: async (browserId) => {
        defaultBrowserCalls.push(browserId);
        return true;
      },
    });

    // Verify profile discovery
    const edgeProfiles = await edgeAdapter.listProfiles();
    expect(edgeProfiles).toHaveLength(1);
    expect(edgeProfiles[0].displayName).toBe('Edge Work');

    // Scan source
    const scan = await engine.scanSourceProfile('edge', 'Default');
    expect(scan.categories.bookmarks.count).toBe(2);
    expect(scan.categories.history.count).toBe(3); // 2 urls + 1 download
    expect(scan.passwordBreakdown.v10Decryptable).toBe(1);
    expect(scan.passwordBreakdown.v20AppBound).toBe(1);
    expect(scan.extensions).toHaveLength(3);

    // Execute full migration
    const summary = await engine.execute({
      sourceBrowserId: 'edge',
      sourceProfileDir: 'Default',
      targetBrowserId: 'chrome',
      targetProfileDir: 'Default',
      categories: ['bookmarks', 'history', 'passwords', 'autofill', 'extensions', 'preferences'],
      bookmarksMode: 'folder',
      exportPasswordsCsv: true,
      registerChromeExtensions: true,
      onlineExtensionLookup: true,
      copyExtensionSettings: true,
      createBackup: true,
      autoCloseTargetBrowser: false,
      setDefaultBrowser: true,
    });

    expect(summary.success).toBe(true);
    expect(summary.backupId).toBeTruthy();
    // Because mock profile includes a v20 password, default browser switch waits until user finishes password export/import
    expect(summary.hasV20Passwords).toBe(true);
    expect(summary.defaultBrowserPrompted).toBe(false);
    expect(defaultBrowserCalls).toEqual([]);

    // Verify Bookmarks: deduped google.com, added github.com inside imported folder
    const chromeBookmarks = JSON.parse(await fs.readFile(path.join(chromeProfile, 'Bookmarks'), 'utf-8'));
    expect(chromeBookmarks.roots.bookmark_bar.children).toHaveLength(2);
    const importedFolder = chromeBookmarks.roots.bookmark_bar.children[1];
    expect(importedFolder.name).toContain('Microsoft Edge');
    expect(importedFolder.children).toHaveLength(1);
    expect(importedFolder.children[0].url).toBe('https://github.com');

    // Verify History: merged urls, visits, downloads
    const migratedHist = await openSqliteFile(path.join(chromeProfile, 'History'));
    const urls = queryAll<{ url: string; visit_count: number }>(migratedHist, 'SELECT url, visit_count FROM urls ORDER BY url');
    expect(urls).toHaveLength(2);
    expect(urls.find((u) => u.url === 'https://google.com')?.visit_count).toBe(10);
    const downloads = queryAll<{ guid: string }>(migratedHist, 'SELECT guid FROM downloads');
    expect(downloads).toHaveLength(1);
    migratedHist.close();

    // Verify Passwords: re-encrypted with Chrome's AES master key & decryptable back to plaintext!
    const migratedLogin = await openSqliteFile(path.join(chromeProfile, 'Login Data'));
    const logins = queryAll<{ username_value: string; password_value: Uint8Array }>(
      migratedLogin,
      'SELECT username_value, password_value FROM logins',
    );
    expect(logins).toHaveLength(1); // 1 v10 migrated, 1 v20 gracefully skipped with warning
    expect(decryptChromiumV10(logins[0].password_value, chromeKey)).toBe('SuperSecret!2026');
    migratedLogin.close();

    // Verify CSV fallback was generated
    const passRes = summary.results.find((r) => r.category === 'passwords');
    expect(passRes?.status).toBe('partial'); // because of v20 warning
    expect(passRes?.artifacts?.[0]?.path).toContain('edge-passwords-export.csv');

    // Verify Extensions: uBlock mapped via table + FeHelper matched online + CWS native ID registered + settings copied
    expect(registeredExtensions).toContain('cjpalhdlnbpafiamejdnhcphjbkeiagm');
    expect(registeredExtensions).toContain(mockOnlineCwsId);
    expect(registeredExtensions).toContain('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const copiedSetting = await fs.readFile(
      path.join(chromeProfile, 'Local Extension Settings', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'CURRENT'),
      'utf-8',
    );
    expect(copiedSetting).toBe('MANIFEST-000001');

    // Verify Preferences preserved Chrome keys & added Edge homepage
    const migratedPrefs = JSON.parse(await fs.readFile(path.join(chromeProfile, 'Preferences'), 'utf-8'));
    expect(migratedPrefs.existing_chrome_key).toBe(true);
    expect(migratedPrefs.homepage).toBe('https://github.com');

    // Verify One-Click Rollback restores original Chrome Bookmarks & Preferences!
    await backupManager.restoreBackup(summary.backupId!);
    const restoredBookmarks = JSON.parse(await fs.readFile(path.join(chromeProfile, 'Bookmarks'), 'utf-8'));
    expect(restoredBookmarks.roots.bookmark_bar.children).toHaveLength(1);
    const restoredPrefs = JSON.parse(await fs.readFile(path.join(chromeProfile, 'Preferences'), 'utf-8'));
    expect(restoredPrefs.homepage).toBeUndefined();
  });
});
