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
    if (url.pathname.startsWith('/cgi-bin/appmsgpublish')) return false;
    const t = url.searchParams.get('t') ?? '';
    const action = url.searchParams.get('action') ?? '';
    if (/list/i.test(action) || /list/i.test(t)) return false;
    return /appmsg_edit/i.test(t) || action === 'edit' || action === 'create';
  } catch {
    return false;
  }
}

function isWechatMpHost(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname === 'mp.weixin.qq.com';
  } catch {
    return false;
  }
}

function isWechatNonEditorUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'mp.weixin.qq.com') return false;
    const t = url.searchParams.get('t') ?? '';
    const action = url.searchParams.get('action') ?? '';
    if (url.pathname.startsWith('/s')) return true;
    if (url.pathname.startsWith('/cgi-bin/home')) return true;
    if (url.pathname.startsWith('/cgi-bin/appmsgpublish')) return true;
    if (/list/i.test(action) || /list/i.test(t)) return true;
    return false;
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

function isSearchInput(el: Element): boolean {
  if (el.getAttribute('type') === 'search' || el.getAttribute('role') === 'searchbox') return true;
  const placeholder = el.getAttribute('placeholder') ?? '';
  if (/搜索|search|查找|关键词/i.test(placeholder)) return true;
  return Boolean(el.closest('.weui-desktop-search, [class*="search" i], [role="search"]'));
}

function findWechatTitleInput(doc: Document): HTMLElement | null {
  const inputs = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder="请在这里输入标题"], input[placeholder="请在这里输入标题"], textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
  ));
  const foundInput = inputs.find(el => !isSearchInput(el));
  if (foundInput) return foundInput;

  const editableTitle = Array.from(doc.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(el => {
    if (isSearchInput(el)) return false;
    const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
    return /请在这里输入标题|输入标题|^title$/i.test(hint);
  });
  return editableTitle ?? null;
}

function findWechatDigestInput(doc: Document): HTMLInputElement | HTMLTextAreaElement | null {
  const candidates = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="选填，摘要"], textarea[placeholder*="请输入摘要"]',
  ));
  return candidates.find(el => !isSearchInput(el)) ?? null;
}

function isEditableElement(el: HTMLElement): boolean {
  return el.isContentEditable || el.getAttribute('contenteditable') === 'true';
}

function findWechatBodyEditor(doc: Document): HTMLElement | null {
  const prioritySelectors = [
    '.ProseMirror[contenteditable="true"]',
    '.edui-body-container[contenteditable="true"]',
    '#edui1_contentplaceholder [contenteditable="true"]',
    '.edui-editor-iframeholder [contenteditable="true"]',
    '#js_pm_editor_area [contenteditable="true"]',
    '[data-testid="editor"] [contenteditable="true"]',
  ];
  for (const selector of prioritySelectors) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el && isEditableElement(el)) return el;
  }

  // Classic UEditor or iframe-hosted WeChat editor.
  const iframes = Array.from(doc.querySelectorAll<HTMLIFrameElement>(
    'iframe#ueditor_0, iframe[id^="ueditor_"], .edui-editor-iframeholder iframe, #edui1_iframeholder iframe, iframe',
  ));
  for (const frame of iframes) {
    try {
      const frameDoc = frame.contentDocument;
      if (!frameDoc) continue;
      const body = frameDoc.body;
      if (body && isEditableElement(body)) return body;
      const nested = frameDoc.querySelector<HTMLElement>('.ProseMirror[contenteditable="true"], [contenteditable="true"]');
      if (nested && isEditableElement(nested)) return nested;
    } catch {
      // Ignore cross-origin iframes.
    }
  }

  // Fallback for newer WeChat MP editors whose class names may be hashed.
  const titleEl = findWechatTitleInput(doc);
  const isMetaField = (el: HTMLElement) => {
    const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
    return /作者|author|标题|title/i.test(hint);
  };
  const editables = Array.from(doc.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .filter(el => el !== titleEl && !isSearchInput(el) && !isMetaField(el));
  const bodyByHint = editables.find(el => {
    const hint = `${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''} ${el.className} ${el.textContent?.slice(0, 30) ?? ''}`;
    return /正文|从这里开始写正文|ProseMirror|edui|editor|content/i.test(hint);
  });
  if (bodyByHint) return bodyByHint;
  return editables[0] ?? null;
}

