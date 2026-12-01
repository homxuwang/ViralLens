// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execScript } = vi.hoisted(() => ({
  execScript: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    scripting: { executeScript: execScript },
    storage: { local: { get: vi.fn().mockResolvedValue({}), set: vi.fn().mockResolvedValue(undefined) } },
  },
}));

import {
  cacheImagesForUrls,
  clearImageCache,
  fetchAndCacheImage,
  getCachedImageBlob,
  normalizeCdnImageUrl,
} from './image-cache';

beforeEach(async () => {
  vi.resetAllMocks();
  await clearImageCache();
});

describe('浏览器本地图片缓存与防盗链兜底（image-cache）', () => {
  it('自动将小红书、微信与常见图床的 http:// 外链升级为 https://', () => {
    expect(normalizeCdnImageUrl('http://sns-webpic-qc.xhscdn.com/abc/123!nd_dft')).toBe(
      'https://sns-webpic-qc.xhscdn.com/abc/123!nd_dft',
    );
    expect(normalizeCdnImageUrl('http://mmbiz.qpic.cn/mmbiz_jpg/test/640')).toBe(
      'https://mmbiz.qpic.cn/mmbiz_jpg/test/640',
    );
    expect(normalizeCdnImageUrl('https://pbs.twimg.com/media/demo.jpg')).toBe(
      'https://pbs.twimg.com/media/demo.jpg',
    );
  });

  it('扩展直连拉取遇 403 防盗链时自动从原网页标签页缓存到本地，后续直接命中本地缓存', async () => {
    const antiHotlinkUrl = 'https://img.strict-blog.example.com/slide-2.png';
    // 1x1 PNG base64
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const fetchMock = vi.fn().mockResolvedValue(new Response('Forbidden', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    execScript.mockResolvedValueOnce([{ result: [{ url: antiHotlinkUrl, dataUrl: tinyPngDataUrl }] }]);

    const stats = await cacheImagesForUrls([antiHotlinkUrl], {
      tabId: 88,
      sourceUrl: 'https://strict-blog.example.com/post',
    });
    expect(stats).toEqual({ cached: 1, total: 1 });
    expect(execScript).toHaveBeenCalledOnce();

    // Subsequent fetchAndCacheImage must hit local browser cache without any extra network fetch.
    fetchMock.mockClear();
    const cachedBlob = await fetchAndCacheImage(antiHotlinkUrl);
    expect(cachedBlob.size).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();

    const directCached = await getCachedImageBlob(antiHotlinkUrl);
    expect(directCached?.size).toBe(cachedBlob.size);
  });
});
