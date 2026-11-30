// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, sendMessage, updateTab, writeText } = vi.hoisted(() => ({
  query: vi.fn(),
  sendMessage: vi.fn(),
  updateTab: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    tabs: {
      query,
      sendMessage,
      update: updateTab,
    },
  },
}));

import {
  fillWechatEditorInDocument,
  fillWechatEditorTab,
  findWechatEditorTabs,
  isWechatEditorUrl,
  parseWechatDraft,
  readWechatEditorContext,
} from './wechat-publish';

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = '';
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
});

describe('微信公众号编辑页识别与草稿拆分', () => {
  it('准确识别公众号图文编辑页 URL，拦截草稿箱列表页、阅读页和伪造域名', () => {
    expect(isWechatEditorUrl('https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit')).toBe(true);
    expect(isWechatEditorUrl('https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&isMul=1')).toBe(true);
    expect(isWechatEditorUrl('https://mp.weixin.qq.com/cgi-bin/appmsg?begin=0&count=10&type=77&action=list_card')).toBe(false);
    expect(isWechatEditorUrl('https://mp.weixin.qq.com/cgi-bin/appmsgpublish?sub=list')).toBe(false);
    expect(isWechatEditorUrl('https://mp.weixin.qq.com/s/example')).toBe(false);
    expect(isWechatEditorUrl('https://mp.weixin.qq.com.evil.test/cgi-bin/appmsg?t=media/appmsg_edit')).toBe(false);
  });

  it('草稿箱页面的搜索框不会被误判为公众号编辑页或被填充', () => {
    document.title = '草稿箱';
    document.body.innerHTML = `
      <div class="weui-desktop-search">
        <input placeholder="搜索标题/作者/摘要" value="" />
      </div>
      <button>新的创作</button>
    `;
    const draftsUrl = 'https://mp.weixin.qq.com/cgi-bin/appmsg?begin=0&count=10&type=77&action=list_card&token=123';
    expect(readWechatEditorContext(document, draftsUrl).isWechatEditor).toBe(false);

    // Even if URL query params change on a list page, search inputs must never be filled.
    const payload = parseWechatDraft('# Google AI Pro 指南\n\n正文内容');
    const result = fillWechatEditorInDocument(document, payload);
    expect(result.ok).toBe(false);
    expect(result.filledTitle).toBe(false);
    expect(result.filledBody).toBe(false);
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('');
  });

  it('拆分标题、摘要与正文，并生成带内联样式的安全公众号富文本', () => {
    const md = [
      '# 真正好用的工作流长什么样',
      '',
      '摘要：用 3 个真实案例拆解创作者如何减少重复排版。',
      '',
      '## 第一部分：核心痛点',
      '',
      '这里有 **重点** 与 <script>alert(1)</script>。',
      '',
      '> 引用一句真实观察',
    ].join('\n');

    const green = parseWechatDraft(md, 'wechat-green');
    expect(green.title).toBe('真正好用的工作流长什么样');
    expect(green.titleTruncated).toBe(false);
    expect(green.digest).toBe('用 3 个真实案例拆解创作者如何减少重复排版。');
    expect(green.bodyMarkdown).not.toContain('# 真正好用的工作流长什么样');
    expect(green.bodyMarkdown).not.toContain('摘要：');
    expect(green.bodyHtml).toContain('<section style=');
    expect(green.bodyHtml).toContain('border-left:4px solid #225d4d');
    expect(green.bodyHtml).toContain('<strong>重点</strong>');
    expect(green.bodyHtml).not.toContain('<script>');

    const minimal = parseWechatDraft(`# ${'长'.repeat(70)}\n\n正文内容`, 'minimal');
    expect(minimal.title).toHaveLength(64);
    expect(minimal.titleTruncated).toBe(true);
    expect(minimal.bodyHtml).toContain('#222222');
  });
});

describe('微信公众号编辑器填充与安全边界', () => {
  it('自动填充标题、摘要与富文本正文，不触发发布按钮', () => {
    const publishClicked = vi.fn();
    document.title = '公众号编辑页';
    document.body.innerHTML = `
      <input id="title" />
      <textarea id="js_description"></textarea>
      <div class="ProseMirror" contenteditable="true"><p>旧内容</p></div>
      <button id="js_send">群发</button>
    `;
    document.querySelector('#js_send')?.addEventListener('click', publishClicked);

    const ctx = readWechatEditorContext(document, 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2');
    expect(ctx.isWechatEditor).toBe(true);

    const payload = parseWechatDraft('# 新标题\n\n摘要：简短摘要\n\n## 小节\n\n第一段正文。');
    const result = fillWechatEditorInDocument(document, payload);

    expect(result.ok).toBe(true);
    expect(result.filledTitle).toBe(true);
    expect(result.filledDigest).toBe(true);
    expect(result.filledBody).toBe(true);
    expect((document.querySelector('#title') as HTMLInputElement).value).toBe('新标题');
    expect((document.querySelector('#js_description') as HTMLTextAreaElement).value).toBe('简短摘要');
    expect(document.querySelector('.ProseMirror')?.innerHTML).toContain('第一段正文。');
    expect(publishClicked).not.toHaveBeenCalled();
  });

  it('跨 Tab 发现已打开的公众号编辑页并激活填充，失败时自动复制剪贴板兜底', async () => {
    query.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    sendMessage
      .mockResolvedValueOnce({ isWechatEditor: false })
      .mockResolvedValueOnce({
        isWechatEditor: true,
        url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2',
        pageTitle: '图文编辑',
        currentDraftTitle: '草稿 A',
      });

    const found = await findWechatEditorTabs();
    expect(found).toEqual([
      {
        tabId: 2,
        url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2',
        pageTitle: '图文编辑',
        currentDraftTitle: '草稿 A',
      },
    ]);

    sendMessage.mockResolvedValueOnce({
      ok: true,
      filledTitle: true,
      filledDigest: false,
      filledBody: true,
      method: 'dom',
      warnings: [],
    });
    updateTab.mockResolvedValue({});

    const filled = await fillWechatEditorTab(2, '# 测试\n\n正文内容');
    expect(filled.ok).toBe(true);
    expect(updateTab).toHaveBeenCalledWith(2, { active: true });

    sendMessage.mockRejectedValueOnce(new Error('disconnected'));
    const fallback = await fillWechatEditorTab(2, '# 测试\n\n正文内容');
    expect(fallback.ok).toBe(false);
    expect(fallback.copiedFallback).toBe(true);
    expect(writeText).toHaveBeenCalledOnce();
  });
});