function readTitleText(el: HTMLElement | null): string {
  if (!el) return '';
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    return (el as HTMLInputElement | HTMLTextAreaElement).value.trim();
  }
  return el.textContent?.trim() ?? '';
}

function writeTitleElement(el: HTMLElement, value: string): boolean {
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    return setFieldValue(el as HTMLInputElement | HTMLTextAreaElement, value);
  }
  el.focus();
  el.textContent = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
  return (el.textContent ?? '').trim() === value;
}

function firstPlainTextSnippet(bodyText: string): string {
  const firstLine = bodyText
    .split('\n')
    .map(line => line.replace(/^[\s>*#\-+]+|^\d+\.\s+/, '').replace(/[`*_~]/g, '').trim())
    .find(Boolean) ?? '';
  return firstLine.slice(0, 12);
}

export function readWechatEditorContext(doc: Document, url: string) {
  if (!isWechatMpHost(url) || isWechatNonEditorUrl(url)) {
    return {
      isWechatEditor: false,
      url,
      pageTitle: doc.title || '',
      currentDraftTitle: '',
    };
  }
  const titleEl = findWechatTitleInput(doc);
  const bodyEl = findWechatBodyEditor(doc);
  const urlMatches = isWechatEditorUrl(url);
  // Require either a real rich-text body editor, or an explicit WeChat editor URL with a real title input.
  const isEditor = Boolean(bodyEl) || (urlMatches && Boolean(titleEl));
  return {
    isWechatEditor: isEditor,
    url,
    pageTitle: doc.title || '微信公众号图文编辑页',
    currentDraftTitle: readTitleText(titleEl),
  };
}

export function fillWechatEditorInDocument(
  doc: Document,
  payload: WechatPublishPayload,
  pageUrl = doc.defaultView?.location?.href ?? '',
): WechatFillResult {
  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过公众号 64 字上限，已自动截取前 64 字。');

  const url = pageUrl;
  if (url && /^https?:/i.test(url) && !isWechatMpHost(url)) {
    return {
      ok: false,
      filledTitle: false,
      filledDigest: false,
      filledBody: false,
      method: 'none',
      warnings: ['当前标签页不是微信公众号后台页面（mp.weixin.qq.com），已中止填充。'],
    };
  }
  if (url && isWechatNonEditorUrl(url)) {
    return {
      ok: false,
      filledTitle: false,
      filledDigest: false,
      filledBody: false,
      method: 'none',
      warnings: ['当前标签页不是公众号图文编辑页（可能是草稿箱列表页），请切换到「写新图文」编辑页后重试。'],
    };
  }

  const editor = findWechatBodyEditor(doc);
  const titleEl = findWechatTitleInput(doc);
  if (!editor && !titleEl) {
    return {
      ok: false,
      filledTitle: false,
      filledDigest: false,
      filledBody: false,
      method: 'none',
      warnings: ['未定位到公众号图文编辑器的标题框或正文区，请确认该标签页已进入「写新图文」编辑页并刷新。'],
    };
  }

  let filledTitle = false;
  if (titleEl && payload.title) {
    filledTitle = writeTitleElement(titleEl, payload.title);
  } else if (payload.title) {
    warnings.push('未定位到公众号标题输入框，请手动粘贴标题。');
  }

  let filledDigest = false;
  if (payload.digest) {
    const digestEl = findWechatDigestInput(doc);
    if (digestEl) filledDigest = setFieldValue(digestEl, payload.digest);
  }

  let filledBody = false;
  let method: WechatFillResult['method'] = 'none';
  if (editor) {
    const targetDoc = editor.ownerDocument;
    const targetWin = targetDoc.defaultView;
    editor.focus();

    const selectAll = () => {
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
    };

    selectAll();
    const expectedSnippet = firstPlainTextSnippet(payload.bodyText);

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
        // Fall through to execCommand / DOM insertion.
      }
    }

    if (!filledBody && typeof targetDoc.execCommand === 'function') {
      try {
        selectAll();
        targetDoc.execCommand('insertHTML', false, payload.bodyHtml);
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
      const inputEvt = targetWin && typeof targetWin.InputEvent === 'function'
        ? new targetWin.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })
        : new Event('input', { bubbles: true });
      editor.dispatchEvent(inputEvt);
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      editor.dispatchEvent(new Event('keyup', { bubbles: true }));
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

// Self-contained fallback script injected via browser.scripting.executeScript when content script messaging fails.
function probeWechatEditorInPage() {
  const url = location.href;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'mp.weixin.qq.com') {
      return { isWechatEditor: false, url, pageTitle: document.title || '', currentDraftTitle: '' };
    }
    const t = parsed.searchParams.get('t') ?? '';
    const action = parsed.searchParams.get('action') ?? '';
    if (parsed.pathname.startsWith('/s') || parsed.pathname.startsWith('/cgi-bin/home') || parsed.pathname.startsWith('/cgi-bin/appmsgpublish') || /list/i.test(action) || /list/i.test(t)) {
      return { isWechatEditor: false, url, pageTitle: document.title || '', currentDraftTitle: '' };
    }
    const isSearch = (el: Element) => {
      if (el.getAttribute('type') === 'search' || el.getAttribute('role') === 'searchbox') return true;
      if (/搜索|search|查找|关键词/i.test(el.getAttribute('placeholder') ?? '')) return true;
      return Boolean(el.closest('.weui-desktop-search, [class*="search" i], [role="search"]'));
    };
    const isMeta = (el: Element) => {
      const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
      return /作者|author|标题|title/i.test(hint);
    };
    const titleInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '#title, textarea#title, input#title, textarea[placeholder="请在这里输入标题"], input[placeholder="请在这里输入标题"], textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
    )).find(el => !isSearch(el)) ?? null;
    const titleEditable = titleInput
      ? null
      : (Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(el => {
          if (isSearch(el)) return false;
          const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
          return /请在这里输入标题|输入标题|^title$/i.test(hint);
        }) ?? null);
    const titleEl: HTMLElement | null = titleInput ?? titleEditable;

    let hasBody = Boolean(document.querySelector('.ProseMirror[contenteditable="true"], .edui-body-container[contenteditable="true"], #edui1_contentplaceholder [contenteditable="true"], #js_pm_editor_area [contenteditable="true"]'));
    if (!hasBody) {
      for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))) {
        try {
          const b = frame.contentDocument?.body;
          if (b && (b.isContentEditable || b.getAttribute('contenteditable') === 'true')) { hasBody = true; break; }
        } catch { /* ignore */ }
      }
    }
    if (!hasBody) {
      hasBody = Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).some(el => el !== titleEl && !isSearch(el) && !isMeta(el));
    }
    const urlIsEdit = parsed.pathname.startsWith('/cgi-bin/appmsg') && (/appmsg_edit/i.test(t) || action === 'edit' || action === 'create');
    const currentDraftTitle = titleInput ? titleInput.value.trim() : (titleEditable?.textContent?.trim() ?? '');
    return {
      isWechatEditor: hasBody || (urlIsEdit && Boolean(titleEl)),
      url,
      pageTitle: document.title || '微信公众号图文编辑页',
      currentDraftTitle,
    };
  } catch {
    return { isWechatEditor: false, url, pageTitle: '', currentDraftTitle: '' };
  }
}

