import { z } from 'zod';
import { browser } from 'wxt/browser';
import { prompts, systemPrompt, type Task } from './prompts';
import { appendDebugLog, sanitizeUrlForLog } from './debug-log';
export const settingsSchema = z.object({
  mode: z.enum(['byok', 'saas']).default('byok'), provider: z.enum(['openai', 'claude', 'gemini', 'deepseek', 'custom']).default('openai'),
  endpoint: z.string().default('https://api.openai.com/v1'), key: z.string().default(''), model: z.string().default('gpt-4o-mini'),
  vision: z.boolean().default(false), imageEndpoint: z.string().default('https://api.openai.com/v1'), imageKey: z.string().default(''), imageModel: z.string().default('gpt-image-1'),
  workerUrl: z.string().default(''), token: z.string().default(''),
  wechatAppId: z.string().default(''), wechatAppSecret: z.string().default(''), wechatAuthor: z.string().default(''),
  wechatApiProxy: z.string().default(''), wechatDefaultThumbMediaId: z.string().default(''),
  githubToken: z.string().default(''),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults = settingsSchema.parse({});
export async function loadSettings() { const data = await browser.storage.local.get('settings'); return settingsSchema.parse(data.settings ?? {}); }
export async function storeSettings(settings: Settings) { await browser.storage.local.set({ settings: settingsSchema.parse(settings) }); }

export function serializeSettingsBackup(settings: Settings, includeSecrets = true): string {
  const normalized = settingsSchema.parse(settings);
  const exported: Settings = includeSecrets
    ? normalized
    : { ...normalized, key: '', imageKey: '', token: '', wechatAppSecret: '', githubToken: '' };
  return JSON.stringify(
    {
      app: 'ViralLens',
      type: 'settings-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      includesSecrets: includeSecrets,
      settings: exported,
    },
    null,
    2,
  );
}

export function parseSettingsBackup(rawText: string): { settings: Settings; includesSecrets: boolean } {
  if (!rawText.trim()) throw new Error('配置文件为空');
  if (rawText.length > 500_000) throw new Error('配置文件过大，请选择有效的 ViralLens 配置 JSON');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('配置文件不是合法的 JSON 格式，请检查文件是否完整');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('配置文件格式不正确');
  }
  const obj = parsed as Record<string, unknown>;
  const candidate = obj.type === 'settings-backup' && obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : obj;
  let settings: Settings;
  try {
    settings = settingsSchema.parse(candidate);
  } catch {
    throw new Error('配置文件字段不合法，请确认这是 ViralLens 导出的配置文件');
  }
  const includesSecrets = Boolean(settings.key || settings.imageKey || settings.token || settings.wechatAppSecret || settings.githubToken);
  return { settings, includesSecrets };
}

function originPatternForEndpoint(endpoint: string): string {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('接口必须使用 HTTPS（本机代理除外）');
  }
  return `${url.origin}/*`;
}

async function requestPermission(endpoint: string) {
  const origins = [originPatternForEndpoint(endpoint)];
  if (typeof browser.permissions?.contains === 'function') {
    const alreadyGranted = await browser.permissions.contains({ origins }).catch(() => false);
    if (alreadyGranted) return;
  }
  if (!(await browser.permissions.request({ origins }))) throw new Error('未授予接口访问权限');
}
export async function authorize(settings: Settings, image = false) {
  await requestPermission(settings.mode === 'saas' ? settings.workerUrl : image ? settings.imageEndpoint : settings.endpoint);
}

