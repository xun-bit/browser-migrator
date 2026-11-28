import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CategoryMigrationResult, CategoryScanStats } from '../../shared/types';

interface BookmarkNode {
  date_added?: string;
  date_last_used?: string;
  date_modified?: string;
  guid?: string;
  id?: string;
  name: string;
  type: 'url' | 'folder';
  url?: string;
  children?: BookmarkNode[];
  meta_info?: Record<string, unknown>;
}

interface BookmarksFile {
  checksum?: string;
  roots: {
    bookmark_bar: BookmarkNode;
    other: BookmarkNode;
    synced: BookmarkNode;
    [key: string]: BookmarkNode;
  };
  version: number;
}

function countBookmarks(node: BookmarkNode | undefined): { urls: number; folders: number } {
  if (!node) return { urls: 0, folders: 0 };
  if (node.type === 'url') return { urls: 1, folders: 0 };
  let urls = 0;
  let folders = 0;
  for (const child of node.children ?? []) {
    if (child.type === 'folder') folders += 1;
    const sub = countBookmarks(child);
    urls += sub.urls;
    folders += sub.folders;
  }
  return { urls, folders };
}

function findMaxId(node: BookmarkNode | undefined): number {
  if (!node) return 0;
  let maxId = Number.parseInt(node.id ?? '0', 10) || 0;
  for (const child of node.children ?? []) {
    const childMax = findMaxId(child);
    if (childMax > maxId) maxId = childMax;
  }
  return maxId;
}

function collectExistingUrls(node: BookmarkNode | undefined, set: Set<string>): void {
  if (!node) return;
  if (node.type === 'url' && node.url) {
    set.add(node.url);
  }
  for (const child of node.children ?? []) {
    collectExistingUrls(child, set);
  }
}

function cloneWithFreshIds(
  node: BookmarkNode,
  nextId: () => string,
  existingUrls: Set<string>,
  dedupe: boolean,
  counters: { added: number; skipped: number },
): BookmarkNode | null {
  if (node.type === 'url') {
    if (dedupe && node.url && existingUrls.has(node.url)) {
      counters.skipped += 1;
      return null;
    }
    if (node.url) existingUrls.add(node.url);
    counters.added += 1;
    return {
      date_added: node.date_added ?? chromiumNow(),
      date_last_used: node.date_last_used ?? '0',
      guid: crypto.randomUUID(),
      id: nextId(),
      name: node.name,
      type: 'url',
      url: node.url,
    };
  }

  const children: BookmarkNode[] = [];
  for (const child of node.children ?? []) {
    const cloned = cloneWithFreshIds(child, nextId, existingUrls, dedupe, counters);
    if (cloned) children.push(cloned);
  }

  if (dedupe && children.length === 0 && (node.children?.length ?? 0) > 0) {
    return null;
  }

  return {
    children,
    date_added: node.date_added ?? chromiumNow(),
    date_last_used: '0',
    date_modified: node.date_modified ?? chromiumNow(),
    guid: crypto.randomUUID(),
    id: nextId(),
    name: node.name,
    type: 'folder',
  };
}

function chromiumNow(): string {
  // Chromium timestamp: microseconds since 1601-01-01 UTC
  const epochDiffMicros = 11644473600n * 1000000n;
  return (BigInt(Date.now()) * 1000n + epochDiffMicros).toString();
}

function createEmptyBookmarksFile(): BookmarksFile {
  const now = chromiumNow();
  return {
    roots: {
      bookmark_bar: {
        children: [],
        date_added: now,
        date_last_used: '0',
        date_modified: now,
        guid: '0bc5d13f-2cba-5d74-951f-3f233fe6c908',
        id: '1',
        name: 'Bookmarks bar',
        type: 'folder',
      },
      other: {
        children: [],
        date_added: now,
        date_last_used: '0',
        date_modified: now,
        guid: '82b081ec-3dd3-529c-8475-ab6c344590dd',
        id: '2',
        name: 'Other bookmarks',
        type: 'folder',
      },
      synced: {
        children: [],
        date_added: now,
        date_last_used: '0',
        date_modified: now,
        guid: '4cf2e351-0e85-532b-bb37-df045d8f8d0f',
        id: '3',
        name: 'Mobile bookmarks',
        type: 'folder',
      },
    },
    version: 1,
  };
}

export async function scanBookmarks(sourceProfilePath: string): Promise<CategoryScanStats> {
  const srcPath = path.join(sourceProfilePath, 'Bookmarks');
  try {
    const raw = await fs.readFile(srcPath, 'utf-8');
    const data = JSON.parse(raw) as BookmarksFile;
    const bar = countBookmarks(data.roots?.bookmark_bar);
    const other = countBookmarks(data.roots?.other);
    const synced = countBookmarks(data.roots?.synced);
    const totalUrls = bar.urls + other.urls + synced.urls;
    const totalFolders = bar.folders + other.folders + synced.folders;

    return {
      available: totalUrls > 0,
      count: totalUrls,
      detail: `${totalUrls} 个书签，${totalFolders} 个文件夹`,
    };
  } catch {
    return {
      available: false,
      count: 0,
      detail: '未检测到书签数据',
    };
  }
}

