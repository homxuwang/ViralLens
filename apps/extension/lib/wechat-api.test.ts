// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { storageGet, storageSet, storageRemove, containsPermission, requestPermission } = vi.hoisted(() => ({
  storageGet: vi.fn(),
  storageSet: vi.fn(),
  storageRemove: vi.fn(),
  containsPermission: vi.fn(),
  requestPermission: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: storageGet,
        set: storageSet,
        remove: storageRemove,
      },
    },
    permissions: {
      contains: containsPermission,
      request: requestPermission,
    },
  },
}));

import {
  authorizeWechatApi,
  formatWechatApiError,
  getWechatStableToken,
  pushDraftToWechatApi,
  testWechatApiConnection,
} from './wechat-api';
import { clearImageCache, putCachedImageBlob } from './image-cache';

const baseSettings = {
  wechatAppId: 'wx1234567890abcdef',
  wechatAppSecret: 'secret-value-123',
  wechatAuthor: '测试作者',
  wechatApiProxy: '',
  wechatDefaultThumbMediaId: '',
};

beforeEach(async () => {
  vi.resetAllMocks();
  await clearImageCache();
  storageGet.mockResolvedValue({});
  storageSet.mockResolvedValue(undefined);
  storageRemove.mockResolvedValue(undefined);
  containsPermission.mockResolvedValue(false);
  requestPermission.mockResolvedValue(true);
});

