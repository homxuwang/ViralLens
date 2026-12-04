import { afterEach, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: {} }));
import { defaults, formatConnectionSummary, generate, generateImage, testModelConnection } from './ai';
afterEach(() => vi.unstubAllGlobals());
it('OpenAI 兼容请求直接发送到用户地址并校验回复', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: '结果' } }] }));
  vi.stubGlobal('fetch', fetcher);
  expect(await generate({ ...defaults, key: 'local-test-key', endpoint: 'https://own-proxy.example/v1' }, 'analyze', '素材')).toBe('结果');
  expect(fetcher.mock.calls[0]?.[0]).toBe('https://own-proxy.example/v1/chat/completions');
  expect(fetcher.mock.calls[0]?.[1].headers.Authorization).toBe('Bearer local-test-key');
});
it('拒绝无文本的模型响应', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ choices: [] })));
  await expect(generate({ ...defaults, key: 'test' }, 'rewrite', '素材')).rejects.toThrow();
});
it('Claude 使用专用消息协议与浏览器访问头', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ content: [{ type: 'text', text: 'Claude回复' }] })); vi.stubGlobal('fetch', fetcher);
  expect(await generate({ ...defaults, provider: 'claude', key: 'test', endpoint: 'https://api.anthropic.com/v1' }, 'rewrite', '素材')).toBe('Claude回复');
  expect(fetcher.mock.calls[0]?.[1].headers['anthropic-dangerous-direct-browser-access']).toBe('true');
});
it('Gemini 使用 generateContent 且密钥不进 URL', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ candidates: [{ content: { parts: [{ text: '回复' }] } }] })); vi.stubGlobal('fetch', fetcher);
  expect(await generate({ ...defaults, provider: 'gemini', key: 'secret', endpoint: 'https://generativelanguage.googleapis.com/v1beta', model: 'model' }, 'analyze', '素材')).toBe('回复');
  expect(fetcher.mock.calls[0]?.[0]).not.toContain('secret');
});
it('SaaS 不上传 BYOK 密钥', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ text: '结果' })); vi.stubGlobal('fetch', fetcher);
  await generate({ ...defaults, mode: 'saas', key: 'never-upload', token: 'saas-token', workerUrl: 'https://worker.example' }, 'research', '素材');
  expect(JSON.stringify(fetcher.mock.calls)).not.toContain('never-upload');
});
it('图片调用接受 base64，不伪造生成结果', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ b64_json: 'abc' }] })));
  expect(await generateImage({ ...defaults, imageKey: 'test' }, '原创封面')).toBe('data:image/png;base64,abc');
});
it('连通性测试使用最小 Token 探测并返回真实 Token 统计', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    choices: [{ message: { content: 'OK' } }],
    usage: { prompt_tokens: 8, completion_tokens: 1, total_tokens: 9 },
  }));
  vi.stubGlobal('fetch', fetcher);
  const res = await testModelConnection({ ...defaults, key: 'k', model: 'gpt-4o-mini' });
  const reqBody = JSON.parse(fetcher.mock.calls[0]?.[1].body as string) as { max_tokens: number; messages: { content: string }[] };
  expect(reqBody.max_tokens).toBe(16);
  expect(reqBody.messages).toEqual([{ role: 'user', content: 'Reply OK' }]);
  expect(res.reply).toBe('OK');
  expect(res.usage).toEqual({ promptTokens: 8, completionTokens: 1, totalTokens: 9 });
  expect(formatConnectionSummary(res)).toContain('输入 8 + 输出 1 + 共 9 tokens');
});
it('支持测试对话并在 max_tokens 报 400 时自动降级 max_completion_tokens', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('{"error":{"message":"Use max_completion_tokens instead"}}', { status: 400 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '你好，一切正常。' } }] }));
  vi.stubGlobal('fetch', fetcher);
  const res = await testModelConnection({ ...defaults, key: 'k', model: 'o3-mini' }, '你好');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const retryBody = JSON.parse(fetcher.mock.calls[1]?.[1].body as string) as { max_completion_tokens?: number };
  expect(retryBody.max_completion_tokens).toBe(128);
  expect(res.reply).toBe('你好，一切正常。');
  expect(formatConnectionSummary(res)).toContain('服务商未返回 Token 统计');
});
it('SaaS 连通性测试走 /v1/account 消耗 0 额度，Claude/Gemini 限制输出 Token', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'u1', credits: 25 }))
    .mockResolvedValueOnce(Response.json({ content: [{ type: 'text', text: 'OK' }], usage: { input_tokens: 9, output_tokens: 2 } }))
    .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1, totalTokenCount: 6 } }));
  vi.stubGlobal('fetch', fetcher);

  const saasRes = await testModelConnection({ ...defaults, mode: 'saas', workerUrl: 'https://worker.example', token: 'tok' });
  expect(saasRes.maxTokens).toBe(0);
  expect(saasRes.reply).toContain('25');
  expect(formatConnectionSummary(saasRes)).toContain('0 额度');

  const claudeRes = await testModelConnection({ ...defaults, provider: 'claude', endpoint: 'https://api.anthropic.com/v1', key: 'k', model: 'claude' });
  expect(claudeRes.usage).toEqual({ promptTokens: 9, completionTokens: 2, totalTokens: 11 });

  const geminiRes = await testModelConnection({ ...defaults, provider: 'gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta', key: 'k', model: 'gemini' });
  expect(geminiRes.usage).toEqual({ promptTokens: 5, completionTokens: 1, totalTokens: 6 });
});

