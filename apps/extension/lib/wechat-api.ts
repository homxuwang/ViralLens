import { browser } from 'wxt/browser';
import type { Settings } from './ai';
import type { ResolvedWechatTheme, WechatTheme } from './export';
import { WECHAT_THEME_MAP } from './wechat-themes';
import { prepareWechatDraft } from './wechat-publish';
import { appendDebugLog, sanitizeUrlForLog } from './debug-log';
import { fetchAndCacheImage } from './image-cache';

const DEFAULT_WECHAT_API_BASE = 'https://api.weixin.qq.com';
const TOKEN_CACHE_KEY = 'wechatTokenCache';

// Minimal valid 1x1 dark-green PNG fallback for environments without Canvas 2D support.
const FALLBACK_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83,
  222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 56, 102, 96, 0,
  0, 0, 18, 0, 5, 198, 206, 62, 166, 0, 0, 0, 0, 73, 69, 78,
  68, 174, 66, 96, 130,
]);

export interface WechatApiTestResult {
  latencyMs: number;
  draftCount: number;
}

export interface WechatDraftPushOptions {
  theme?: WechatTheme;
  extraImages?: string[];
  coverFile?: Blob | null;
  coverUrl?: string;
  sourceUrl?: string;
  tabId?: number;
  stripAuxNotes?: boolean;
  footnoteLinks?: boolean;
  macCodeBlock?: boolean;
}

export interface WechatDraftPushResult {
  mediaId: string;
  title: string;
  uploadedImages: number;
  coverSource: 'local-file' | 'ai-or-url' | 'article-image' | 'default-media-id' | 'auto-card';
  resolvedThemeLabel?: string;
  warnings: string[];
}

interface TokenCacheRecord {
  cacheKey: string;
  token: string;
  expiresAt: number;
}

export function hasWechatApiConfig(settings: Pick<Settings, 'wechatAppId' | 'wechatAppSecret'>): boolean {
  return Boolean(settings.wechatAppId.trim() && settings.wechatAppSecret.trim());
}

export function resolveWechatApiBase(proxy?: string): string {
  const raw = (proxy ?? '').trim();
  if (!raw) return DEFAULT_WECHAT_API_BASE;
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('公众号接口反代地址必须使用 HTTPS（本机代理除外）');
  }
  return raw.replace(/\/$/, '');
}

function collectImageCdnOrigins(urls: string[]): string[] {
  const origins = new Set<string>();
  for (const raw of urls) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      const host = parsed.hostname.toLowerCase();
      if (host.includes('xiaohongshu.com') || host.includes('xhscdn.com')) {
        origins.add('https://*.xhscdn.com/*');
        origins.add('https://*.xiaohongshu.com/*');
      } else if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com') || host.includes('twimg.com')) {
        origins.add('https://pbs.twimg.com/*');
      } else if (host.includes('weixin.qq.com') || host.includes('qpic.cn') || host.includes('qlogo.cn')) {
        origins.add('https://mmbiz.qpic.cn/*');
        origins.add('https://mmbiz.qlogo.cn/*');
      } else if (host === 'github.com' || host.endsWith('.githubusercontent.com')) {
        origins.add('https://raw.githubusercontent.com/*');
        origins.add('https://user-images.githubusercontent.com/*');
        origins.add('https://private-user-images.githubusercontent.com/*');
        origins.add('https://camo.githubusercontent.com/*');
        origins.add('https://github.com/*');
      } else if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(`https://${parsed.host}/*`);
      }
    } catch {
      // Ignore malformed URLs.
    }
  }
  return [...origins];
}