describe('微信公众号开发者接口（stable_token / 连通测试 / 草稿箱推送）', () => {
  it('已授予公众号域名权限时跳过 permissions.request，避免异步调用后触发 user gesture 报错', async () => {
    containsPermission.mockResolvedValueOnce(true);
    await authorizeWechatApi({ wechatApiProxy: '' });
    expect(containsPermission).toHaveBeenCalledWith({ origins: ['https://api.weixin.qq.com/*'] });
    expect(requestPermission).not.toHaveBeenCalled();

    containsPermission.mockResolvedValueOnce(false);
    await authorizeWechatApi({ wechatApiProxy: '' });
    expect(requestPermission).toHaveBeenCalledWith({ origins: ['https://api.weixin.qq.com/*'] });
  });

  it('把常见微信错误码翻译为可执行的中文提示（含 40164 IP 白名单提取）', () => {
    const ipErr = formatWechatApiError(40164, 'invalid ip 203.0.113.45 ipv6 ::ffff:203.0.113.45, not in whitelist');
    expect(ipErr).toContain('203.0.113.45');
    expect(ipErr).toContain('IP 白名单');

    const unauthErr = formatWechatApiError(48001, 'api unauthorized');
    expect(unauthErr).toContain('填充到公众号编辑页');
  });

  it('通过 stable_token 获取并缓存凭证，连通性测试走只读 draft/count', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-abc', expires_in: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ total_count: 12 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await testWechatApiConnection(baseSettings);
    expect(res.draftCount).toBe(12);
    expect(res.latencyMs).toBeGreaterThanOrEqual(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.weixin.qq.com/cgi-bin/stable_token');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://api.weixin.qq.com/cgi-bin/draft/count?access_token=tok-abc');
    expect(storageSet).toHaveBeenCalledWith(expect.objectContaining({
      wechatTokenCache: expect.objectContaining({ token: 'tok-abc' }),
    }));

    // Cached token should be reused without calling stable_token again.
    storageGet.mockResolvedValueOnce({
      wechatTokenCache: {
        cacheKey: 'https://api.weixin.qq.com|wx1234567890abcdef',
        token: 'tok-cached',
        expiresAt: Date.now() + 600_000,
      },
    });
    const cached = await getWechatStableToken(baseSettings);
    expect(cached.token).toBe('tok-cached');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('一键推送草稿箱：自动转存正文插图、上传封面永久素材并调用 draft/add（绝不调用发布接口）', async () => {
    const fetchMock = vi.fn()
      // 1. stable_token
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 7200 }), { status: 200 }))
      // 2. download article inline image
      .mockResolvedValueOnce(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }))
      // 3. uploadimg -> mmbiz.qpic.cn
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://mmbiz.qpic.cn/mmbiz_png/demo/0' }), { status: 200 }))
      // 4. add_material (cover from first article image)
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'thumb-media-999' }), { status: 200 }))
      // 5. draft/add
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-media-777' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const md = [
      '# 开源项目实战推荐',
      '',
      '摘要：三分钟看懂如何省时排版。',
      '',
      '## 核心亮点',
      '',
      '正文内容支持 **加粗** 与自动配图。',
      '',
      '**配图建议：**',
      '放一张架构图即可。',
    ].join('\n');

    const result = await pushDraftToWechatApi(baseSettings, md, {
      theme: 'wechat-green',
      extraImages: ['https://cdn.example.com/demo.png'],
      sourceUrl: 'https://github.com/homxuwang/ViralLens',
      stripAuxNotes: true,
    });

    expect(result.mediaId).toBe('draft-media-777');
    expect(result.uploadedImages).toBe(1);
    expect(result.coverSource).toBe('article-image');

    const calledUrls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(calledUrls.some(u => u.includes('freepublish'))).toBe(false);
    expect(calledUrls.some(u => u.includes('/cgi-bin/media/uploadimg'))).toBe(true);
    expect(calledUrls.some(u => u.includes('/cgi-bin/material/add_material') && u.includes('type=image'))).toBe(true);

    const draftBody = JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body)) as {
      articles: { title: string; author: string; digest: string; content: string; thumb_media_id: string; content_source_url: string }[];
    };
    const article = draftBody.articles[0]!;
    expect(article.title).toBe('开源项目实战推荐');
    expect(article.author).toBe('测试作者');
    expect(article.digest).toBe('三分钟看懂如何省时排版。');
    expect(article.thumb_media_id).toBe('thumb-media-999');
    expect(article.content_source_url).toBe('https://github.com/homxuwang/ViralLens');
    expect(article.content).toContain('https://mmbiz.qpic.cn/mmbiz_png/demo/0');
    expect(article.content).not.toContain('配图建议');
  });

  it('无任何配图且未配默认封面时自动生成标题封面卡并上传，确保 draft/add 懒人成功', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-2', expires_in: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'auto-thumb-1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-2' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await pushDraftToWechatApi(baseSettings, '# 纯文字文章\n\n第一段正文。');
    expect(result.mediaId).toBe('draft-2');
    expect(result.coverSource).toBe('auto-card');
    expect(result.uploadedImages).toBe(0);
  });

  it('拦截不受微信支持的 WebP/非图片响应并安全回退自动封面卡，避免触发 40113', async () => {
    expect(formatWechatApiError(40113, 'unsupported file type')).toContain('JPG / PNG / GIF');

    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-3', expires_in: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(webpBytes, { status: 200, headers: { 'Content-Type': 'image/webp' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'auto-thumb-webp-fallback' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-3' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await pushDraftToWechatApi(baseSettings, '# 测试 WebP 兜底\n\n第一段正文。', {
      extraImages: ['https://cdn.example.com/photo.webp'],
    });
    expect(result.mediaId).toBe('draft-3');
    expect(result.coverSource).toBe('auto-card');
    expect(result.warnings.length).toBeGreaterThan(0);
    // Must NEVER send raw unsupported WebP bytes to WeChat media/uploadimg!
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/cgi-bin/media/uploadimg'))).toBe(false);
  });

  it('转存含 & 查询参数的外链图片（如 X 配图）时同步替换 HTML 转义后的 &amp; 地址', async () => {
    const xImg = 'https://pbs.twimg.com/media/demo?format=png&name=large';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-4', expires_in: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://mmbiz.qpic.cn/mmbiz_png/x_img/0' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'thumb-x-1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-x-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await pushDraftToWechatApi(baseSettings, '# AI 开源工具评测\n\n```ts\nconst a = 1;\n```\n\n正文段落。', {
      theme: 'auto',
      extraImages: [xImg],
    });
    expect(res.mediaId).toBe('draft-x-1');
    expect(res.uploadedImages).toBe(1);
    expect(res.resolvedThemeLabel).toContain('物理猫');
    const draftBody = JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body)) as {
      articles: { content: string }[];
    };
    expect(draftBody.articles[0]!.content).toContain('https://mmbiz.qpic.cn/mmbiz_png/x_img/0');
    expect(draftBody.articles[0]!.content).not.toContain('pbs.twimg.com');
  });

  it('小红书来源推送时同步申请图床域名权限，且首图仅下载一次即可同时用作正文首图与公众号封面', async () => {
    await authorizeWechatApi({ wechatApiProxy: '' }, ['https://www.xiaohongshu.com/explore/note123']);
    expect(requestPermission).toHaveBeenCalledWith({
      origins: ['https://api.weixin.qq.com/*', 'https://*.xhscdn.com/*', 'https://*.xiaohongshu.com/*'],
    });

    const xhsFirstImg = 'https://sns-webpic-qc.xhscdn.com/first_cover.png';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-xhs', expires_in: 7200 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://mmbiz.qpic.cn/mmbiz_png/xhs_first/0' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'thumb-xhs-cover' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-xhs-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await pushDraftToWechatApi(baseSettings, '# 小红书转公众号\n\n开头正文。', {
      extraImages: [xhsFirstImg],
      coverUrl: xhsFirstImg,
    });
    expect(res.mediaId).toBe('draft-xhs-1');
    expect(res.uploadedImages).toBe(1);
    expect(res.coverSource).toBe('article-image');
    // Must download xhsFirstImg only ONCE (5 total fetch calls, not 6) and with referrerPolicy: 'no-referrer'.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ referrerPolicy: 'no-referrer' }));
  });

  it('优先发送浏览器本地已缓存的图片 Blob 到微信接口，不再重新请求防盗链外链', async () => {
    const httpXhsImg = 'http://sns-webpic-qc.xhscdn.com/cached_slide_2.png';
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });
    await putCachedImageBlob(httpXhsImg, pngBlob, 'https://www.xiaohongshu.com/explore/note123');

    const fetchMock = vi.fn()
      // 1. stable_token
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok-cache', expires_in: 7200 }), { status: 200 }))
      // 2. uploadimg directly (NO external fetch to xhscdn!)
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://mmbiz.qpic.cn/mmbiz_png/from_cache/0' }), { status: 200 }))
      // 3. add_material (cover)
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'thumb-from-cache' }), { status: 200 }))
      // 4. draft/add
      .mockResolvedValueOnce(new Response(JSON.stringify({ media_id: 'draft-from-cache' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await pushDraftToWechatApi(baseSettings, '# 浏览器本地缓存图片推稿\n\n正文段落。', {
      extraImages: [httpXhsImg],
      coverUrl: httpXhsImg,
    });
    expect(res.mediaId).toBe('draft-from-cache');
    expect(res.uploadedImages).toBe(1);
    expect(res.coverSource).toBe('article-image');
    expect(res.warnings).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('xhscdn.com'))).toBe(false);
  });

  it('多张外链图片转存失败时合并为 1 条带原因的告警，不再重复刷屏', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/cgi-bin/stable_token')) {
        return Promise.resolve(new Response(JSON.stringify({ access_token: 'tok-fail', expires_in: 7200 }), { status: 200 }));
      }
      if (url.includes('/cgi-bin/material/add_material')) {
        return Promise.resolve(new Response(JSON.stringify({ media_id: 'auto-thumb-fail' }), { status: 200 }));
      }
      if (url.includes('/cgi-bin/draft/add')) {
        return Promise.resolve(new Response(JSON.stringify({ media_id: 'draft-fail' }), { status: 200 }));
      }
      return Promise.resolve(new Response('Forbidden', { status: 403 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await pushDraftToWechatApi(baseSettings, '# 多图失败合并告警\n\n正文。', {
      extraImages: [
        'https://blocked.example.com/1.png',
        'https://blocked.example.com/2.png',
        'https://blocked.example.com/3.png',
      ],
    });
    expect(res.mediaId).toBe('draft-fail');
    expect(res.uploadedImages).toBe(0);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('有 3 张外链插图未能自动转存');
    expect(res.warnings[0]).toContain('HTTP 403');
  });
});
