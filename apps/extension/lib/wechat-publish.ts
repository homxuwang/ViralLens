import { browser } from 'wxt/browser';
import { toWechatHtml, type WechatTheme } from './export';

export interface WechatPublishPayload {
  title: string;
  titleTruncated: boolean;
  digest: string;
  bodyMarkdown: string;
  bodyHtml: string;
  bodyText: string;
}

export interface WechatEditorTab {
  tabId: number;
  url: string;
  pageTitle: string;
  currentDraftTitle: string;
}

export interface WechatFillResult {
  ok: boolean;
  filledTitle: boolean;
  filledDigest: boolean;
  filledBody: boolean;
  method: 'paste' | 'dom' | 'none';
  warnings: string[];
}

export const WECHAT_THEME_LABELS: Record<WechatTheme, string> = {
  'wechat-green': '深绿质感',
  minimal: '极简黑白',
};

export function isWechatEditorUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'mp.weixin.qq.com') return false;
    if (!url.pathname.startsWith('/cgi-bin/appmsg')) return false;
    const t = url.searchParams.get('t') ?? '';
    const action = url.searchParams.get('action') ?? '';
    return /appmsg_edit/i.test(t) || action === 'edit' || action === 'create';
  } catch {
    return false;
  }
}

function cleanLine(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^【|】$/g, '')
    .trim();
}

export function parseWechatDraft(markdown: string, theme: WechatTheme = 'wechat-green'): WechatPublishPayload {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  let digest = '';
  const bodyLines: string[] = [];
  let titleConsumed = false;
  let digestConsumed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!titleConsumed && trimmed) {
      const explicitTitle = trimmed.match(/^(?:\*\*|#+)?\s*标题(?:\*\*)?\s*[:：]\s*(.+)$/);
      if (explicitTitle?.[1]) {
        title = cleanLine(explicitTitle[1]);
        titleConsumed = true;
        continue;
      }
      if (/^#\s+/.test(trimmed)) {
        title = cleanLine(trimmed);
        titleConsumed = true;
        continue;
      }
    }

    if (!digestConsumed && i < 10 && trimmed) {
      const explicitDigest = trimmed.match(/^(?:>\s*)?(?:\*\*|#+)?\s*(?:摘要|导语摘要)(?:\*\*)?\s*[:：]\s*(.+)$/);
      if (explicitDigest?.[1]) {
        digest = cleanLine(explicitDigest[1]);
        digestConsumed = true;
        continue;
      }
    }

    bodyLines.push(line);
  }

  if (!title) {
    const firstNonEmpty = bodyLines.find(l => l.trim());
    title = firstNonEmpty ? cleanLine(firstNonEmpty) : '未命名文章';
  }

  const titleTruncated = title.length > 64;
  const safeTitle = titleTruncated ? title.slice(0, 64) : title;
  const safeDigest = digest.length > 120 ? digest.slice(0, 120) : digest;
  const bodyMarkdown = bodyLines.join('\n').trim() || markdown.trim();
  const bodyHtml = toWechatHtml(bodyMarkdown, theme);
  const bodyText = bodyMarkdown.replace(/^#{1,4}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').trim();

  return {
    title: safeTitle,
    titleTruncated,
    digest: safeDigest,
    bodyMarkdown,
    bodyHtml,
    bodyText,
  };
}

function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  const view = el.ownerDocument.defaultView;
  const proto = el.tagName === 'TEXTAREA'
    ? (view?.HTMLTextAreaElement.prototype ?? HTMLTextAreaElement.prototype)
    : (view?.HTMLInputElement.prototype ?? HTMLInputElement.prototype);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
  return el.value === value;
}

function findWechatBodyEditor(doc: Document): HTMLElement | null {
  const direct = doc.querySelector<HTMLElement>(
    '.ProseMirror[contenteditable="true"], #edui1_contentplaceholder [contenteditable="true"], .edui-editor-iframeholder [contenteditable="true"], [data-testid="editor"] [contenteditable="true"]',
  );
  if (direct) return direct;

  const iframes = Array.from(doc.querySelectorAll<HTMLIFrameElement>('iframe#ueditor_0, iframe[id^="ueditor_"], .edui-editor-iframeholder iframe'));
  for (const frame of iframes) {
    try {
      const body = frame.contentDocument?.body;
      if (body && (body.isContentEditable || body.getAttribute('contenteditable') === 'true')) {
        return body;
      }
    } catch {
      // Ignore cross-origin iframes.
    }
  }
  return null;
}

export function readWechatEditorContext(doc: Document, url: string) {
  const titleEl = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder*="标题"], input[placeholder*="标题"]',
  );
  const hasEditor = Boolean(titleEl || findWechatBodyEditor(doc));
  const isEditor = isWechatEditorUrl(url) || (url.startsWith('https://mp.weixin.qq.com/') && hasEditor);
  return {
    isWechatEditor: isEditor,
    url,
    pageTitle: doc.title || '微信公众号图文编辑页',
    currentDraftTitle: titleEl?.value?.trim() ?? '',
  };
}