export async function authorizeAllConfigured(settings: Settings): Promise<string[]> {
  const endpoints: string[] = [];
  if (settings.mode === 'saas') {
    if (settings.workerUrl.trim()) endpoints.push(settings.workerUrl.trim());
  } else {
    if (settings.endpoint.trim()) endpoints.push(settings.endpoint.trim());
    if (settings.imageKey.trim() && settings.imageEndpoint.trim()) endpoints.push(settings.imageEndpoint.trim());
  }
  if (settings.wechatAppId.trim() && settings.wechatAppSecret.trim()) {
    endpoints.push(settings.wechatApiProxy.trim() || 'https://api.weixin.qq.com');
  }
  if (settings.githubToken.trim()) {
    endpoints.push('https://api.github.com', 'https://raw.githubusercontent.com');
  }
  const origins = Array.from(new Set(endpoints.map(originPatternForEndpoint)));
  if (!origins.length) throw new Error('当前没有需要授权的接口地址，请先填写配置');
  if (typeof browser.permissions?.contains === 'function') {
    const alreadyGranted = await browser.permissions.contains({ origins }).catch(() => false);
    if (alreadyGranted) return origins;
  }
  const granted = await browser.permissions.request({ origins });
  if (!granted) throw new Error('未授予部分或全部接口域名访问权限');
  return origins;
}
function chatCompletionsUrl(base: string): string {
  const clean = base.replace(/\/$/, '');
  return /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
}

export function formatHttpErrorMessage(status: number, rawBody = ''): string {
  const cleaned = rawBody.replace(/\s+/g, ' ').trim();
  const isHtml = /^<!doctype html\b|^<html\b|<head\b|<title\b/i.test(cleaned);
  let detail = '';
  if (cleaned && !isHtml) {
    try {
      const parsed = JSON.parse(cleaned) as { error?: { message?: string } | string; message?: string };
      const msg = typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.error?.message === 'string'
          ? parsed.error.message
          : typeof parsed.message === 'string'
            ? parsed.message
            : cleaned;
      detail = `（${msg.slice(0, 140)}）`;
    } catch {
      detail = `（${cleaned.slice(0, 140)}）`;
    }
  }

  if (status >= 520 && status <= 526) {
    const cfLabel = status === 523
      ? '源服务器不可达'
      : status === 522 || status === 524
        ? '连接或响应超时'
        : status === 521
          ? '源服务器已宕机'
          : '网关异常';
    return `大模型中转站/源服务器暂时${cfLabel}（Cloudflare HTTP ${status}），不是你的 API Key 或额度问题。请稍后重试，或在「设置 → AI 模型」切换备用线路/官方接口。`;
  }
  if (status === 502 || status === 503 || status === 504) {
    return `大模型服务网关暂时繁忙或超时（HTTP ${status}），不是你的密钥问题。请稍后重试，或切换备用接口地址。${detail}`;
  }
  if (status === 401 || status === 403) {
    return `API 鉴权失败（HTTP ${status}），请检查 API Key 是否填错、过期或当前账号无权调用该模型。${detail}`;
  }
  if (status === 429) {
    return `请求触发限流或额度不足（HTTP 429），请稍等片刻重试，或检查模型账号余额/并发限制。${detail}`;
  }
  if (status === 404) {
    return `接口路径或模型名称不存在（HTTP 404），请检查 API 地址（如是否缺少 /v1）与模型名称是否拼写正确。${detail}`;
  }
  return `接口返回 HTTP ${status}，请检查权限、模型、密钥或额度。${detail}`;
}