function fillWechatEditorInPage(payload: WechatPublishPayload): WechatFillResult {
  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过公众号 64 字上限，已自动截取前 64 字。');
  try {
    const parsed = new URL(location.href);
    const t = parsed.searchParams.get('t') ?? '';
    const action = parsed.searchParams.get('action') ?? '';
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'mp.weixin.qq.com' || parsed.pathname.startsWith('/s') || parsed.pathname.startsWith('/cgi-bin/home') || parsed.pathname.startsWith('/cgi-bin/appmsgpublish') || /list/i.test(action) || /list/i.test(t)) {
      return { ok: false, filledTitle: false, filledDigest: false, filledBody: false, method: 'none', warnings: ['当前标签页不是公众号图文编辑页，请切换到「写新图文」编辑页后重试。'] };
    }
  } catch {
    return { ok: false, filledTitle: false, filledDigest: false, filledBody: false, method: 'none', warnings: ['无法识别当前页面地址。'] };
  }

  const isSearch = (el: Element) => {
    if (el.getAttribute('type') === 'search' || el.getAttribute('role') === 'searchbox') return true;
    if (/搜索|search|查找|关键词/i.test(el.getAttribute('placeholder') ?? '')) return true;
    return Boolean(el.closest('.weui-desktop-search, [class*="search" i], [role="search"]'));
  };
  const isMeta = (el: Element) => {
    const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
    return /作者|author|标题|title/i.test(hint);
  };
  const setVal = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return el.value === value;
  };
  const writeTitle = (el: HTMLElement, value: string) => {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return setVal(el as HTMLInputElement | HTMLTextAreaElement, value);
    }
    el.focus();
    el.textContent = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return (el.textContent ?? '').trim() === value;
  };

  const titleInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder="请在这里输入标题"], input[placeholder="请在这里输入标题"], textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
  )).find(el => !isSearch(el)) ?? null;
  const titleEl: HTMLElement | null = titleInput
    ?? (Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(el => {
      if (isSearch(el)) return false;
      const hint = `${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
      return /请在这里输入标题|输入标题|^title$/i.test(hint);
    }) ?? null);

  let editor: HTMLElement | null = document.querySelector<HTMLElement>(
    '.ProseMirror[contenteditable="true"], .edui-body-container[contenteditable="true"], #edui1_contentplaceholder [contenteditable="true"], .edui-editor-iframeholder [contenteditable="true"], #js_pm_editor_area [contenteditable="true"], [data-testid="editor"] [contenteditable="true"]',
  );
  if (!editor) {
    for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))) {
      try {
        const fd = frame.contentDocument;
        if (!fd) continue;
        if (fd.body && (fd.body.isContentEditable || fd.body.getAttribute('contenteditable') === 'true')) { editor = fd.body; break; }
        const nested = fd.querySelector<HTMLElement>('.ProseMirror[contenteditable="true"], [contenteditable="true"]');
        if (nested) { editor = nested; break; }
      } catch { /* ignore */ }
    }
  }
  if (!editor) {
    const editables = Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
      .filter(el => el !== titleEl && !isSearch(el) && !isMeta(el));
    editor = editables.find(el => {
      const hint = `${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''} ${el.className} ${el.textContent?.slice(0, 30) ?? ''}`;
      return /正文|从这里开始写正文|ProseMirror|edui|editor|content/i.test(hint);
    }) ?? editables[0] ?? null;
  }

  if (!editor && !titleEl) {
    const stats = `textarea:${document.querySelectorAll('textarea').length}, editable:${document.querySelectorAll('[contenteditable="true"]').length}, iframe:${document.querySelectorAll('iframe').length}`;
    return { ok: false, filledTitle: false, filledDigest: false, filledBody: false, method: 'none', warnings: [`未在公众号编辑页中找到标题框或正文区（${stats}），请先点击一次正文区后重试。`] };
  }

  let filledTitle = false;
  if (titleEl && payload.title) filledTitle = writeTitle(titleEl, payload.title);

  let filledDigest = false;
  if (payload.digest) {
    const digestEl = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="选填，摘要"], textarea[placeholder*="请输入摘要"]',
    )).find(el => !isSearch(el));
    if (digestEl) filledDigest = setVal(digestEl, payload.digest);
  }

  let filledBody = false;
  let method: WechatFillResult['method'] = 'none';
  if (editor) {
    const targetDoc = editor.ownerDocument;
    const targetWin = targetDoc.defaultView;
    editor.focus();
    const selectAll = () => {
      try {
        const sel = targetWin?.getSelection();
        if (sel) {
          const range = targetDoc.createRange();
          range.selectNodeContents(editor!);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch { /* ignore */ }
    };
    selectAll();
    const firstLine = payload.bodyText
      .split('\n')
      .map(line => line.replace(/^[\s>*#\-+]+|^\d+\.\s+/, '').replace(/[`*_~]/g, '').trim())
      .find(Boolean) ?? '';
    const snippet = firstLine.slice(0, 12);
    if (targetWin && typeof targetWin.DataTransfer === 'function' && typeof targetWin.ClipboardEvent === 'function') {
      try {
        const dt = new targetWin.DataTransfer();
        dt.setData('text/html', payload.bodyHtml);
        dt.setData('text/plain', payload.bodyText);
        editor.dispatchEvent(new targetWin.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        if (snippet && (editor.textContent ?? '').includes(snippet)) { filledBody = true; method = 'paste'; }
      } catch { /* fallback */ }
    }
    if (!filledBody && typeof targetDoc.execCommand === 'function') {
      try {
        selectAll();
        targetDoc.execCommand('insertHTML', false, payload.bodyHtml);
        if (snippet && (editor.textContent ?? '').includes(snippet)) { filledBody = true; method = 'paste'; }
      } catch { /* fallback */ }
    }
    if (!filledBody) {
      const parsedHtml = new (targetWin?.DOMParser ?? DOMParser)().parseFromString(payload.bodyHtml, 'text/html');
      editor.replaceChildren(...Array.from(parsedHtml.body.childNodes).map(n => targetDoc.importNode(n, true)));
      const inputEvt = targetWin && typeof targetWin.InputEvent === 'function'
        ? new targetWin.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })
        : new Event('input', { bubbles: true });
      editor.dispatchEvent(inputEvt);
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      editor.dispatchEvent(new Event('keyup', { bubbles: true }));
      filledBody = Boolean((editor.textContent ?? '').trim());
      if (filledBody) method = 'dom';
    }
  } else {
    warnings.push('未定位到公众号正文编辑器，已将富文本复制到剪贴板，请直接按 Ctrl+V 粘贴。');
  }

  return { ok: filledTitle || filledBody, filledTitle, filledDigest, filledBody, method, warnings };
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