export function fillWechatEditorInDocument(doc: Document, payload: WechatPublishPayload): WechatFillResult {
  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过公众号 64 字上限，已自动截取前 64 字。');

  let filledTitle = false;
  const titleEl = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder*="标题"], input[placeholder*="标题"], .title_input textarea, .title_input input',
  );
  if (titleEl && payload.title) {
    filledTitle = setFieldValue(titleEl, payload.title);
  } else if (payload.title) {
    warnings.push('未定位到公众号标题输入框，请手动粘贴标题。');
  }

  let filledDigest = false;
  if (payload.digest) {
    const digestEl = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="摘要"]',
    );
    if (digestEl) filledDigest = setFieldValue(digestEl, payload.digest);
  }

  let filledBody = false;
  let method: WechatFillResult['method'] = 'none';
  const editor = findWechatBodyEditor(doc);
  if (editor) {
    const targetDoc = editor.ownerDocument;
    const targetWin = targetDoc.defaultView;
    editor.focus();

    try {
      const sel = targetWin?.getSelection();
      if (sel) {
        const range = targetDoc.createRange();
        range.selectNodeContents(editor);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {
      // Selection API may not be fully supported in some environments.
    }

    const expectedSnippet = payload.bodyText.slice(0, 12).trim();
    if (targetWin && typeof targetWin.DataTransfer === 'function' && typeof targetWin.ClipboardEvent === 'function') {
      try {
        const dt = new targetWin.DataTransfer();
        dt.setData('text/html', payload.bodyHtml);
        dt.setData('text/plain', payload.bodyText);
        const pasteEvent = new targetWin.ClipboardEvent('paste', {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        });
        editor.dispatchEvent(pasteEvent);
        if (expectedSnippet && (editor.textContent ?? '').includes(expectedSnippet)) {
          filledBody = true;
          method = 'paste';
        }
      } catch {
        // Fall through to sanitized DOM insertion.
      }
    }

    if (!filledBody) {
      const Parser = targetWin?.DOMParser ?? DOMParser;
      const parsed = new Parser().parseFromString(payload.bodyHtml, 'text/html');
      editor.replaceChildren(...Array.from(parsed.body.childNodes).map(node => targetDoc.importNode(node, true)));
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      filledBody = Boolean((editor.textContent ?? '').trim());
      if (filledBody) method = 'dom';
    }
  } else {
    warnings.push('未定位到公众号正文编辑器，已将富文本复制到剪贴板，请直接按 Ctrl+V 粘贴。');
  }

  return {
    ok: filledTitle || filledBody,
    filledTitle,
    filledDigest,
    filledBody,
    method,
    warnings,
  };
}

export async function copyWechatRichText(markdown: string, theme: WechatTheme = 'wechat-green'): Promise<void> {
  const payload = parseWechatDraft(markdown, theme);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([payload.bodyHtml], { type: 'text/html' }),
          'text/plain': new Blob([payload.bodyText], { type: 'text/plain' }),
        }),
      ]);
      return;
    } catch {
      // Fall back to plain text clipboard copy.
    }
  }
  await navigator.clipboard.writeText(`${payload.title}\n\n${payload.bodyText}`);
}

export async function findWechatEditorTabs(): Promise<WechatEditorTab[]> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const results = await Promise.all(
    tabs.map(async tab => {
      if (tab.id === undefined) return null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const reply: unknown = await Promise.race([
          browser.tabs.sendMessage(tab.id, { type: 'WECHAT_EDITOR_CONTEXT' }),
          new Promise<null>(resolve => {
            timer = setTimeout(() => resolve(null), 600);
          }),
        ]);
        if (
          reply &&
          typeof reply === 'object' &&
          'isWechatEditor' in reply &&
          reply.isWechatEditor === true &&
          'url' in reply &&
          typeof reply.url === 'string'
        ) {
          const pageTitle = 'pageTitle' in reply && typeof reply.pageTitle === 'string' ? reply.pageTitle : '微信公众号图文编辑页';
          const currentDraftTitle = 'currentDraftTitle' in reply && typeof reply.currentDraftTitle === 'string' ? reply.currentDraftTitle : '';
          return { tabId: tab.id, url: reply.url, pageTitle, currentDraftTitle } satisfies WechatEditorTab;
        }
        return null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return results.filter((item): item is WechatEditorTab => item !== null);
}

export async function fillWechatEditorTab(
  tabId: number,
  markdown: string,
  theme: WechatTheme = 'wechat-green',
): Promise<WechatFillResult & { copiedFallback: boolean }> {
  const payload = parseWechatDraft(markdown, theme);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: WechatFillResult | null = null;

  try {
    const response: unknown = await Promise.race([
      browser.tabs.sendMessage(tabId, { type: 'FILL_WECHAT_EDITOR', payload }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('填充超时')), 8000);
      }),
    ]);
    if (response && typeof response === 'object' && 'ok' in response) {
      result = response as WechatFillResult;
    }
  } catch {
    result = null;
  } finally {
    clearTimeout(timer);
  }

  let copiedFallback = false;
  if (!result || !result.filledBody) {
    try {
      await copyWechatRichText(markdown, theme);
      copiedFallback = true;
    } catch {
      copiedFallback = false;
    }
  }

  if (result?.ok) {
    await browser.tabs.update(tabId, { active: true }).catch(() => undefined);
    return { ...result, copiedFallback };
  }

  return {
    ok: false,
    filledTitle: result?.filledTitle ?? false,
    filledDigest: result?.filledDigest ?? false,
    filledBody: false,
    method: 'none',
    copiedFallback,
    warnings: [
      ...(result?.warnings ?? ['未能连接到公众号编辑页，请确认该标签页已刷新并处于图文编辑界面。']),
      ...(copiedFallback ? ['已将排版好的富文本复制到剪贴板，请直接按 Ctrl+V 粘贴。'] : []),
    ],
  };
}