async function jsonRequest(url: string, headers: Record<string,string>, body: unknown, method: 'POST' | 'GET' = 'POST') {
  const started = Date.now();
  const safeUrl = sanitizeUrlForLog(url);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120000),
    });
  } catch (err) {
    const elapsed = Date.now() - started;
    const errName = err instanceof Error ? err.name : 'Error';
    const errMsg = err instanceof Error ? err.message : String(err);
    let origin = '';
    let hasPermission: boolean | null = null;
    try {
      origin = new URL(url).origin;
      if (typeof browser.permissions?.contains === 'function') {
        hasPermission = await browser.permissions.contains({ origins: [`${origin}/*`] }).catch(() => null);
      }
    } catch {
      origin = '';
    }
    void appendDebugLog({
      level: 'error',
      scope: 'llm',
      summary: `${method} ${safeUrl} 连接失败 (${elapsed}ms)`,
      detail: `${errName}: ${errMsg} | 域名授权=${hasPermission === null ? '未知' : hasPermission ? '已授权' : '未授权'}`,
    });
    if (hasPermission === false && origin) {
      throw new Error(`尚未授予该接口域名权限（${origin}），请到「设置 → 备份与日志」点「一键授权全部接口」后重试。`);
    }
    if (errName === 'TimeoutError' || errName === 'AbortError') {
      throw new Error(`接口请求超时（已等待 ${Math.max(1, Math.round(elapsed / 1000))} 秒 · ${safeUrl}），请检查网络或代理；可在「设置 → 备份与日志」查看详情。`);
    }
    throw new Error(`接口连接失败或超时（${errName}: ${errMsg} · ${safeUrl}），请检查网络、接口地址或跨域代理；可在「设置 → 备份与日志」复制脱敏日志排查。`);
  }
  const elapsed = Date.now() - started;
  if (!response.ok) {
    let rawBody = '';
    try {
      rawBody = (await response.text()).replace(/\s+/g, ' ').trim();
    } catch {
      rawBody = '';
    }
    void appendDebugLog({
      level: 'error',
      scope: 'llm',
      summary: `${method} ${safeUrl} → HTTP ${response.status} (${elapsed}ms)`,
      detail: rawBody ? rawBody.slice(0, 220) : '无响应体',
    });
    throw new Error(formatHttpErrorMessage(response.status, rawBody));
  }
  void appendDebugLog({
    level: 'info',
    scope: 'llm',
    summary: `${method} ${safeUrl} → HTTP ${response.status} (${elapsed}ms)`,
  });
  return response.json() as Promise<unknown>;
}

export interface TokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
}

export interface ConnectionTestResult {
  reply: string;
  latencyMs: number;
  model: string;
  isPing: boolean;
  maxTokens: number;
  usage: TokenUsage | null;
}

function readNumber(obj: Record<string, unknown> | undefined, key: string): number | null {
  const val = obj?.[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const usage = record.usage && typeof record.usage === 'object' ? (record.usage as Record<string, unknown>) : undefined;
  if (usage) {
    const prompt = readNumber(usage, 'prompt_tokens') ?? readNumber(usage, 'input_tokens');
    const completion = readNumber(usage, 'completion_tokens') ?? readNumber(usage, 'output_tokens');
    const total = readNumber(usage, 'total_tokens') ?? (prompt !== null && completion !== null ? prompt + completion : null);
    if (prompt !== null || completion !== null || total !== null) {
      return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
    }
  }
  const meta = record.usageMetadata && typeof record.usageMetadata === 'object' ? (record.usageMetadata as Record<string, unknown>) : undefined;
  if (meta) {
    const prompt = readNumber(meta, 'promptTokenCount');
    const completion = readNumber(meta, 'candidatesTokenCount');
    const total = readNumber(meta, 'totalTokenCount') ?? (prompt !== null && completion !== null ? prompt + completion : null);
    if (prompt !== null || completion !== null || total !== null) {
      return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
    }
  }
  return null;
}

export function formatConnectionSummary(result: ConnectionTestResult): string {
  if (result.maxTokens === 0) {
    return `耗时 ${result.latencyMs} ms · 本次连通性验证消耗 0 额度 / 0 tokens`;
  }
  if (result.usage) {
    const parts: string[] = [];
    if (result.usage.promptTokens !== null) parts.push(`输入 ${result.usage.promptTokens}`);
    if (result.usage.completionTokens !== null) parts.push(`输出 ${result.usage.completionTokens}`);
    if (result.usage.totalTokens !== null) parts.push(`共 ${result.usage.totalTokens} tokens`);
    return `耗时 ${result.latencyMs} ms · 本次消耗：${parts.join(' + ')}（已限最大输出 ${result.maxTokens} tokens）`;
  }
  return `耗时 ${result.latencyMs} ms · 服务商未返回 Token 统计（已限制最大输出 ${result.maxTokens} tokens）`;
}

function parseDataImageUrl(raw: string): { mimeType: string; data: string } | null {
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match?.[1] || !match[2]) return null;
  return { mimeType: match[1], data: match[2] };
}