async function probeWechatTabs(tabs: { id?: number; active?: boolean; url?: string; windowId?: number }[]): Promise<WechatEditorTab[]> {
  // Prioritize currently active tab first.
  const ordered = [...tabs].sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
  const results = await Promise.all(
    ordered.map(async tab => {
      if (tab.id === undefined) return null;
      if (tab.url && !isWechatMpHost(tab.url)) return null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const reply: unknown = await Promise.race([
          browser.tabs.sendMessage(tab.id, { type: 'WECHAT_EDITOR_CONTEXT' }),
          new Promise<null>(resolve => {
            timer = setTimeout(() => resolve(null), 800);
          }),
        ]);
        if (
          reply &&
          typeof reply === 'object' &&
          'isWechatEditor' in reply &&
          reply.isWechatEditor === true &&
          'url' in reply &&
          typeof reply.url === 'string' &&
          isWechatMpHost(reply.url) &&
          !isWechatNonEditorUrl(reply.url)
        ) {
          const pageTitle = 'pageTitle' in reply && typeof reply.pageTitle === 'string' ? reply.pageTitle : '微信公众号图文编辑页';
          const currentDraftTitle = 'currentDraftTitle' in reply && typeof reply.currentDraftTitle === 'string' ? reply.currentDraftTitle : '';
          return { tabId: tab.id, url: reply.url, pageTitle, currentDraftTitle } satisfies WechatEditorTab;
        }
      } catch {
        // Fall through to scripting probe below.
      } finally {
        clearTimeout(timer);
      }

      const canScriptProbe = Boolean(browser.scripting?.executeScript) && (Boolean(tab.active) || Boolean(tab.url && isWechatMpHost(tab.url)));
      if (canScriptProbe) {
        try {
          const exec = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: probeWechatEditorInPage });
          const reply = exec[0]?.result as { isWechatEditor?: boolean; url?: string; pageTitle?: string; currentDraftTitle?: string } | undefined;
          if (reply?.isWechatEditor && reply.url && isWechatMpHost(reply.url) && !isWechatNonEditorUrl(reply.url)) {
            return {
              tabId: tab.id,
              url: reply.url,
              pageTitle: reply.pageTitle || '微信公众号图文编辑页',
              currentDraftTitle: reply.currentDraftTitle || '',
            } satisfies WechatEditorTab;
          }
        } catch {
          // Ignore if host/activeTab permission is not granted for this tab.
        }
      }
      return null;
    }),
  );
  return results.filter((item): item is WechatEditorTab => item !== null);
}

