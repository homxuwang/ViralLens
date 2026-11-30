import { browser } from 'wxt/browser';
import type { Settings } from './ai';
import type { WechatTheme } from './export';
import { parseWechatDraft } from './wechat-publish';
import { appendDebugLog, sanitizeUrlForLog } from './debug-log';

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
  stripAuxNotes?: boolean;
}

export interface WechatDraftPushResult {
  mediaId: string;
  title: string;
  uploadedImages: number;
  coverSource: 'local-file' | 'ai-or-url' | 'article-image' | 'default-media-id' | 'auto-card';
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

export async function authorizeWechatApi(settings: Pick<Settings, 'wechatApiProxy'>): Promise<void> {
  const base = resolveWechatApiBase(settings.wechatApiProxy);
  const origin = new URL(base).origin;
  const origins = [`${origin}/*`];
  if (typeof browser.permissions?.contains === 'function') {
    const alreadyGranted = await browser.permissions.contains({ origins }).catch(() => false);
    if (alreadyGranted) return;
  }
  const granted = await browser.permissions.request({ origins });
  if (!granted) {
    throw new Error(`未授予公众号接口域名访问权限（${origin}）`);
  }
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
  const data = await parseWechatJson(response);
  const draftCount = typeof data.total_count === 'number' ? data.total_count : 0;
  return { latencyMs: Math.max(1, Date.now() - started), draftCount };
}

function inferImageFilename(urlOrType: string, fallbackBase: string): string {
  if (/png/i.test(urlOrType)) return `${fallbackBase}.png`;
  if (/webp/i.test(urlOrType)) return `${fallbackBase}.webp`;
  if (/gif/i.test(urlOrType)) return `${fallbackBase}.gif`;
  return `${fallbackBase}.jpg`;
}

async function fetchImageBlob(url: string): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`);
  const blob = await response.blob();
  if (!blob.size) throw new Error('图片内容为空');
  const filename = inferImageFilename(`${blob.type} ${url}`, 'image');
  return { blob, filename };
}

export async function uploadWechatBodyImage(base: string, token: string, blob: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append('media', blob, filename);
  const response = await fetch(`${base}/cgi-bin/media/uploadimg?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const data = await parseWechatJson(response);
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
  const data = await parseWechatJson(response);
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
        if (theme === 'minimal') {
          gradient.addColorStop(0, '#18181b');
          gradient.addColorStop(1, '#3f3f46');
        } else {
          gradient.addColorStop(0, '#184237');
          gradient.addColorStop(1, '#2b6e5b');
        }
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
  const theme = options.theme ?? 'wechat-green';
  const payload = parseWechatDraft(markdown, theme, {
    author: settings.wechatAuthor,
    images: options.extraImages,
    stripAuxNotes: options.stripAuxNotes,
  });
  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过 64 字上限，已自动截取前 64 字。');

  const { token, base } = await getWechatStableToken(settings, false);

  // Upload non-WeChat inline images to WeChat image hosting so draft renders cleanly.
  let finalHtml = payload.bodyHtml;
  let uploadedImages = 0;
  let firstArticleImageBlob: { blob: Blob; filename: string } | null = null;

  for (const imgUrl of payload.images) {
    if (/^https?:\/\/mmbiz\.qpic\.cn\//i.test(imgUrl)) continue;
    try {
      const fetched = await fetchImageBlob(imgUrl);
      if (!firstArticleImageBlob) firstArticleImageBlob = fetched;
      const wxUrl = await uploadWechatBodyImage(base, token, fetched.blob, fetched.filename);
      finalHtml = finalHtml.split(imgUrl).join(wxUrl);
      uploadedImages++;
    } catch {
      warnings.push(`有 1 张外链插图因源站防盗链/跨域未能自动转存，请在草稿箱内手动替换。`);
    }
  }

  // Resolve mandatory thumb_media_id in lazy priority order.
  let thumbMediaId = '';
  let coverSource: WechatDraftPushResult['coverSource'] = 'auto-card';

  if (options.coverFile) {
    const filename = inferImageFilename(options.coverFile.type, 'cover');
    thumbMediaId = await uploadWechatCoverMaterial(base, token, options.coverFile, filename);
    coverSource = 'local-file';
  } else if (options.coverUrl?.trim()) {
    try {
      const fetched = await fetchImageBlob(options.coverUrl.trim());
      thumbMediaId = await uploadWechatCoverMaterial(base, token, fetched.blob, fetched.filename);
      coverSource = 'ai-or-url';
    } catch {
      warnings.push('已生成的封面图拉取受限，已自动回退其他封面来源。');
    }
  }

  if (!thumbMediaId && firstArticleImageBlob) {
    thumbMediaId = await uploadWechatCoverMaterial(base, token, firstArticleImageBlob.blob, firstArticleImageBlob.filename);
    coverSource = 'article-image';
  }

  if (!thumbMediaId && settings.wechatDefaultThumbMediaId.trim()) {
    thumbMediaId = settings.wechatDefaultThumbMediaId.trim();
    coverSource = 'default-media-id';
  }

  if (!thumbMediaId) {
    const autoCover = await generateDefaultCoverBlob(payload.title, theme);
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
  const draftData = await parseWechatJson(draftResponse);
  const mediaId = typeof draftData.media_id === 'string' ? draftData.media_id : '';
  if (!mediaId) throw new Error('微信草稿箱接口未返回草稿 media_id');

  return {
    mediaId,
    title: payload.title,
    uploadedImages,
    coverSource,
    warnings,
  };
}
