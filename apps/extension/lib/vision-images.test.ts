// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyVisionImagePlaceholders,
  buildVisionPlacementInstructions,
  buildVisionRelayoutPrompt,
  prepareVisionThumbnails,
} from './vision-images';
import { injectImagesIntoMarkdown } from './wechat-publish';

afterEach(() => vi.unstubAllGlobals());

describe('识图图文对应排版（vision-images）', () => {
  it('把模型输出的 {{COVER_k}} 与 {{IMG_k}} 精准还原为高分辨率原图并防重复、清非法标记', () => {
    const urls = [
      'https://sns-webpic-qc.xhscdn.com/img1.jpg',
      'https://sns-webpic-qc.xhscdn.com/img2.jpg',
      'https://sns-webpic-qc.xhscdn.com/img3.jpg',
    ];
    const modelOut = [
      '{{COVER_2}}',
      '# 实测领取额度指南',
      '',
      '第一步打开控制台。',
      '{{IMG_1}}',
      '',
      '第二步绑定付款方式并关闭自动充值。',
      '{{IMG_3}}',
      '{{IMG_3}}',
      '{{IMG_99}}',
    ].join('\n');

    const resolved = applyVisionImagePlaceholders(modelOut, urls);
    expect(resolved.coverUrl).toBe(urls[1]);
    expect(resolved.placedCount).toBe(2);
    expect(resolved.usedIndices).toEqual([1, 3]);
    expect(resolved.markdown).toContain(`![插图 1](${urls[0]})`);
    expect(resolved.markdown).toContain(`![插图 3](${urls[2]})`);
    expect(resolved.markdown).not.toContain('{{COVER');
    expect(resolved.markdown).not.toContain('{{IMG');
    // Skipped image 2 must NOT be blindly re-injected by injectImagesIntoMarkdown once vision has placed images.
    const afterInject = injectImagesIntoMarkdown(resolved.markdown, urls);
    expect(afterInject.insertedCount).toBe(0);
    expect(afterInject.markdown).not.toContain(urls[1]);
  });

  it('构建编号识图提示词与重排提示词（剥离旧错位图片）', () => {
    const inst = buildVisionPlacementInstructions(3);
    expect(inst).toContain('图 1 ~ 图 3');
    expect(inst).toContain('{{IMG_编号}}');
    expect(inst).toContain('{{COVER_编号}}');

    const relayout = buildVisionRelayoutPrompt('# 标题\n\n![旧图](https://a.com/1.png)\n\n第一段正文。', 2);
    expect(relayout).not.toContain('![旧图]');
    expect(relayout).toContain('第一段正文。');
    expect(relayout).toContain('图 1 ~ 图 2');
  });

  it('拉取原图转为本地 base64 数据并在拉取失败时安全回退原图 URL', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const prepared = await prepareVisionThumbnails([
      'https://sns-webpic-qc.xhscdn.com/a.jpg',
      'https://blocked.example.com/b.jpg',
    ], 6);

    expect(prepared).toHaveLength(2);
    expect(prepared[0]!.inlined).toBe(true);
    expect(prepared[0]!.payloadUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(prepared[0]!.originalUrl).toBe('https://sns-webpic-qc.xhscdn.com/a.jpg');
    expect(prepared[1]!.inlined).toBe(false);
    expect(prepared[1]!.payloadUrl).toBe('https://blocked.example.com/b.jpg');
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ referrerPolicy: 'no-referrer' }));
  });
});
