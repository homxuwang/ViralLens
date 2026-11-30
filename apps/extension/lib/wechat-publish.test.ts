// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, sendMessage, updateTab, executeScript, writeText } = vi.hoisted(() => ({
  query: vi.fn(),
  sendMessage: vi.fn(),
  updateTab: vi.fn(),
  executeScript: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    tabs: {
      query,
      sendMessage,
      update: updateTab,
    },
    scripting: {
      executeScript,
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
    const result = fillWechatEditorInDocument(document, payload, draftsUrl);
    expect(result.ok).toBe(false);
    expect(result.filledTitle).toBe(false);
    expect(result.filledBody).toBe(false);
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('');
  });

  it('X / 小红书 / GitHub 等非公众号标签页即使包含 contenteditable 也不会被误判为公众号编辑页', () => {
    document.title = 'X 帖子';
    document.body.innerHTML = `
      <div role="textbox" contenteditable="true" data-testid="tweetTextarea_0">回复内容</div>
    `;
    expect(readWechatEditorContext(document, 'https://x.com/user/status/123').isWechatEditor).toBe(false);
    expect(readWechatEditorContext(document, 'https://www.xiaohongshu.com/explore/abc').isWechatEditor).toBe(false);
    expect(readWechatEditorContext(document, 'https://github.com/homxuwang/ViralLens').isWechatEditor).toBe(false);

    const payload = parseWechatDraft('# 测试\n\n正文');
    const fillOnX = fillWechatEditorInDocument(document, payload, 'https://x.com/user/status/123');
    expect(fillOnX.ok).toBe(false);
    expect(document.querySelector('[data-testid="tweetTextarea_0"]')?.textContent).toBe('回复内容');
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
  it('自动填充标题、摘要与富文本正文，不误填作者框且不触发发布按钮', () => {
    const publishClicked = vi.fn();
    document.title = '公众号编辑页';
    document.body.innerHTML = `
      <input id="title" placeholder="请在这里输入标题" />
      <div contenteditable="true" data-placeholder="请输入作者"></div>
      <textarea id="js_description"></textarea>
      <div class="ProseMirror" contenteditable="true" data-placeholder="从这里开始写正文"><p>旧内容</p></div>
      <button id="js_send">群发</button>
    `;
    document.querySelector('#js_send')?.addEventListener('click', publishClicked);

    const editorUrl = 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2';
    const ctx = readWechatEditorContext(document, editorUrl);
    expect(ctx.isWechatEditor).toBe(true);

    const payload = parseWechatDraft('# 新标题\n\n摘要：简短摘要\n\n## 小节\n\n第一段正文。');
    const result = fillWechatEditorInDocument(document, payload, editorUrl);

    expect(result.ok).toBe(true);
    expect(result.filledTitle).toBe(true);
    expect(result.filledDigest).toBe(true);
    expect(result.filledBody).toBe(true);
    expect((document.querySelector('#title') as HTMLInputElement).value).toBe('新标题');
    expect((document.querySelector('#js_description') as HTMLTextAreaElement).value).toBe('简短摘要');
    expect(document.querySelector('[data-placeholder="请输入作者"]')?.textContent).toBe('');
    expect(document.querySelector('.ProseMirror')?.innerHTML).toContain('第一段正文。');
    expect(publishClicked).not.toHaveBeenCalled();
  });

  it('跨 Tab 优先命中当前激活的公众号编辑页，并忽略非公众号域名响应', async () => {
    query.mockResolvedValue([
      { id: 1, active: false },
      { id: 2, active: false },
      { id: 3, active: true },
    ]);
    // Ordered by active first: tab 3, tab 1, tab 2
    sendMessage
      .mockResolvedValueOnce({
        isWechatEditor: true,
        url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit',
        pageTitle: '图文编辑（当前）',
        currentDraftTitle: '',
      })
      .mockResolvedValueOnce({
        // Even if an outdated content script on x.com erroneously reports isWechatEditor: true, side panel rejects it.
        isWechatEditor: true,
        url: 'https://x.com/user/status/123',
        pageTitle: 'X',
        currentDraftTitle: '',
      })
      .mockResolvedValueOnce({
        isWechatEditor: true,
        url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2',
        pageTitle: '图文编辑（旧）',
        currentDraftTitle: '草稿 A',
      });

    const found = await findWechatEditorTabs();
    expect(found.map(t => t.tabId)).toEqual([3, 2]);
  });

  it('优先通过 Chrome MV3 MAIN world 调用微信官方 window.__MP_Editor_JSAPI__ 写入正文与封面', async () => {
    executeScript.mockResolvedValueOnce([
      {
        result: {
          ok: true,
          filledTitle: true,
          filledAuthor: true,
          filledDigest: true,
          filledBody: true,
          filledCover: true,
          method: 'jsapi',
          warnings: [],
        },
      },
    ]);
    updateTab.mockResolvedValue({});

    const res = await fillWechatEditorTab(7, '# 标题\n\n正文内容', 'wechat-green', {
      author: '作者',
      coverUrl: 'https://mmbiz.qpic.cn/mmbiz_png/demo/0',
    });

    expect(res.ok).toBe(true);
    expect(res.method).toBe('jsapi');
    expect(res.filledBody).toBe(true);
    expect(res.filledCover).toBe(true);
    expect(executeScript).toHaveBeenCalledWith(expect.objectContaining({
      target: { tabId: 7 },
      world: 'MAIN',
    }));
    expect(sendMessage).not.toHaveBeenCalled();
    expect(updateTab).toHaveBeenCalledWith(7, { active: true });
  });

  it('当官方 JSAPI 不可用且 content script 未连接时，自动走 ISOLATED 注入兜底；彻底失败时保留原因并复制剪贴板', async () => {
    query.mockResolvedValue([{ id: 9, active: true }]);
    sendMessage.mockRejectedValueOnce(new Error('Could not establish connection. Receiving end does not exist.'));
    executeScript.mockResolvedValueOnce([
      {
        result: {
          isWechatEditor: true,
          url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit',
          pageTitle: '公众号编辑页',
          currentDraftTitle: '',
        },
      },
    ]);

    const found = await findWechatEditorTabs();
    expect(found).toHaveLength(1);
    expect(found[0]?.tabId).toBe(9);

    // 1) MAIN world JSAPI returns null -> 2) sendMessage rejects -> 3) ISOLATED injection succeeds
    executeScript.mockResolvedValueOnce([{ result: null }]);
    sendMessage.mockRejectedValueOnce(new Error('Could not establish connection.'));
    executeScript.mockResolvedValueOnce([
      {
        result: {
          ok: true,
          filledTitle: true,
          filledAuthor: false,
          filledDigest: false,
          filledBody: true,
          method: 'paste',
          warnings: [],
        },
      },
    ]);
    updateTab.mockResolvedValue({});

    const injectedFill = await fillWechatEditorTab(9, '# 测试标题\n\n正文内容');
    expect(injectedFill.ok).toBe(true);
    expect(injectedFill.filledBody).toBe(true);
    expect(updateTab).toHaveBeenCalledWith(9, { active: true });

    // All three paths fail -> clipboard fallback + real transport error preserved
    executeScript.mockRejectedValueOnce(new Error('MAIN world denied'));
    sendMessage.mockRejectedValueOnce(new Error('disconnected'));
    executeScript.mockRejectedValueOnce(new Error('Cannot access contents of url'));
    const fallback = await fillWechatEditorTab(9, '# 测试\n\n正文内容');
    expect(fallback.ok).toBe(false);
    expect(fallback.copiedFallback).toBe(true);
    expect(fallback.warnings.join(' ')).toContain('disconnected');
    expect(writeText).toHaveBeenCalledOnce();
  });

  it('新版双 ProseMirror 公众号编辑页（标题和正文均为 ProseMirror）严格分离填充，绝不把正文写入标题栏', () => {
    document.title = '公众号编辑页';
    document.body.innerHTML = `
      <div class="title_area">
        <span>请在这里输入标题</span>
        <span>0/64</span>
        <div id="title-pm" class="ProseMirror" contenteditable="true"></div>
      </div>
      <div class="author_area">
        <span>请输入作者</span>
        <span>0/8</span>
        <div id="author-pm" class="ProseMirror" contenteditable="true"></div>
      </div>
      <div class="editor_body_wrap">
        <span>从这里开始写正文</span>
        <div id="body-pm" class="ProseMirror" contenteditable="true"><p></p></div>
      </div>
      <textarea placeholder="选填，不填写则默认抓取正文开头部分文字，摘要会在转发卡片展示。"></textarea>
    `;

    const editorUrl = 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit';
    const md = [
      '# Gemini API 的每月 10 美元赠金，开通前先看清这几步',
      '',
      '摘要：实测开通预付款与防扣费设置。',
      '',
      '## 第一步：确认开发者权益',
      '',
      '先检查账号的 **Prepay 额度**，避免超额扣费。',
      '',
      '## 第二步：关闭自动充值',
      '',
      '密钥本身必须打码，避免泄露。',
      '',
      '**封面文案：**',
      'Gemini API 每月 10 美元赠金',
      '',
      '**配图建议：**',
      '做成简洁的四步流程图，隐私信息必须打码。',
    ].join('\n');

    const payload = parseWechatDraft(md, 'wechat-green', {
      author: '游走于缓存区',
      images: ['https://example.com/step1.png'],
      stripAuxNotes: true,
    });

    expect(payload.title).toBe('Gemini API 的每月 10 美元赠金，开通前先看清这几步');
    expect(payload.author).toBe('游走于缓存区');
    expect(payload.strippedMetaNotes).toBe(true);
    expect(payload.insertedImages).toBe(1);
    expect(payload.bodyMarkdown).not.toContain('配图建议');
    expect(payload.bodyMarkdown).not.toContain('封面文案');
    expect(payload.bodyHtml).toContain('https://example.com/step1.png');

    const result = fillWechatEditorInDocument(document, payload, editorUrl);
    expect(result.ok).toBe(true);
    expect(result.filledTitle).toBe(true);
    expect(result.filledAuthor).toBe(true);
    expect(result.filledDigest).toBe(true);
    expect(result.filledBody).toBe(true);

    // Title MUST contain ONLY the short title, never body paragraphs!
    expect(document.querySelector('#title-pm')?.textContent?.trim()).toBe('Gemini API 的每月 10 美元赠金，开通前先看清这几步');
    expect(document.querySelector('#title-pm')?.textContent).not.toContain('密钥本身必须打码');

    // Author & Digest filled cleanly.
    expect(document.querySelector('#author-pm')?.textContent?.trim()).toBe('游走于缓存区');
    expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('实测开通预付款与防扣费设置。');

    // Body ProseMirror contains full styled HTML + embedded illustration!
    const bodyHtml = document.querySelector('#body-pm')?.innerHTML ?? '';
    expect(bodyHtml).toContain('<h2');
    expect(bodyHtml).toContain('<strong>Prepay 额度</strong>');
    expect(bodyHtml).toContain('密钥本身必须打码，避免泄露。');
    expect(bodyHtml).toContain('https://example.com/step1.png');
  });
});