export async function findWechatEditorTabs(): Promise<WechatEditorTab[]> {
  const currentTabs = await browser.tabs.query({ currentWindow: true });
  const foundInCurrent = await probeWechatTabs(currentTabs);
  if (foundInCurrent.length) return foundInCurrent;

  const allTabs = await browser.tabs.query({});
  const seen = new Set(currentTabs.map(t => t.id));
  const otherTabs = allTabs.filter(t => t.id !== undefined && !seen.has(t.id));
  return otherTabs.length ? probeWechatTabs(otherTabs) : [];
}

export async function fillWechatEditorTab(
  tabId: number,
  markdown: string,
  theme: WechatTheme = 'wechat-green',
): Promise<WechatFillResult & { copiedFallback: boolean }> {
  const payload = parseWechatDraft(markdown, theme);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: WechatFillResult | null = null;
  let transportError = '';

  try {
    const response: unknown = await Promise.race([
      browser.tabs.sendMessage(tabId, { type: 'FILL_WECHAT_EDITOR', payload }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('页面通信超时')), 8000);
      }),
    ]);
    if (response && typeof response === 'object' && 'ok' in response) {
      result = response as WechatFillResult;
    } else {
      transportError = '页面脚本未返回有效响应';
    }
  } catch (err) {
    transportError = err instanceof Error ? err.message : '页面脚本未连接';
    result = null;
  } finally {
    clearTimeout(timer);
  }

  // Fallback: directly inject into the WeChat editor tab via scripting.executeScript (works even if tab wasn't refreshed).
  if ((!result || !result.ok) && browser.scripting?.executeScript) {
    try {
      const exec = await browser.scripting.executeScript({
        target: { tabId },
        func: fillWechatEditorInPage,
        args: [payload],
      });
      const injected = exec[0]?.result as WechatFillResult | undefined;
      if (injected && typeof injected === 'object' && 'ok' in injected) {
        result = injected;
      }
    } catch (err) {
      if (!transportError) transportError = err instanceof Error ? err.message : '脚本注入失败';
    }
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
      ...(result?.warnings ?? [`未能连接到公众号编辑页（${transportError || '请先按 F5 刷新公众号编辑页'}），请确认处于「写新图文」界面。`]),
      ...(copiedFallback ? ['已将排版好的富文本复制到剪贴板，请直接按 Ctrl+V 粘贴。'] : []),
    ],
  };
}