it('支持导出与导入配置文件（含密钥完整备份、去密钥安全备份与非法 JSON 拦截）', async () => {
  const { parseSettingsBackup, serializeSettingsBackup } = await import('./ai');
  const full = {
    ...defaults,
    provider: 'deepseek' as const,
    endpoint: 'https://api.deepseek.com',
    key: 'sk-secret-123',
    model: 'deepseek-chat',
    wechatAppId: 'wx123456',
    wechatAppSecret: 'wx-secret-789',
    wechatAuthor: '测试作者',
  };

  const withSecretsJson = serializeSettingsBackup(full, true);
  const restoredFull = parseSettingsBackup(withSecretsJson);
  expect(restoredFull.includesSecrets).toBe(true);
  expect(restoredFull.settings.key).toBe('sk-secret-123');
  expect(restoredFull.settings.wechatAppId).toBe('wx123456');
  expect(restoredFull.settings.wechatAppSecret).toBe('wx-secret-789');
  expect(restoredFull.settings.wechatAuthor).toBe('测试作者');

  const noSecretsJson = serializeSettingsBackup(full, false);
  const restoredSafe = parseSettingsBackup(noSecretsJson);
  expect(restoredSafe.includesSecrets).toBe(false);
  expect(restoredSafe.settings.key).toBe('');
  expect(restoredSafe.settings.wechatAppSecret).toBe('');
  expect(restoredSafe.settings.endpoint).toBe('https://api.deepseek.com');
  expect(restoredSafe.settings.wechatAppId).toBe('wx123456');

  expect(() => parseSettingsBackup('not-json')).toThrow(/JSON/);
  expect(() => parseSettingsBackup('[]')).toThrow(/格式不正确/);
});

it('OpenAI 兼容（如 gpt-6.1-sol）、Claude 与 Gemini 均支持带编号的 base64 多模态识图请求', async () => {
  const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQ';
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'gpt识图回复' } }] }))
    .mockResolvedValueOnce(Response.json({ content: [{ type: 'text', text: 'claude识图回复' }] }))
    .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: 'gemini识图回复' }] } }] }));
  vi.stubGlobal('fetch', fetcher);

  expect(await generate({ ...defaults, key: 'k', model: 'gpt-6.1-sol', vision: true }, 'visionLayout', '正文', [sampleDataUrl])).toBe('gpt识图回复');
  const openAiBody = JSON.parse(fetcher.mock.calls[0]?.[1].body as string) as { messages: { content: unknown[] }[] };
  expect(JSON.stringify(openAiBody.messages[1]?.content)).toContain('【图 1】');
  expect(JSON.stringify(openAiBody.messages[1]?.content)).toContain(sampleDataUrl);

  expect(await generate({ ...defaults, provider: 'claude', endpoint: 'https://api.anthropic.com/v1', key: 'k', model: 'claude', vision: true }, 'visionLayout', '正文', [sampleDataUrl])).toBe('claude识图回复');
  const claudeBody = JSON.parse(fetcher.mock.calls[1]?.[1].body as string) as { messages: { content: unknown[] }[] };
  expect(JSON.stringify(claudeBody.messages[0]?.content)).toContain('"media_type":"image/jpeg"');

  expect(await generate({ ...defaults, provider: 'gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta', key: 'k', model: 'gemini', vision: true }, 'visionLayout', '正文', [sampleDataUrl])).toBe('gemini识图回复');
  const geminiBody = JSON.parse(fetcher.mock.calls[2]?.[1].body as string) as { contents: { parts: unknown[] }[] };
  expect(JSON.stringify(geminiBody.contents[0]?.parts)).toContain('"mime_type":"image/jpeg"');
});

it('将 Cloudflare 523 / 网关 502 / 429 / 401 报错翻译为直白中文并剥离原始 HTML 错误页', async () => {
  const { formatHttpErrorMessage } = await import('./ai');
  const cf523 = formatHttpErrorMessage(
    523,
    '<!DOCTYPE html> <!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]-->',
  );
  expect(cf523).toContain('Cloudflare HTTP 523');
  expect(cf523).toContain('不是你的 API Key 或额度问题');
  expect(cf523).not.toContain('<!DOCTYPE html>');

  expect(formatHttpErrorMessage(502, '<html>Bad Gateway</html>')).toContain('服务网关暂时繁忙');
  expect(formatHttpErrorMessage(401, '{"error":{"message":"Invalid API key"}}')).toContain('API 鉴权失败');
  expect(formatHttpErrorMessage(429, '{"error":{"message":"quota exceeded"}}')).toContain('限流或额度不足');
});

it('配置备份与去密钥导出同步正确处理可选 githubToken', async () => {
  const { parseSettingsBackup, serializeSettingsBackup } = await import('./ai');
  const withGh = { ...defaults, githubToken: 'ghp_1234567890abcdef' };
  expect(parseSettingsBackup(serializeSettingsBackup(withGh, true)).settings.githubToken).toBe('ghp_1234567890abcdef');
  const stripped = parseSettingsBackup(serializeSettingsBackup(withGh, false));
  expect(stripped.settings.githubToken).toBe('');
  expect(stripped.includesSecrets).toBe(false);
});