const chatSchema = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().min(1) }) })).min(1) });
export async function generate(settings: Settings, task: Task, input: string, images: string[] = []): Promise<string> {
  if (images.length && !settings.vision) throw new Error('请先配置支持视觉输入的模型并启用视觉能力');
  const user = `${prompts[task]}\n用户提供的素材和要求：\n${input}`;
  if (settings.mode === 'saas') {
    const result = z.object({ text: z.string().min(1) }).parse(await jsonRequest(`${settings.workerUrl.replace(/\/$/, '')}/v1/generate`, { Authorization: `Bearer ${settings.token}` }, { task, input, images }));
    return result.text;
  }
  if (!settings.key || !settings.model) throw new Error('请先配置 API Key 和模型');
  const base = settings.endpoint.replace(/\/$/, '');
  if (settings.provider === 'claude') {
    const claudeContent: unknown[] = [{ type: 'text', text: user }];
    for (let i = 0; i < images.length; i++) {
      const img = images[i]!;
      const inline = parseDataImageUrl(img);
      if (inline) {
        claudeContent.push({ type: 'text', text: `【图 ${i + 1}】` });
        claudeContent.push({ type: 'image', source: { type: 'base64', media_type: inline.mimeType, data: inline.data } });
      } else if (/^https?:\/\//i.test(img)) {
        claudeContent.push({ type: 'text', text: `【图 ${i + 1}】` });
        claudeContent.push({ type: 'image', source: { type: 'url', url: img } });
      }
    }
    const result = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) }).parse(await jsonRequest(`${base}/messages`, { 'x-api-key': settings.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, { model: settings.model, max_tokens: 8192, system: systemPrompt, messages: [{ role: 'user', content: images.length ? claudeContent : user }] }));
    const text = result.content.map(c => c.text ?? '').join('\n');
    if (!text) throw new Error('模型未返回文本'); return text;
  }
  if (settings.provider === 'gemini') {
    const geminiParts: unknown[] = [{ text: user }];
    for (let i = 0; i < images.length; i++) {
      const inline = parseDataImageUrl(images[i]!);
      if (inline) {
        geminiParts.push({ text: `【图 ${i + 1}】` });
        geminiParts.push({ inline_data: { mime_type: inline.mimeType, data: inline.data } });
      }
    }
    if (images.length && geminiParts.length === 1) {
      throw new Error('Gemini 识图需要浏览器先授权拉取原图转为本地图片数据，请重试或改用 OpenAI 兼容接口。');
    }
    const result = z.object({ candidates: z.array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }) })).min(1) }).parse(await jsonRequest(`${base}/models/${encodeURIComponent(settings.model)}:generateContent`, { 'x-goog-api-key': settings.key }, { system_instruction: { parts: [{ text: systemPrompt }] }, contents: [{ parts: geminiParts }] }));
    const text = result.candidates[0]!.content.parts.map(p => p.text ?? '').join('\n');
    if (!text) throw new Error('模型未返回文本'); return text;
  }
  const openAiContent: unknown[] = [{ type: 'text', text: user }];
  for (let i = 0; i < images.length; i++) {
    openAiContent.push({ type: 'text', text: `【图 ${i + 1}】` });
    openAiContent.push({ type: 'image_url', image_url: { url: images[i]! } });
  }
  const result = chatSchema.parse(await jsonRequest(chatCompletionsUrl(base), { Authorization: `Bearer ${settings.key}` }, { model: settings.model, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: images.length ? openAiContent : user }] }));
  return result.choices[0]!.message.content;
}

