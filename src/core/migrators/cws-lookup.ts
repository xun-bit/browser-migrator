export type FetchTextFn = (url: string, timeoutMs?: number) => Promise<string | null>;

/**
 * Default HTTP text fetcher with short timeout & graceful offline fallback.
 */
export const defaultFetchText: FetchTextFn = async (url: string, timeoutMs = 4500) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
      },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

function normalizeTokens(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Queries Chrome Web Store search page for an extension name and returns a high-confidence
 * 32-character Chrome Web Store extension ID when a strong slug/title match is found.
 */
export async function lookupChromeWebStoreId(
  extensionName: string,
  fetchText: FetchTextFn = defaultFetchText,
): Promise<string | null> {
  const trimmed = extensionName.trim();
  if (!trimmed || trimmed.length < 2) return null;

  const searchUrl = `https://chromewebstore.google.com/search/${encodeURIComponent(trimmed)}`;
  const html = await fetchText(searchUrl);
  if (!html) return null;

  // Match CWS detail links: /detail/<slug>/<32-char-id>
  const regex = /\/detail\/([a-z0-9-]+)\/([a-p]{32})/gi;
  const candidates = new Map<string, string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const slug = match[1].toLowerCase();
    const id = match[2].toLowerCase();
    if (!candidates.has(id)) {
      candidates.set(id, slug);
    }
  }

  if (candidates.size === 0) return null;

  const targetTokens = normalizeTokens(trimmed);
  const compactTarget = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '');

  let bestId: string | null = null;
  let bestScore = 0;

  for (const [id, slug] of candidates.entries()) {
    const compactSlug = slug.replace(/-/g, '');
    if (compactTarget && compactSlug === compactTarget) {
      return id; // Exact slug match
    }

    const slugTokens = slug.split('-').filter((t) => t.length >= 2);
    if (targetTokens.length === 0 || slugTokens.length === 0) continue;

    let matched = 0;
    for (const token of targetTokens) {
      if (slugTokens.includes(token) || compactSlug.includes(token)) {
        matched += 1;
      }
    }

    const score = matched / targetTokens.length;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  // Require high confidence (>= 0.75 token match) to avoid false-positive auto-installs
  return bestScore >= 0.75 ? bestId : null;
}