export async function authorizeWechatApi(
  settings: Pick<Settings, 'wechatApiProxy'>,
  extraUrls: string[] = [],
): Promise<void> {
  const base = resolveWechatApiBase(settings.wechatApiProxy);
  const origin = new URL(base).origin;
  const requiredOrigins = [`${origin}/*`];
  const optionalImageOrigins = collectImageCdnOrigins(extraUrls).filter(o => !requiredOrigins.includes(o));
  const allOrigins = [...requiredOrigins, ...optionalImageOrigins];

  if (typeof browser.permissions?.contains === 'function') {
    const allGranted = await browser.permissions.contains({ origins: allOrigins }).catch(() => false);
    if (allGranted) return;
  }

  // Request API + image CDN permissions together in the active click gesture.
  const grantedAll = await browser.permissions.request({ origins: allOrigins }).catch(() => false);
  if (grantedAll) return;

  // If user declined extra image CDNs, still verify/request the mandatory WeChat API origin alone.
  if (optionalImageOrigins.length > 0) {
    if (typeof browser.permissions?.contains === 'function') {
      const apiGranted = await browser.permissions.contains({ origins: requiredOrigins }).catch(() => false);
      if (apiGranted) return;
    }
    const grantedApi = await browser.permissions.request({ origins: requiredOrigins }).catch(() => false);
    if (grantedApi) return;
  }

  throw new Error(`未授予公众号接口域名访问权限（${origin}）`);
}

export async function authorizeImageCdns(urls: string[]): Promise<boolean> {
  const origins = collectImageCdnOrigins(urls);
  if (!origins.length) return true;
  if (typeof browser.permissions?.contains === 'function') {
    const already = await browser.permissions.contains({ origins }).catch(() => false);
    if (already) return true;
  }
  return browser.permissions?.request ? browser.permissions.request({ origins }).catch(() => false) : false;
}

export function formatWechatApiError(errcode: number, errmsg = ''): string {
  if (errcode === 40164 || errcode === 61004) {
    const ipMatch = errmsg.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
    const ipHint = ipMatch ? `（检测到当前出口 IP：${ipMatch[1]}）` : '';
    return `IP 不在微信公众号白名单${ipHint}。请到「公众号后台 → 设置与开发 → 基本配置 → IP 白名单」添加该 IP，或在设置中填写自有反代地址。`;
  }
  if (errcode === 40013) return '公众号 AppID 无效，请核对是否填写正确（通常以 wx 开头）。';
  if (errcode === 40125) return '公众号 AppSecret 无效，请在公众号后台核对或重新生成。';
  if (errcode === 48001) return '当前公众号未开通草稿箱 API 权限（个人主体或未认证账号可能受限），请继续使用免配置的「填充到公众号编辑页」功能。';
  if (errcode === 40007) return '封面永久素材 media_id 无效，请清空「默认封面 media_id」后重试（将自动上传封面）。';
  if (errcode === 40113) return '图片文件格式不受微信支持（微信仅接受 JPG / PNG / GIF，不支持 WebP / AVIF / SVG）；已自动启用格式转换，若仍报错请改选 JPG/PNG 本地封面或留空自动生成。';
  if (errcode === 45009) return '公众号接口调用达到今日频率上限，请稍后再试。';
  if (errcode === 40001 || errcode === 42001) return '公众号 access_token 已失效，请重试以重新获取凭证。';
  return `微信接口返回错误 ${errcode}${errmsg ? `：${errmsg}` : ''}`;
}

async function parseWechatJson(response: Response, label = 'wechat-api'): Promise<Record<string, unknown>> {
  const safeUrl = sanitizeUrlForLog(response.url || label);
  if (!response.ok) {
    void appendDebugLog({
      level: 'error',
      scope: 'wechat-api',
      summary: `${label} → HTTP ${response.status}`,
      detail: safeUrl,
    });
    throw new Error(`微信接口 HTTP ${response.status}，请检查网络、反代地址或域名权限。`);
  }
  const data = (await response.json()) as Record<string, unknown>;
  const errcode = typeof data.errcode === 'number' ? data.errcode : 0;
  if (errcode !== 0) {
    const errmsg = typeof data.errmsg === 'string' ? data.errmsg : '';
    void appendDebugLog({
      level: 'error',
      scope: 'wechat-api',
      summary: `${label} → errcode ${errcode}`,
      detail: `${errmsg || '无 errmsg'} | ${safeUrl}`,
    });
    throw new Error(formatWechatApiError(errcode, errmsg));
  }
  void appendDebugLog({
    level: 'info',
    scope: 'wechat-api',
    summary: `${label} → 成功`,
    detail: safeUrl,
  });
  return data;
}