export async function testModelConnection(settings: Settings, customMessage?: string): Promise<ConnectionTestResult> {
  const started = Date.now();
  const trimmed = customMessage?.trim() ?? '';
  const isPing = !trimmed;
  const maxTokens = isPing ? 16 : 128;
  const promptText = isPing ? 'Reply OK' : trimmed;

  if (settings.mode === 'saas') {
    if (!settings.workerUrl || !settings.token) throw new Error('请先填写云端服务地址和访问口令');
    const base = settings.workerUrl.replace(/\/$/, '');
    if (isPing) {
      const account = z.object({ id: z.string(), credits: z.number() }).parse(
        await jsonRequest(`${base}/v1/account`, { Authorization: `Bearer ${settings.token}` }, undefined, 'GET'),
      );
      return {
        reply: `云端服务连通正常（当前剩余额度：${account.credits}）`,
        latencyMs: Date.now() - started,
        model: '云端托管服务',
        isPing: true,
        maxTokens: 0,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    }
    const raw = await jsonRequest(`${base}/v1/generate`, { Authorization: `Bearer ${settings.token}` }, { task: 'rewrite', input: promptText, images: [] });
    const parsed = z.object({ text: z.string().min(1) }).parse(raw);
    return {
      reply: parsed.text.trim(),
      latencyMs: Date.now() - started,
      model: '云端托管服务',
      isPing: false,
      maxTokens,
      usage: parseUsage(raw),
    };
  }

  if (!settings.key || !settings.model || !settings.endpoint) throw new Error('请先配置 API 地址、API Key 和模型名称');
  const base = settings.endpoint.replace(/\/$/, '');

  if (settings.provider === 'claude') {
    const raw = await jsonRequest(
      `${base}/messages`,
      { 'x-api-key': settings.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      {
        model: settings.model,
        max_tokens: maxTokens,
        ...(isPing ? {} : { system: '请简洁回复，不超过60字。' }),
        messages: [{ role: 'user', content: promptText }],
      },
    );
    const parsed = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) }).parse(raw);
    const reply = parsed.content.map(c => c.text ?? '').join('\n').trim();
    if (!reply) throw new Error('模型未返回文本');
    return { reply, latencyMs: Date.now() - started, model: settings.model, isPing, maxTokens, usage: parseUsage(raw) };
  }

  if (settings.provider === 'gemini') {
    const raw = await jsonRequest(
      `${base}/models/${encodeURIComponent(settings.model)}:generateContent`,
      { 'x-goog-api-key': settings.key },
      {
        ...(isPing ? {} : { system_instruction: { parts: [{ text: '请简洁回复，不超过60字。' }] } }),
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      },
    );
    const parsed = z.object({ candidates: z.array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }) })).min(1) }).parse(raw);
    const reply = parsed.candidates[0]!.content.parts.map(p => p.text ?? '').join('\n').trim();
    if (!reply) throw new Error('模型未返回文本');
    return { reply, latencyMs: Date.now() - started, model: settings.model, isPing, maxTokens, usage: parseUsage(raw) };
  }

  const messages = isPing
    ? [{ role: 'user', content: promptText }]
    : [{ role: 'system', content: '请简洁回复，不超过60字。' }, { role: 'user', content: promptText }];

  let raw: unknown;
  try {
    raw = await jsonRequest(
      chatCompletionsUrl(base),
      { Authorization: `Bearer ${settings.key}` },
      { model: settings.model, messages, max_tokens: maxTokens },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('HTTP 400') && /max_completion_tokens|unsupported_parameter/i.test(msg)) {
      raw = await jsonRequest(
        chatCompletionsUrl(base),
        { Authorization: `Bearer ${settings.key}` },
        { model: settings.model, messages, max_completion_tokens: Math.max(maxTokens, 32) },
      );
    } else {
      throw err;
    }
  }
  const parsed = chatSchema.parse(raw);
  return {
    reply: parsed.choices[0]!.message.content.trim(),
    latencyMs: Date.now() - started,
    model: settings.model,
    isPing,
    maxTokens,
    usage: parseUsage(raw),
  };
}

export async function generateImage(settings: Settings, prompt: string): Promise<string> {
  if (settings.mode === 'saas') throw new Error('当前云端服务暂不支持生图，请切回「自填模型 Key」并配置图片模型');
  if (!settings.imageKey) throw new Error('请配置图片 API Key');
  const result = z.object({ data: z.array(z.object({ url: z.string().url().optional(), b64_json: z.string().optional() })).min(1) }).parse(await jsonRequest(`${settings.imageEndpoint.replace(/\/$/, '')}/images/generations`, { Authorization: `Bearer ${settings.imageKey}` }, { model: settings.imageModel, prompt: `生成原创封面或配图，不复制参考作品。${prompt}`, n: 1, size: '1024x1024' }));
  const image = result.data[0]!;
  if (image.b64_json) return `data:image/png;base64,${image.b64_json}`;
  if (image.url?.startsWith('https://')) return image.url;
  throw new Error('图片接口没有返回可用图片');
}