export async function migrateBookmarks(
  sourceProfilePath: string,
  targetProfilePath: string,
  mode: 'folder' | 'merge',
  sourceBrowserName = 'Edge',
): Promise<CategoryMigrationResult> {
  const srcPath = path.join(sourceProfilePath, 'Bookmarks');
  const dstPath = path.join(targetProfilePath, 'Bookmarks');

  let srcData: BookmarksFile;
  try {
    srcData = JSON.parse(await fs.readFile(srcPath, 'utf-8')) as BookmarksFile;
  } catch {
    return {
      category: 'bookmarks',
      status: 'skipped',
      migratedCount: 0,
      skippedCount: 0,
      message: '源浏览器没有书签文件，已跳过',
      warnings: [],
    };
  }

  let dstData: BookmarksFile;
  try {
    dstData = JSON.parse(await fs.readFile(dstPath, 'utf-8')) as BookmarksFile;
  } catch {
    dstData = createEmptyBookmarksFile();
  }

  const maxExisting = Math.max(
    findMaxId(dstData.roots?.bookmark_bar),
    findMaxId(dstData.roots?.other),
    findMaxId(dstData.roots?.synced),
    10,
  );
  let idSeq = maxExisting + 1;
  const nextId = () => String(idSeq++);

  const existingUrls = new Set<string>();
  collectExistingUrls(dstData.roots?.bookmark_bar, existingUrls);
  collectExistingUrls(dstData.roots?.other, existingUrls);
  collectExistingUrls(dstData.roots?.synced, existingUrls);

  const counters = { added: 0, skipped: 0 };
  const dateTag = new Date().toISOString().slice(0, 10);

  if (mode === 'folder') {
    const importedChildren: BookmarkNode[] = [];

    const barChildren = srcData.roots?.bookmark_bar?.children ?? [];
    for (const child of barChildren) {
      const cloned = cloneWithFreshIds(child, nextId, existingUrls, true, counters);
      if (cloned) importedChildren.push(cloned);
    }

    const otherChildren = srcData.roots?.other?.children ?? [];
    if (otherChildren.length > 0) {
      const otherFolder = cloneWithFreshIds(
        {
          name: '其他收藏夹',
          type: 'folder',
          children: otherChildren,
        },
        nextId,
        existingUrls,
        true,
        counters,
      );
      if (otherFolder && (otherFolder.children?.length ?? 0) > 0) {
        importedChildren.push(otherFolder);
      }
    }

    const syncedChildren = srcData.roots?.synced?.children ?? [];
    if (syncedChildren.length > 0) {
      const syncedFolder = cloneWithFreshIds(
        {
          name: '移动端收藏夹',
          type: 'folder',
          children: syncedChildren,
        },
        nextId,
        existingUrls,
        true,
        counters,
      );
      if (syncedFolder && (syncedFolder.children?.length ?? 0) > 0) {
        importedChildren.push(syncedFolder);
      }
    }

    if (importedChildren.length > 0) {
      const wrapper: BookmarkNode = {
        children: importedChildren,
        date_added: chromiumNow(),
        date_last_used: '0',
        date_modified: chromiumNow(),
        guid: crypto.randomUUID(),
        id: nextId(),
        name: `从 ${sourceBrowserName} 导入 (${dateTag})`,
        type: 'folder',
      };
      dstData.roots.bookmark_bar.children = dstData.roots.bookmark_bar.children ?? [];
      dstData.roots.bookmark_bar.children.push(wrapper);
    }
  } else {
    // Direct merge into corresponding roots with URL deduplication
    const rootPairs: Array<['bookmark_bar' | 'other' | 'synced']> = [['bookmark_bar'], ['other'], ['synced']];
    for (const [rootKey] of rootPairs) {
      const srcChildren = srcData.roots?.[rootKey]?.children ?? [];
      dstData.roots[rootKey].children = dstData.roots[rootKey].children ?? [];
      for (const child of srcChildren) {
        const cloned = cloneWithFreshIds(child, nextId, existingUrls, true, counters);
        if (cloned) {
          dstData.roots[rootKey].children!.push(cloned);
        }
      }
    }
  }

  // Delete checksum so Chrome recalculates it on launch without complaints
  delete dstData.checksum;

  await fs.mkdir(targetProfilePath, { recursive: true });
  const tmpPath = `${dstPath}.bm-tmp-${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(dstData, null, 3), 'utf-8');
  try {
    await fs.rename(tmpPath, dstPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  return {
    category: 'bookmarks',
    status: 'success',
    migratedCount: counters.added,
    skippedCount: counters.skipped,
    message: `成功迁移 ${counters.added} 个书签（跳过 ${counters.skipped} 个重复项）`,
    warnings: [],
  };
}