export async function clearWechatTokenCache(): Promise<void> {
  await browser.storage.local.remove(TOKEN_CACHE_KEY);
}

export async function getWechatStableToken(
  settings: Pick<Settings, 'wechatAppId' | 'wechatAppSecret' | 'wechatApiProxy'>,
  forceRefresh = false,
): Promise<{ token: string; base: string }> {
  const appid = settings.wechatAppId.trim();
  const secret = settings.wechatAppSecret.trim();
  if (!appid || !secret) {
    throw new Error('请先在「AI 设置」中填写公众号 AppID 和 AppSecret');
  }
  const base = resolveWechatApiBase(settings.wechatApiProxy);
  const cacheKey = `${base}|${appid}`;

  if (!forceRefresh) {
    try {
      const stored = await browser.storage.local.get(TOKEN_CACHE_KEY);
      const cached = stored[TOKEN_CACHE_KEY] as TokenCacheRecord | undefined;
      if (cached && cached.cacheKey === cacheKey && cached.token && cached.expiresAt > Date.now()) {
        return { token: cached.token, base };
      }
    } catch {
      // Ignore cache read failures.
    }
  }

  let response: Response;
  try {
    response = await fetch(`${base}/cgi-bin/stable_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid,
        secret,
        force_refresh: forceRefresh,
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    const errText = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    void appendDebugLog({
      level: 'error',
      scope: 'wechat-api',
      summary: `POST ${base}/cgi-bin/stable_token 连接失败`,
      detail: errText,
    });
    throw new Error(`无法连接微信公众号接口（${errText}），请检查网络、反代地址或点击「一键授权全部已配置接口」。`);
  }

  const data = await parseWechatJson(response, 'POST /cgi-bin/stable_token');
  const token = typeof data.access_token === 'string' ? data.access_token : '';
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 7200;
  if (!token) throw new Error('微信接口未返回 access_token');

  const record: TokenCacheRecord = {
    cacheKey,
    token,
    expiresAt: Date.now() + Math.max(60, expiresIn - 300) * 1000,
  };
  await browser.storage.local.set({ [TOKEN_CACHE_KEY]: record }).catch(() => undefined);
  return { token, base };
}

export async function testWechatApiConnection(
  settings: Pick<Settings, 'wechatAppId' | 'wechatAppSecret' | 'wechatApiProxy'>,
): Promise<WechatApiTestResult> {
  const started = Date.now();
  const { token, base } = await getWechatStableToken(settings, false);
  const response = await fetch(`${base}/cgi-bin/draft/count?access_token=${encodeURIComponent(token)}`, {
    method: 'GET',
    signal: AbortSignal.timeout(20000),
  });
  const data = await parseWechatJson(response, 'GET /cgi-bin/draft/count');
  const draftCount = typeof data.total_count === 'number' ? data.total_count : 0;
  return { latencyMs: Math.max(1, Date.now() - started), draftCount };
}

function detectWechatNativeImageFormat(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  return null;
}

async function transcodeImageToJpeg(blob: Blob, maxBytes = 950_000): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: (() => void) | undefined;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else if (typeof Image !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      cleanup = () => URL.revokeObjectURL(objectUrl);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('image decode failed'));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }

    try {
      if (!drawSource || !width || !height) return null;
      // Progressive compression steps so media/uploadimg never exceeds WeChat's strict 1 MB limit.
      const presets: Array<[number, number]> = [
        [1600, 0.88],
        [1280, 0.78],
        [1024, 0.68],
        [800, 0.56],
      ];
      let best: Blob | null = null;
      for (const [maxDim, quality] of presets) {
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
        const out = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (out && out.size > 0) {
          best = out;
          if (out.size <= maxBytes) return out;
        }
      }
      return best;
    } finally {
      cleanup?.();
    }
  } catch {
    return null;
  }
}

// WeChat media/uploadimg strictly requires JPG/PNG under 1 MB (rejects WebP/AVIF/SVG/GIF or >1 MB).
// Validate real file magic bytes and automatically transcode/compress to JPEG when needed.
export async function normalizeImageForWechat(
  blob: Blob,
  fallbackBase = 'image',
  options: { maxBytes?: number; allowGif?: boolean } = {},
): Promise<{ blob: Blob; filename: string }> {
  if (!blob.size) throw new Error('图片内容为空');
  const maxBytes = options.maxBytes ?? 950_000;
  const allowGif = options.allowGif ?? true;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const nativeFmt = detectWechatNativeImageFormat(bytes);
  const formatAllowed = nativeFmt && (allowGif || nativeFmt.ext !== 'gif');
  if (formatAllowed && bytes.length <= maxBytes) {
    return {
      blob: new Blob([bytes], { type: nativeFmt.mime }),
      filename: `${fallbackBase}.${nativeFmt.ext}`,
    };
  }
  const transcoded = await transcodeImageToJpeg(blob, maxBytes);
  if (transcoded) {
    const outBytes = new Uint8Array(await transcoded.arrayBuffer());
    const outFmt = detectWechatNativeImageFormat(outBytes);
    if (outFmt) {
      return {
        blob: new Blob([outBytes], { type: outFmt.mime }),
        filename: `${fallbackBase}.${outFmt.ext}`,
      };
    }
  }
  // If native JPG/PNG exceeded maxBytes in a canvas-less test env, still allow up to 4.5 MB as fallback.
  if (formatAllowed && bytes.length <= 4_500_000) {
    return {
      blob: new Blob([bytes], { type: nativeFmt.mime }),
      filename: `${fallbackBase}.${nativeFmt.ext}`,
    };
  }
  throw new Error(`图片格式不受微信支持（原 MIME: ${blob.type || '未知'}），已跳过转存`);
}

async function fetchImageBlob(
  url: string,
  fallbackBase = 'image',
  options: { maxBytes?: number; allowGif?: boolean; sourceUrl?: string; tabId?: number } = {},
): Promise<{ blob: Blob; filename: string }> {
  const blob = await fetchAndCacheImage(url, {
    sourceUrl: options.sourceUrl,
    tabId: options.tabId,
  });
  return normalizeImageForWechat(blob, fallbackBase, options);
}

export async function uploadWechatBodyImage(base: string, token: string, blob: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append('media', blob, filename);
  const response = await fetch(`${base}/cgi-bin/media/uploadimg?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const data = await parseWechatJson(response, 'POST /cgi-bin/media/uploadimg');
  const url = typeof data.url === 'string' ? data.url : '';
  if (!url) throw new Error('微信图片上传接口未返回图片地址');
  return url;
}

export async function uploadWechatCoverMaterial(base: string, token: string, blob: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append('media', blob, filename);
  const response = await fetch(`${base}/cgi-bin/material/add_material?access_token=${encodeURIComponent(token)}&type=image`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const data = await parseWechatJson(response, 'POST /cgi-bin/material/add_material');
  const mediaId = typeof data.media_id === 'string' ? data.media_id : '';
  if (!mediaId) throw new Error('微信封面素材上传未返回 media_id');
  return mediaId;
}

export async function generateDefaultCoverBlob(title: string, theme: WechatTheme = 'wechat-green'): Promise<Blob> {
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 383;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const gradient = ctx.createLinearGradient(0, 0, 900, 383);
        const [startColor, endColor] = WECHAT_THEME_MAP[theme]?.coverGradient ?? ['#184237', '#2b6e5b'];
        gradient.addColorStop(0, startColor);
        gradient.addColorStop(1, endColor);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 900, 383);

        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(64, 62, 68, 6);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 40px "PingFang SC", "Microsoft YaHei", sans-serif';
        const cleanTitle = (title || '公众号精选图文').trim().slice(0, 48);
        const lines: string[] = [];
        let current = '';
        for (const ch of cleanTitle) {
          if (current.length >= 16) {
            lines.push(current);
            current = ch;
            if (lines.length === 2) break;
          } else {
            current += ch;
          }
        }
        if (current && lines.length < 3) lines.push(current);
        lines.forEach((line, index) => {
          ctx.fillText(line, 64, 148 + index * 58);
        });

        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText('ViralLens · 智能排版草稿封面', 64, 336);

        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (blob && blob.size > 0) return blob;
      }
    } catch {
      // Fall back to static PNG bytes below.
    }
  }
  return new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' });
}

