import { browser } from 'wxt/browser';
import { library } from './storage';
import { appendDebugLog, sanitizeUrlForLog } from './debug-log';

const MAX_CACHED_IMAGES = 60;

// CDNs whose DOM URLs often appear as plain http:// (e.g. Xiaohongshu carousel slides)
// even though HTTPS is natively supported and required by Chrome MV3 optional_host_permissions.
const HTTPS_UPGRADE_HOST_RE = /(?:^|\.)(?:xhscdn\.com|xiaohongshu\.com|qpic\.cn|qlogo\.cn|twimg\.com|githubusercontent\.com|zhimg\.com|hdslb\.com)$/i;

// Fast in-memory session cache (also ensures seamless operation in Node/Vitest without IndexedDB).
const memoryImageCache = new Map<string, Blob>();

export function normalizeCdnImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' && HTTPS_UPGRADE_HOST_RE.test(parsed.hostname)) {
      parsed.protocol = 'https:';
      return parsed.href;
    }
    return parsed.href;
  } catch {
    return trimmed;
  }
}

function cacheKeysFor(url: string): string[] {
  const trimmed = url.trim();
  const normalized = normalizeCdnImageUrl(trimmed);
  return normalized && normalized !== trimmed ? [normalized, trimmed] : trimmed ? [trimmed] : [];
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) return null;
  try {
    const mime = match[1] || 'image/jpeg';
    const binary = atob(match[2]!);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.length > 0 ? new Blob([bytes], { type: mime }) : null;
  } catch {
    return null;
  }
}

export async function putCachedImageBlob(url: string, blob: Blob, sourceUrl = ''): Promise<void> {
  if (!url.trim() || !blob.size) return;
  const canonical = normalizeCdnImageUrl(url);
  for (const key of cacheKeysFor(url)) {
    memoryImageCache.set(key, blob);
  }
  try {
    if (library?.imageCache) {
      await library.imageCache.put({
        url: canonical,
        originalUrl: url.trim(),
        sourceUrl,
        blob,
        mime: blob.type || 'image/jpeg',
        size: blob.size,
        cachedAt: new Date().toISOString(),
      });
      const total = await library.imageCache.count();
      if (total > MAX_CACHED_IMAGES) {
        const oldest = await library.imageCache.orderBy('cachedAt').limit(total - MAX_CACHED_IMAGES).toArray();
        if (oldest.length) {
          await library.imageCache.bulkDelete(oldest.map(item => item.url));
        }
      }
    }
  } catch {
    // IndexedDB unavailable (e.g., restricted test env or quota) — in-memory cache still holds the blob.
  }
}

export async function getCachedImageBlob(url: string): Promise<Blob | null> {
  const keys = cacheKeysFor(url);
  for (const key of keys) {
    const mem = memoryImageCache.get(key);
    if (mem && mem.size > 0) return mem;
  }
  try {
    if (library?.imageCache) {
      for (const key of keys) {
        const rec = await library.imageCache.get(key);
        if (rec?.blob && rec.blob.size > 0) {
          for (const k of keys) memoryImageCache.set(k, rec.blob);
          return rec.blob;
        }
      }
    }
  } catch {
    // Ignore IndexedDB lookup failure.
  }
  return null;
}

export async function countCachedImages(): Promise<number> {
  try {
    if (library?.imageCache) return await library.imageCache.count();
  } catch {
    // Fall through to in-memory count.
  }
  return memoryImageCache.size;
}

export async function clearImageCache(): Promise<void> {
  memoryImageCache.clear();
  try {
    if (library?.imageCache) await library.imageCache.clear();
  } catch {
    // Ignore IndexedDB clear failure.
  }
}

interface PageCapturedImage {
  url: string;
  dataUrl: string;
}