export async function pushDraftToWechatApi(
  settings: Pick<Settings, 'wechatAppId' | 'wechatAppSecret' | 'wechatAuthor' | 'wechatApiProxy' | 'wechatDefaultThumbMediaId'>,
  markdown: string,
  options: WechatDraftPushOptions = {},
): Promise<WechatDraftPushResult> {
  const theme = options.theme ?? 'auto';
  const payload = await prepareWechatDraft(markdown, theme, {
    author: settings.wechatAuthor,
    images: options.extraImages,
    stripAuxNotes: options.stripAuxNotes,
    footnoteLinks: options.footnoteLinks,
    macCodeBlock: options.macCodeBlock,
  });
  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过 64 字上限，已自动截取前 64 字。');

  const { token, base } = await getWechatStableToken(settings, false);

  // Upload non-WeChat inline images to WeChat image hosting (using browser cache first + auto JPEG compression <= 950 KB).
  let finalHtml = payload.bodyHtml;
  let uploadedImages = 0;
  let firstArticleImageBlob: { blob: Blob; filename: string } | null = null;
  const fetchedCache = new Map<string, { blob: Blob; filename: string }>();
  const failedImageReasons: string[] = [];

  for (const imgUrl of payload.images) {
    if (/^https?:\/\/mmbiz\.qpic\.cn\//i.test(imgUrl)) continue;
    try {
      const fetched = await fetchImageBlob(imgUrl, `img_${uploadedImages + 1}`, {
        maxBytes: 950_000,
        allowGif: false,
        sourceUrl: options.sourceUrl,
        tabId: options.tabId,
      });
      fetchedCache.set(imgUrl, fetched);
      const wxUrl = await uploadWechatBodyImage(base, token, fetched.blob, fetched.filename);
      if (!firstArticleImageBlob) firstArticleImageBlob = fetched;
      const escapedUrl = imgUrl.replace(/&/g, '&amp;');
      finalHtml = finalHtml.split(escapedUrl).join(wxUrl).split(imgUrl).join(wxUrl);
      uploadedImages++;
    } catch (err) {
      const reason = err instanceof Error ? err.message : '拉取或转存失败';
      failedImageReasons.push(reason);
      void appendDebugLog({
        level: 'warn',
        scope: 'wechat-api',
        summary: `跳过 1 张外链插图转存`,
        detail: `${sanitizeUrlForLog(imgUrl)} | ${reason}`,
      });
    }
  }
  if (failedImageReasons.length > 0) {
    const uniqueReasons = Array.from(new Set(failedImageReasons)).slice(0, 2).join('；');
    warnings.push(`有 ${failedImageReasons.length} 张外链插图未能自动转存（${uniqueReasons}），详情已记入排障日志，可在草稿箱内手动替换。`);
  }

  // Resolve mandatory thumb_media_id in priority order:
  // 1) local cover file -> 2) explicit coverUrl (AI cover or Xiaohongshu/source first image) -> 3) first body image -> 4) default media_id -> 5) auto title card.
  let thumbMediaId = '';
  let coverSource: WechatDraftPushResult['coverSource'] = 'auto-card';

  if (options.coverFile) {
    const normalized = await normalizeImageForWechat(options.coverFile, 'cover', { maxBytes: 1_900_000, allowGif: true });
    thumbMediaId = await uploadWechatCoverMaterial(base, token, normalized.blob, normalized.filename);
    coverSource = 'local-file';
  } else if (options.coverUrl?.trim()) {
    const targetCoverUrl = options.coverUrl.trim();
    try {
      const fetched = fetchedCache.get(targetCoverUrl) ?? await fetchImageBlob(targetCoverUrl, 'cover', {
        maxBytes: 1_900_000,
        allowGif: true,
        sourceUrl: options.sourceUrl,
        tabId: options.tabId,
      });
      thumbMediaId = await uploadWechatCoverMaterial(base, token, fetched.blob, fetched.filename);
      coverSource = fetchedCache.has(targetCoverUrl) ? 'article-image' : 'ai-or-url';
    } catch (err) {
      const reason = err instanceof Error ? err.message : '拉取失败';
      void appendDebugLog({
        level: 'warn',
        scope: 'wechat-api',
        summary: '封面图拉取或上传受限，准备回退其他封面来源',
        detail: `${sanitizeUrlForLog(targetCoverUrl)} | ${reason}`,
      });
      warnings.push('封面图拉取或上传受限，已自动回退其他封面来源。');
    }
  }

  if (!thumbMediaId && firstArticleImageBlob) {
    try {
      thumbMediaId = await uploadWechatCoverMaterial(base, token, firstArticleImageBlob.blob, firstArticleImageBlob.filename);
      coverSource = 'article-image';
    } catch (err) {
      const reason = err instanceof Error ? err.message : '上传受限';
      void appendDebugLog({
        level: 'warn',
        scope: 'wechat-api',
        summary: '正文首图上传为封面受限，回退默认封面卡',
        detail: reason,
      });
      warnings.push('正文首图上传为封面受限，已自动回退默认封面卡。');
    }
  }

  if (!thumbMediaId && settings.wechatDefaultThumbMediaId.trim()) {
    thumbMediaId = settings.wechatDefaultThumbMediaId.trim();
    coverSource = 'default-media-id';
  }

  if (!thumbMediaId) {
    const coverTheme: ResolvedWechatTheme = payload.resolvedTheme ?? (theme === 'auto' ? 'wechat-green' : theme);
    const autoCover = await generateDefaultCoverBlob(payload.title, coverTheme);
    thumbMediaId = await uploadWechatCoverMaterial(base, token, autoCover, 'cover.png');
    coverSource = 'auto-card';
  }

  const safeSourceUrl = (() => {
    const raw = (options.sourceUrl ?? '').trim();
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch {
      return '';
    }
  })();

  const draftResponse = await fetch(`${base}/cgi-bin/draft/add?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      articles: [
        {
          article_type: 'news',
          title: payload.title,
          author: payload.author,
          digest: payload.digest,
          content: finalHtml,
          content_source_url: safeSourceUrl,
          thumb_media_id: thumbMediaId,
          need_open_comment: 0,
          only_fans_can_comment: 0,
        },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });
  const draftData = await parseWechatJson(draftResponse, 'POST /cgi-bin/draft/add');
  const mediaId = typeof draftData.media_id === 'string' ? draftData.media_id : '';
  if (!mediaId) throw new Error('微信草稿箱接口未返回草稿 media_id');

  return {
    mediaId,
    title: payload.title,
    uploadedImages,
    coverSource,
    resolvedThemeLabel: payload.resolvedThemeLabel,
    warnings,
  };
}