// Self-contained function executed inside the active source webpage tab.
// Uses the tab's real Referer, cookies, and browser HTTP/image cache to grab anti-hotlink images.
async function captureImagesInsidePage(targetUrls: string[]): Promise<PageCapturedImage[]> {
  const results: PageCapturedImage[] = [];

  const toHttpsIfNeeded = (raw: string): string => {
    try {
      const u = new URL(raw);
      if (location.protocol === 'https:' && u.protocol === 'http:') {
        u.protocol = 'https:';
        return u.href;
      }
      return u.href;
    } catch {
      return raw;
    }
  };

  const blobToCompactDataUrl = async (blob: Blob): Promise<string | null> => {
    if (!blob.size) return null;
    try {
      if (typeof createImageBitmap === 'function' && (blob.size > 900_000 || !/^image\/(?:jpeg|png)$/i.test(blob.type))) {
        const bitmap = await createImageBitmap(blob);
        try {
          const maxDim = 1600;
          const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
            if (dataUrl.startsWith('data:image/')) return dataUrl;
          }
        } finally {
          bitmap.close();
        }
      }
    } catch {
      // Fall back to raw FileReader conversion below.
    }
    if (blob.size > 4_000_000) return null;
    return new Promise<string | null>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  };

  const tryCanvasFromDom = (targetUrl: string): string | null => {
    const cleanPath = (() => {
      try {
        const u = new URL(targetUrl);
        return `${u.hostname}${u.pathname}`;
      } catch {
        return targetUrl;
      }
    })();
    const imgs = Array.from(document.querySelectorAll('img'));
    const match = imgs.find(img => {
      if (!img.complete || !img.naturalWidth || !img.naturalHeight) return false;
      const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '';
      return src === targetUrl || src.includes(cleanPath);
    });
    if (!match) return null;
    try {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(match.naturalWidth, match.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(match.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(match.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(match, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      return dataUrl.startsWith('data:image/') ? dataUrl : null;
    } catch {
      // Cross-origin tainted canvas — expected when server omits CORS headers.
      return null;
    }
  };

  for (const originalUrl of targetUrls.slice(0, 9)) {
    let dataUrl: string | null = null;
    const candidates = Array.from(new Set([toHttpsIfNeeded(originalUrl), originalUrl]));
    for (const candidate of candidates) {
      try {
        const res = await fetch(candidate, { credentials: 'include' });
        if (res.ok) {
          const blob = await res.blob();
          dataUrl = await blobToCompactDataUrl(blob);
          if (dataUrl) break;
        }
      } catch {
        // Try next candidate or DOM canvas fallback.
      }
    }
    if (!dataUrl) {
      dataUrl = tryCanvasFromDom(originalUrl);
    }
    if (dataUrl) {
      results.push({ url: originalUrl, dataUrl });
    }
  }
  return results;
}

export async function captureImagesFromTab(
  tabId: number,
  urls: string[],
  sourceUrl = '',
): Promise<Map<string, Blob>> {
  const captured = new Map<string, Blob>();
  const cleanUrls = Array.from(new Set(urls.map(u => u.trim()).filter(u => /^https?:\/\//i.test(u)))).slice(0, 9);
  if (!cleanUrls.length || !browser.scripting?.executeScript) return captured;

  try {
    const execResults = await browser.scripting.executeScript({
      target: { tabId },
      func: captureImagesInsidePage,
      args: [cleanUrls],
    });
    const payload = execResults[0]?.result as PageCapturedImage[] | undefined;
    if (Array.isArray(payload)) {
      for (const item of payload) {
        if (!item?.url || !item?.dataUrl) continue;
        const blob = dataUrlToBlob(item.dataUrl);
        if (blob) {
          captured.set(item.url, blob);
          await putCachedImageBlob(item.url, blob, sourceUrl);
        }
      }
    }
  } catch (err) {
    void appendDebugLog({
      level: 'warn',
      scope: 'extract',
      summary: '从原网页标签页缓存图片受限',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
  return captured;
}

export async function fetchAndCacheImage(
  url: string,
  options: { sourceUrl?: string; tabId?: number } = {},
): Promise<Blob> {
  const cached = await getCachedImageBlob(url);
  if (cached) return cached;

  const canonical = normalizeCdnImageUrl(url);
  const attempts: Array<{ target: string; init: RequestInit }> = [
    { target: canonical, init: { referrerPolicy: 'no-referrer', credentials: 'omit' } },
    { target: canonical, init: { credentials: 'omit' } },
  ];
  if (canonical !== url.trim()) {
    attempts.push({ target: url.trim(), init: { referrerPolicy: 'no-referrer', credentials: 'omit' } });
  }

  let lastError = '图片下载失败';
  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.target, {
        ...attempt.init,
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) {
        const blob = await response.blob();
        if (blob.size > 0) {
          await putCachedImageBlob(url, blob, options.sourceUrl ?? '');
          return blob;
        }
        lastError = '图片内容为空';
      } else {
        lastError = `HTTP ${response.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Final fallback: capture directly from the source browser tab (real Referer, cookies & browser cache).
  if (options.tabId !== undefined) {
    const fromTab = await captureImagesFromTab(options.tabId, [url], options.sourceUrl ?? '');
    const blob = fromTab.get(url) ?? (await getCachedImageBlob(url));
    if (blob) return blob;
  }

  throw new Error(`图片拉取失败（${lastError}）`);
}

export async function cacheImagesForUrls(
  urls: string[],
  options: { tabId?: number; sourceUrl?: string; maxCount?: number } = {},
): Promise<{ cached: number; total: number }> {
  const maxCount = options.maxCount ?? 9;
  const unique = Array.from(new Set(urls.map(u => u.trim()).filter(u => /^https?:\/\//i.test(u)))).slice(0, maxCount);
  if (!unique.length) return { cached: 0, total: 0 };

  let cached = 0;
  const failedForTabFallback: string[] = [];

  await Promise.all(
    unique.map(async url => {
      try {
        await fetchAndCacheImage(url, { sourceUrl: options.sourceUrl });
        cached++;
      } catch {
        failedForTabFallback.push(url);
      }
    }),
  );

  if (failedForTabFallback.length > 0 && options.tabId !== undefined) {
    const captured = await captureImagesFromTab(options.tabId, failedForTabFallback, options.sourceUrl ?? '');
    cached += captured.size;
  }

  void appendDebugLog({
    level: cached === unique.length ? 'info' : 'warn',
    scope: 'extract',
    summary: `浏览器本地图片缓存完成：${cached}/${unique.length} 张`,
    detail: options.sourceUrl ? sanitizeUrlForLog(options.sourceUrl) : undefined,
  });

  return { cached, total: unique.length };
}
