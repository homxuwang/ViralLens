import { browser } from 'wxt/browser';
import { toWechatHtml, type ResolvedWechatTheme, type WechatTheme } from './export';
import { WECHAT_THEME_CATALOG, WECHAT_THEME_MAP } from './wechat-themes';
import { appendDebugLog } from './debug-log';

export { WECHAT_THEME_CATALOG, WECHAT_THEME_MAP };

export interface WechatPublishPayload {
  title: string;
  titleTruncated: boolean;
  author: string;
  digest: string;
  bodyMarkdown: string;
  bodyHtml: string;
  bodyText: string;
  images: string[];
  coverUrl: string;
  insertedImages: number;
  strippedMetaNotes: boolean;
  resolvedTheme?: ResolvedWechatTheme;
  resolvedThemeLabel?: string;
  resolvedThemeReason?: string;
  formatterEngine?: 'wenyan' | 'fallback';
}

export interface WechatDraftOptions {
  author?: string;
  images?: string[];
  coverUrl?: string;
  stripAuxNotes?: boolean;
  footnoteLinks?: boolean;
  macCodeBlock?: boolean;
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
  filledAuthor: boolean;
  filledDigest: boolean;
  filledBody: boolean;
  filledCover?: boolean;
  method: 'jsapi' | 'paste' | 'dom' | 'none';
  warnings: string[];
}

export const WECHAT_THEME_LABELS: Record<WechatTheme, string> = Object.fromEntries(
  WECHAT_THEME_CATALOG.map(item => [item.id, item.label]),
) as Record<WechatTheme, string>;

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

function safeHttpImageUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export function extractMarkdownImageUrls(markdown: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const href = safeHttpImageUrl(match[1] ?? '');
    if (href && !seen.has(href)) {
      seen.add(href);
      urls.push(href);
    }
  }
  return urls;
}

export function injectImagesIntoMarkdown(markdown: string, extraImages: string[]): { markdown: string; insertedCount: number } {
  const existing = new Set(extractMarkdownImageUrls(markdown));
  // If the draft already has positioned images (e.g., placed by Vision AI or user), respect that exact layout.
  if (existing.size > 0) return { markdown, insertedCount: 0 };
  const candidates = extraImages
    .map(url => safeHttpImageUrl(url))
    .filter((url): url is string => Boolean(url))
    .filter((url, idx, arr) => arr.indexOf(url) === idx)
    .slice(0, 6);

  if (!candidates.length) return { markdown, insertedCount: 0 };

  const blocks = markdown.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter(b => b.trim());
  if (!blocks.length) {
    return {
      markdown: candidates.map((url, idx) => `![插图 ${idx + 1}](${url})`).join('\n\n'),
      insertedCount: candidates.length,
    };
  }

  // Place the lead image (e.g., Xiaohongshu first image) right after the opening paragraph so readers see it immediately.
  const leadInsertAt = blocks.length > 1 && /^#{1,4}\s+/.test(blocks[0]!.trim()) ? 1 : 0;
  const remaining = candidates.slice(1);
  const out: string[] = [];
  let remainingIdx = 0;
  const tailCount = Math.max(1, blocks.length - 1 - leadInsertAt);
  const step = remaining.length ? Math.max(1, Math.floor(tailCount / (remaining.length + 1))) : 1;

  for (let i = 0; i < blocks.length; i++) {
    out.push(blocks[i]!);
    if (i === leadInsertAt) {
      out.push(`![插图 1](${candidates[0]!})`);
      continue;
    }
    if (i > leadInsertAt && remainingIdx < remaining.length) {
      const offset = i - leadInsertAt;
      if (offset % step === 0 || i === blocks.length - 1) {
        out.push(`![插图 ${remainingIdx + 2}](${remaining[remainingIdx]!})`);
        remainingIdx++;
      }
    }
  }
  while (remainingIdx < remaining.length) {
    out.push(`![插图 ${remainingIdx + 2}](${remaining[remainingIdx]!})`);
    remainingIdx++;
  }

  return { markdown: out.join('\n\n'), insertedCount: candidates.length };
}

const EDITORIAL_META_RE = /^(?:(?:>|#{1,4}|[-*+]|\d+[.)、])\s*)*(?:[*_`【[（(]\s*)*(?:封面文案|配图建议|插图建议|封面图建议|封面建议|配图与封面建议|封面与配图建议|配图说明|配图提示|图片建议|封面设计建议|话题标签|推荐标签)(?:\s*[*_`】\]）)])*\s*(?:[:：]|$)/;

function stripTrailingAuxNotes(lines: string[]): { lines: string[]; stripped: boolean } {
  const result: string[] = [];
  let skipping = false;
  let stripped = false;
  const nextHeadingRe = /^#{1,4}\s+/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (EDITORIAL_META_RE.test(trimmed)) {
      skipping = true;
      stripped = true;
      continue;
    }
    if (skipping) {
      if (!trimmed) {
        continue;
      }
      // Resume only if a genuine non-meta markdown heading begins a new article section.
      if (nextHeadingRe.test(trimmed) && !EDITORIAL_META_RE.test(trimmed)) {
        skipping = false;
        result.push(line);
      }
      continue;
    }
    result.push(line);
  }

  // Clean up any dangling separator lines (--- / ***) left at the bottom after stripping meta notes.
  while (result.length > 0) {
    const tail = (result[result.length - 1] ?? '').trim();
    if (!tail || /^(?:-{3,}|\*{3,}|_{3,})$/.test(tail)) {
      if (stripped || !tail) {
        result.pop();
        continue;
      }
    }
    break;
  }

  return { lines: result, stripped };
}

export function stripWechatEditorialNotes(markdown: string): { markdown: string; stripped: boolean } {
  const { lines, stripped } = stripTrailingAuxNotes(markdown.replace(/\r\n?/g, '\n').split('\n'));
  return { markdown: lines.join('\n').trim(), stripped };
}

export function parseWechatDraft(
  markdown: string,
  theme: WechatTheme = 'wechat-green',
  options: WechatDraftOptions = {},
): WechatPublishPayload {
  const rawLines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  let digest = '';
  const bodyLines: string[] = [];
  let titleConsumed = false;
  let digestConsumed = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i] ?? '';
    const trimmed = line.trim();

    if (!titleConsumed && trimmed) {
      const explicitTitle = trimmed.match(/^(?:\*\*|#+)?\s*(?:标题|文章标题)(?:\*\*)?\s*[:：]\s*(.+)$/);
      if (explicitTitle?.[1]) {
        title = cleanLine(explicitTitle[1]);
        titleConsumed = true;
        continue;
      }
      if (/^#{1,2}\s+/.test(trimmed) && bodyLines.length === 0) {
        title = cleanLine(trimmed);
        titleConsumed = true;
        continue;
      }
      if (bodyLines.length === 0 && !/^(?:>|[-*+]\s|\d+\.\s|!\[|```)/.test(trimmed) && trimmed.length <= 72) {
        title = cleanLine(trimmed);
        titleConsumed = true;
        continue;
      }
    }

    if (!digestConsumed && i < 12 && trimmed) {
      const explicitDigest = trimmed.match(/^(?:>\s*)?(?:\*\*|#+)?\s*(?:摘要|导语摘要|文章摘要)(?:\*\*)?\s*[:：]\s*(.+)$/);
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

  const auxResult = options.stripAuxNotes === false
    ? { lines: bodyLines, stripped: false }
    : stripTrailingAuxNotes(bodyLines);

  const titleTruncated = title.length > 64;
  const safeTitle = titleTruncated ? title.slice(0, 64) : title;
  const safeAuthor = (options.author ?? '').trim().slice(0, 8);
  const safeDigest = digest.length > 120 ? digest.slice(0, 120) : digest;

  let bodyMarkdown = auxResult.lines.join('\n').trim() || markdown.trim();
  let insertedImages = 0;
  if (options.images?.length) {
    const injected = injectImagesIntoMarkdown(bodyMarkdown, options.images);
    bodyMarkdown = injected.markdown;
    insertedImages = injected.insertedCount;
  }

  const images = extractMarkdownImageUrls(bodyMarkdown);
  const coverUrl = safeHttpImageUrl(options.coverUrl ?? '') ?? images[0] ?? '';
  const bodyHtml = toWechatHtml(bodyMarkdown, theme);
  const bodyText = bodyMarkdown.replace(/^#{1,4}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').trim();

  return {
    title: safeTitle,
    titleTruncated,
    author: safeAuthor,
    digest: safeDigest,
    bodyMarkdown,
    bodyHtml,
    bodyText,
    images,
    coverUrl,
    insertedImages,
    strippedMetaNotes: auxResult.stripped,
  };
}

export async function prepareWechatDraft(
  markdown: string,
  theme: WechatTheme = 'auto',
  options: WechatDraftOptions = {},
): Promise<WechatPublishPayload> {
  const base = parseWechatDraft(markdown, theme, options);
  const { renderWechatArticleHtml } = await import('./wechat-formatter');
  const rendered = await renderWechatArticleHtml(base.bodyMarkdown, {
    theme,
    footnoteLinks: options.footnoteLinks ?? true,
    macCodeBlock: options.macCodeBlock ?? true,
  });
  return {
    ...base,
    bodyHtml: rendered.html,
    resolvedTheme: rendered.resolvedTheme,
    resolvedThemeLabel: rendered.resolvedThemeLabel,
    resolvedThemeReason: rendered.resolvedThemeReason,
    formatterEngine: rendered.engine,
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

function isEditableElement(el: HTMLElement): boolean {
  return el.isContentEditable || el.getAttribute('contenteditable') === 'true';
}

function getOwnHint(el: Element): string {
  return `${el.id} ${el.className?.toString() ?? ''} ${el.getAttribute('name') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''} ${el.getAttribute('aria-label') ?? ''}`;
}

function getTightContainerContext(el: Element): { text: string; attrs: string } {
  let node: Element | null = el;
  let text = '';
  let attrs = getOwnHint(el);
  for (let depth = 0; depth < 3 && node?.parentElement; depth++) {
    const parent: HTMLElement = node.parentElement;
    if (parent.tagName === 'BODY' || parent.tagName === 'HTML') break;
    const editableCount = parent.querySelectorAll('[contenteditable="true"]').length;
    if (editableCount > 1) break;
    const parentText = (parent.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (parentText.length > 260) break;
    text += ` ${parentText}`;
    attrs += ` ${parent.id} ${parent.className?.toString() ?? ''}`;
    node = parent;
  }
  return { text, attrs };
}

function findAnchorElement(doc: Document, pattern: RegExp): HTMLElement | null {
  const all = Array.from(doc.querySelectorAll<HTMLElement>('span, div, p, label, input, textarea'));
  let best: HTMLElement | null = null;
  let bestLen = Infinity;
  for (const el of all) {
    const ph = `${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
    if (pattern.test(ph)) return el;
    const txt = (el.textContent ?? '').trim();
    if (txt && txt.length < 40 && pattern.test(txt) && txt.length < bestLen) {
      best = el;
      bestLen = txt.length;
    }
  }
  return best;
}

function safeRect(el: Element | null): { top: number; bottom: number; height: number } {
  if (!el || typeof el.getBoundingClientRect !== 'function') return { top: 0, bottom: 0, height: 0 };
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, height: r.height };
}

function isTitleLikeEditable(el: HTMLElement): boolean {
  if (isSearchInput(el)) return false;
  const own = getOwnHint(el);
  if (/请在这里输入标题|输入标题|\btitle\b|title_input|appmsg_title/i.test(own)) return true;
  const ctx = getTightContainerContext(el);
  if (/从这里开始写正文/.test(ctx.text)) return false;
  return /请在这里输入标题|输入标题|\b0\s*\/\s*64\b/.test(ctx.text) || /title_area|title_input|appmsg_title|js_title/i.test(ctx.attrs);
}

function isAuthorLikeEditable(el: HTMLElement): boolean {
  if (isSearchInput(el)) return false;
  const own = getOwnHint(el);
  if (/请输入作者|输入作者|\bauthor\b|author_input|appmsg_author/i.test(own)) return true;
  const ctx = getTightContainerContext(el);
  if (/从这里开始写正文/.test(ctx.text)) return false;
  return /请输入作者|输入作者|\b0\s*\/\s*8\b/.test(ctx.text) || /author_area|author_input|appmsg_author|js_author/i.test(ctx.attrs);
}

function findWechatTitleInput(doc: Document): HTMLElement | null {
  const inputs = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder="请在这里输入标题"], input[placeholder="请在这里输入标题"], textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
  ));
  const foundInput = inputs.find(el => !isSearchInput(el));
  if (foundInput) return foundInput;

  const editables = Array.from(doc.querySelectorAll<HTMLElement>('[contenteditable="true"]')).filter(el => !isSearchInput(el));
  const matched = editables.find(el => isTitleLikeEditable(el));
  if (matched) return matched;

  // Geometry fallback: if an editable sits strictly above the "请输入作者" anchor, it is the title box.
  const authorAnchor = findAnchorElement(doc, /请输入作者/);
  const authorRect = safeRect(authorAnchor);
  if (authorRect.height > 0 && authorRect.top > 0) {
    const aboveAuthor = editables.find(el => {
      const r = safeRect(el);
      return r.height > 0 && r.bottom <= authorRect.top + 8;
    });
    if (aboveAuthor) return aboveAuthor;
  }
  return null;
}

function findWechatAuthorInput(doc: Document, titleEl: HTMLElement | null): HTMLElement | null {
  const inputs = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#author, input#author, textarea#author, input[placeholder="请输入作者"], textarea[placeholder="请输入作者"], input[placeholder*="输入作者"], textarea[placeholder*="输入作者"]',
  ));
  const foundInput = inputs.find(el => el !== titleEl && !isSearchInput(el));
  if (foundInput) return foundInput;

  const editables = Array.from(doc.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .filter(el => el !== titleEl && !isSearchInput(el));
  return editables.find(el => isAuthorLikeEditable(el)) ?? null;
}

function findWechatDigestInput(doc: Document): HTMLInputElement | HTMLTextAreaElement | null {
  const candidates = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="选填，不填写则默认抓取正文"], textarea[placeholder*="选填，摘要"], textarea[placeholder*="请输入摘要"]',
  ));
  return candidates.find(el => !isSearchInput(el)) ?? null;
}

function findWechatBodyEditor(doc: Document, titleEl?: HTMLElement | null, authorEl?: HTMLElement | null): HTMLElement | null {
  const resolvedTitle = titleEl === undefined ? findWechatTitleInput(doc) : titleEl;
  const resolvedAuthor = authorEl === undefined ? findWechatAuthorInput(doc, resolvedTitle) : authorEl;
  const authorAnchor = findAnchorElement(doc, /请输入作者/);
  const bodyAnchor = findAnchorElement(doc, /从这里开始写正文/);
  const authorRect = safeRect(resolvedAuthor ?? authorAnchor);
  const titleRect = safeRect(resolvedTitle);
  const bodyAnchorRect = safeRect(bodyAnchor);

  const candidates: { el: HTMLElement; fromFrame: boolean; idx: number }[] = [];
  const seen = new Set<HTMLElement>();
  const add = (el: HTMLElement | null, fromFrame = false) => {
    if (!el || seen.has(el) || !isEditableElement(el)) return;
    seen.add(el);
    candidates.push({ el, fromFrame, idx: candidates.length });
  };

  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(
    '#js_pm_editor_area [contenteditable="true"], #edui1_contentplaceholder [contenteditable="true"], .edui-body-container[contenteditable="true"], .edui-editor-iframeholder [contenteditable="true"], .ProseMirror[contenteditable="true"], [data-testid="editor"] [contenteditable="true"], [contenteditable="true"]',
  ))) {
    add(el, false);
  }

  // Classic UEditor or iframe-hosted WeChat editor.
  const iframes = Array.from(doc.querySelectorAll<HTMLIFrameElement>(
    'iframe#ueditor_0, iframe[id^="ueditor_"], .edui-editor-iframeholder iframe, #edui1_iframeholder iframe, iframe',
  ));
  for (const frame of iframes) {
    try {
      const frameDoc = frame.contentDocument;
      if (!frameDoc) continue;
      if (frameDoc.body && isEditableElement(frameDoc.body)) add(frameDoc.body, true);
      for (const nested of Array.from(frameDoc.querySelectorAll<HTMLElement>('.ProseMirror[contenteditable="true"], [contenteditable="true"]'))) {
        add(nested, true);
      }
    } catch {
      // Ignore cross-origin iframes.
    }
  }

  let best: { el: HTMLElement; score: number } | null = null;
  for (const { el, fromFrame, idx } of candidates) {
    if (el === resolvedTitle || el === resolvedAuthor) continue;
    if (resolvedTitle && (el.contains(resolvedTitle) || resolvedTitle.contains(el))) continue;
    if (resolvedAuthor && (el.contains(resolvedAuthor) || resolvedAuthor.contains(el))) continue;
    if (isSearchInput(el) || isTitleLikeEditable(el) || isAuthorLikeEditable(el)) continue;

    const r = fromFrame ? { top: 0, bottom: 0, height: 0 } : safeRect(el);
    if (!fromFrame && authorRect.height > 0 && authorRect.top > 0 && r.height > 0 && r.bottom <= authorRect.top + 4) {
      continue;
    }
    if (!fromFrame && titleRect.height > 0 && titleRect.bottom > 0 && r.height > 0 && r.top < titleRect.bottom - 4) {
      continue;
    }

    let score = idx;
    if (fromFrame || el.closest('#js_pm_editor_area, #edui1_contentplaceholder, .edui-body-container, .edui-editor-iframeholder')) {
      score += 140;
    }
    const ownHint = `${getOwnHint(el)} ${el.textContent?.slice(0, 30) ?? ''}`;
    const ctx = fromFrame ? { text: '', attrs: '' } : getTightContainerContext(el);
    if (/从这里开始写正文|写正文|正文内容/.test(`${ownHint} ${ctx.text}`)) {
      score += 120;
    }
    if (bodyAnchor && !fromFrame) {
      if (el.contains(bodyAnchor) || bodyAnchor.parentElement?.contains(el)) score += 100;
      else if (bodyAnchorRect.height > 0 && r.height > 0 && Math.abs(r.top - bodyAnchorRect.top) < 100) score += 80;
    }
    if (!fromFrame && authorRect.height > 0 && r.height > 0 && r.top >= authorRect.top) {
      score += 60;
    }
    if (el.classList.contains('ProseMirror') || /edui|editor|rich_media|pm_editor/i.test(`${el.className} ${ctx.attrs}`)) {
      score += 30;
    }

    if (!best || score > best.score) {
      best = { el, score };
    }
  }

  return best?.el ?? null;
}

function readPlainText(el: HTMLElement | null): string {
  if (!el) return '';
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    return (el as HTMLInputElement | HTMLTextAreaElement).value.trim();
  }
  return el.textContent?.trim() ?? '';
}

function writePlainFieldElement(el: HTMLElement, value: string): boolean {
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    return setFieldValue(el as HTMLInputElement | HTMLTextAreaElement, value);
  }
  const targetDoc = el.ownerDocument;
  const targetWin = targetDoc.defaultView;
  el.focus();
  try {
    const sel = targetWin?.getSelection();
    if (sel) {
      const range = targetDoc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (typeof targetDoc.execCommand === 'function') {
      targetDoc.execCommand('insertText', false, value);
    }
  } catch {
    // Fall back to direct textContent assignment below.
  }
  if ((el.textContent ?? '').trim() !== value) {
    el.textContent = value;
    const evt = targetWin && typeof targetWin.InputEvent === 'function'
      ? new targetWin.InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })
      : new Event('input', { bubbles: true });
    el.dispatchEvent(evt);
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
  return (el.textContent ?? '').trim() === value;
}

function firstPlainTextSnippet(bodyText: string): string {
  const firstLine = bodyText
    .split('\n')
    .map(line => line.replace(/^[\s>*#\-+]+|^\d+\.\s+/, '').replace(/[`*_~]/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim())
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
  const authorEl = findWechatAuthorInput(doc, titleEl);
  const bodyEl = findWechatBodyEditor(doc, titleEl, authorEl);
  const urlMatches = isWechatEditorUrl(url);
  const isEditor = Boolean(bodyEl) || (urlMatches && Boolean(titleEl));
  return {
    isWechatEditor: isEditor,
    url,
    pageTitle: doc.title || '微信公众号图文编辑页',
    currentDraftTitle: readPlainText(titleEl),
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
      filledAuthor: false,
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
      filledAuthor: false,
      filledDigest: false,
      filledBody: false,
      method: 'none',
      warnings: ['当前标签页不是公众号图文编辑页（可能是草稿箱列表页），请切换到「写新图文」编辑页后重试。'],
    };
  }

  const titleEl = findWechatTitleInput(doc);
  const authorEl = findWechatAuthorInput(doc, titleEl);
  const editor = findWechatBodyEditor(doc, titleEl, authorEl);
  if (!editor && !titleEl) {
    return {
      ok: false,
      filledTitle: false,
      filledAuthor: false,
      filledDigest: false,
      filledBody: false,
      method: 'none',
      warnings: ['未定位到公众号图文编辑器的标题框或正文区，请确认该标签页已进入「写新图文」编辑页并刷新。'],
    };
  }

  let filledTitle = false;
  if (titleEl && payload.title) {
    filledTitle = writePlainFieldElement(titleEl, payload.title);
  } else if (payload.title) {
    warnings.push('未定位到公众号标题输入框，请手动粘贴标题。');
  }

  let filledAuthor = false;
  if (authorEl && payload.author) {
    filledAuthor = writePlainFieldElement(authorEl, payload.author);
  }

  let filledDigest = false;
  if (payload.digest) {
    const digestEl = findWechatDigestInput(doc);
    if (digestEl) filledDigest = setFieldValue(digestEl, payload.digest);
  }

  let filledBody = false;
  let method: WechatFillResult['method'] = 'none';
  if (editor && editor !== titleEl && editor !== authorEl) {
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
    warnings.push('未定位到公众号正文编辑器（已安全跳过避免误填标题栏），已将带排版富文本复制到剪贴板，请点击正文区按 Ctrl+V 粘贴。');
  }

  return {
    ok: filledTitle || filledBody,
    filledTitle,
    filledAuthor,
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
    const titleInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '#title, textarea#title, input#title, textarea[placeholder*="输入标题"], input[placeholder*="输入标题"]',
    )).find(el => !isSearch(el)) ?? null;
    const hasEditable = Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).some(el => !isSearch(el));
    const urlIsEdit = parsed.pathname.startsWith('/cgi-bin/appmsg') && (/appmsg_edit/i.test(t) || action === 'edit' || action === 'create');
    return {
      isWechatEditor: hasEditable || (urlIsEdit && Boolean(titleInput)),
      url,
      pageTitle: document.title || '微信公众号图文编辑页',
      currentDraftTitle: titleInput?.value?.trim() ?? '',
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
      return { ok: false, filledTitle: false, filledAuthor: false, filledDigest: false, filledBody: false, method: 'none', warnings: ['当前标签页不是公众号图文编辑页，请切换到「写新图文」编辑页后重试。'] };
    }
  } catch {
    return { ok: false, filledTitle: false, filledAuthor: false, filledDigest: false, filledBody: false, method: 'none', warnings: ['无法识别当前页面地址。'] };
  }

  const isSearch = (el: Element) => {
    if (el.getAttribute('type') === 'search' || el.getAttribute('role') === 'searchbox') return true;
    if (/搜索|search|查找|关键词/i.test(el.getAttribute('placeholder') ?? '')) return true;
    return Boolean(el.closest('.weui-desktop-search, [class*="search" i], [role="search"]'));
  };
  const ownHint = (el: Element) => `${el.id} ${el.className?.toString() ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
  const tightCtx = (el: Element) => {
    let node: Element | null = el;
    let text = '';
    let attrs = ownHint(el);
    for (let depth = 0; depth < 3 && node?.parentElement; depth++) {
      const parent: HTMLElement = node.parentElement;
      if (parent.tagName === 'BODY' || parent.tagName === 'HTML') break;
      if (parent.querySelectorAll('[contenteditable="true"]').length > 1) break;
      const t = (parent.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t.length > 260) break;
      text += ` ${t}`;
      attrs += ` ${parent.id} ${parent.className?.toString() ?? ''}`;
      node = parent;
    }
    return { text, attrs };
  };
  const findAnchor = (re: RegExp) => {
    let best: HTMLElement | null = null;
    let bestLen = Infinity;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('span, div, p, label, input, textarea'))) {
      const ph = `${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
      if (re.test(ph)) return el;
      const txt = (el.textContent ?? '').trim();
      if (txt && txt.length < 40 && re.test(txt) && txt.length < bestLen) { best = el; bestLen = txt.length; }
    }
    return best;
  };
  const rectOf = (el: Element | null) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return { top: 0, bottom: 0, height: 0 };
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, height: r.height };
  };
  const isTitleLike = (el: HTMLElement) => {
    if (isSearch(el)) return false;
    if (/请在这里输入标题|输入标题|\btitle\b|title_input|appmsg_title/i.test(ownHint(el))) return true;
    const ctx = tightCtx(el);
    if (/从这里开始写正文/.test(ctx.text)) return false;
    return /请在这里输入标题|输入标题|\b0\s*\/\s*64\b/.test(ctx.text) || /title_area|title_input|appmsg_title|js_title/i.test(ctx.attrs);
  };
  const isAuthorLike = (el: HTMLElement) => {
    if (isSearch(el)) return false;
    if (/请输入作者|输入作者|\bauthor\b|author_input|appmsg_author/i.test(ownHint(el))) return true;
    const ctx = tightCtx(el);
    if (/从这里开始写正文/.test(ctx.text)) return false;
    return /请输入作者|输入作者|\b0\s*\/\s*8\b/.test(ctx.text) || /author_area|author_input|appmsg_author|js_author/i.test(ctx.attrs);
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
  const writePlain = (el: HTMLElement, value: string) => {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return setVal(el as HTMLInputElement | HTMLTextAreaElement, value);
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof document.execCommand === 'function') document.execCommand('insertText', false, value);
    } catch { /* fallback */ }
    if ((el.textContent ?? '').trim() !== value) {
      el.textContent = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return (el.textContent ?? '').trim() === value;
  };

  const authorAnchor = findAnchor(/请输入作者/);
  const bodyAnchor = findAnchor(/从这里开始写正文/);
  const authorAnchorRect = rectOf(authorAnchor);
  const bodyAnchorRect = rectOf(bodyAnchor);

  const editables = Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).filter(el => !isSearch(el));
  const titleInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
  )).find(el => !isSearch(el)) ?? null;
  const titleEl: HTMLElement | null = titleInput
    ?? editables.find(el => isTitleLike(el))
    ?? (authorAnchorRect.height > 0 && authorAnchorRect.top > 0
      ? (editables.find(el => { const r = rectOf(el); return r.height > 0 && r.bottom <= authorAnchorRect.top + 8; }) ?? null)
      : null);

  const authorInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#author, input#author, textarea#author, input[placeholder*="输入作者"], textarea[placeholder*="输入作者"]',
  )).find(el => el !== titleEl && !isSearch(el)) ?? null;
  const authorEl: HTMLElement | null = authorInput ?? (editables.find(el => el !== titleEl && isAuthorLike(el)) ?? null);

  const authorRect = rectOf(authorEl ?? authorAnchor);
  const titleRect = rectOf(titleEl);
  const bodyCandidates: { el: HTMLElement; fromFrame: boolean; idx: number }[] = [];
  const seen = new Set<HTMLElement>();
  const addBody = (el: HTMLElement | null, fromFrame = false) => {
    if (!el || seen.has(el) || !(el.isContentEditable || el.getAttribute('contenteditable') === 'true')) return;
    seen.add(el);
    bodyCandidates.push({ el, fromFrame, idx: bodyCandidates.length });
  };
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(
    '#js_pm_editor_area [contenteditable="true"], #edui1_contentplaceholder [contenteditable="true"], .edui-body-container[contenteditable="true"], .ProseMirror[contenteditable="true"], [contenteditable="true"]',
  ))) {
    addBody(el, false);
  }
  for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))) {
    try {
      const fd = frame.contentDocument;
      if (!fd) continue;
      if (fd.body && (fd.body.isContentEditable || fd.body.getAttribute('contenteditable') === 'true')) addBody(fd.body, true);
      for (const n of Array.from(fd.querySelectorAll<HTMLElement>('.ProseMirror[contenteditable="true"], [contenteditable="true"]'))) addBody(n, true);
    } catch { /* ignore */ }
  }

  let bestBody: { el: HTMLElement; score: number } | null = null;
  for (const { el, fromFrame, idx } of bodyCandidates) {
    if (el === titleEl || el === authorEl) continue;
    if (titleEl && (el.contains(titleEl) || titleEl.contains(el))) continue;
    if (authorEl && (el.contains(authorEl) || authorEl.contains(el))) continue;
    if (isSearch(el) || isTitleLike(el) || isAuthorLike(el)) continue;
    const r = fromFrame ? { top: 0, bottom: 0, height: 0 } : rectOf(el);
    if (!fromFrame && authorRect.height > 0 && authorRect.top > 0 && r.height > 0 && r.bottom <= authorRect.top + 4) continue;
    if (!fromFrame && titleRect.height > 0 && titleRect.bottom > 0 && r.height > 0 && r.top < titleRect.bottom - 4) continue;

    let score = idx;
    if (fromFrame || el.closest('#js_pm_editor_area, #edui1_contentplaceholder, .edui-body-container, .edui-editor-iframeholder')) score += 140;
    const ctx = fromFrame ? { text: '', attrs: '' } : tightCtx(el);
    if (/从这里开始写正文|写正文|正文内容/.test(`${ownHint(el)} ${ctx.text}`)) score += 120;
    if (bodyAnchor && !fromFrame) {
      if (el.contains(bodyAnchor) || bodyAnchor.parentElement?.contains(el)) score += 100;
      else if (bodyAnchorRect.height > 0 && r.height > 0 && Math.abs(r.top - bodyAnchorRect.top) < 100) score += 80;
    }
    if (!fromFrame && authorRect.height > 0 && r.height > 0 && r.top >= authorRect.top) score += 60;
    if (el.classList.contains('ProseMirror') || /edui|editor|rich_media|pm_editor/i.test(`${el.className} ${ctx.attrs}`)) score += 30;
    if (!bestBody || score > bestBody.score) bestBody = { el, score };
  }
  const editor = bestBody?.el ?? null;

  if (!editor && !titleEl) {
    const stats = `textarea:${document.querySelectorAll('textarea').length}, editable:${document.querySelectorAll('[contenteditable="true"]').length}, iframe:${document.querySelectorAll('iframe').length}`;
    return { ok: false, filledTitle: false, filledAuthor: false, filledDigest: false, filledBody: false, method: 'none', warnings: [`未在公众号编辑页中找到标题框或正文区（${stats}），请先点击一次正文区后重试。`] };
  }

  let filledTitle = false;
  if (titleEl && payload.title) filledTitle = writePlain(titleEl, payload.title);

  let filledAuthor = false;
  if (authorEl && payload.author) filledAuthor = writePlain(authorEl, payload.author);

  let filledDigest = false;
  if (payload.digest) {
    const digestEl = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="选填，不填写则默认抓取正文"], textarea[placeholder*="选填，摘要"], textarea[placeholder*="请输入摘要"]',
    )).find(el => !isSearch(el));
    if (digestEl) filledDigest = setVal(digestEl, payload.digest);
  }

  let filledBody = false;
  let method: WechatFillResult['method'] = 'none';
  if (editor && editor !== titleEl && editor !== authorEl) {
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
      } catch { /* ignore */ }
    };
    selectAll();
    const firstLine = payload.bodyText
      .split('\n')
      .map(line => line.replace(/^[\s>*#\-+]+|^\d+\.\s+/, '').replace(/[`*_~]/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim())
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
    warnings.push('未定位到公众号正文编辑器（已安全跳过避免误填标题栏），已将带排版富文本复制到剪贴板，请点击正文区按 Ctrl+V 粘贴。');
  }

  return { ok: filledTitle || filledBody, filledTitle, filledAuthor, filledDigest, filledBody, method, warnings };
}

export async function copyWechatRichText(
  markdown: string,
  theme: WechatTheme = 'auto',
  options: WechatDraftOptions = {},
): Promise<WechatPublishPayload> {
  const payload = await prepareWechatDraft(markdown, theme, options);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([payload.bodyHtml], { type: 'text/html' }),
          'text/plain': new Blob([payload.bodyText], { type: 'text/plain' }),
        }),
      ]);
      return payload;
    } catch {
      // Fall back to plain text clipboard copy.
    }
  }
  await navigator.clipboard.writeText(`${payload.title}\n\n${payload.bodyText}`);
  return payload;
}

async function probeWechatTabs(tabs: { id?: number; active?: boolean; url?: string; windowId?: number }[]): Promise<WechatEditorTab[]> {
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

// Self-contained MAIN-world script invoking WeChat's official window.__MP_Editor_JSAPI__
// Doc: https://developers.weixin.qq.com/doc/subscription/guide/product/mp_editor_jsapi.html
async function fillWechatEditorViaJsApiInMainWorld(payload: WechatPublishPayload): Promise<WechatFillResult | null> {
  try {
    const parsed = new URL(location.href);
    const t = parsed.searchParams.get('t') ?? '';
    const action = parsed.searchParams.get('action') ?? '';
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'mp.weixin.qq.com' ||
      parsed.pathname.startsWith('/s') ||
      parsed.pathname.startsWith('/cgi-bin/home') ||
      parsed.pathname.startsWith('/cgi-bin/appmsgpublish') ||
      /list/i.test(action) ||
      /list/i.test(t)
    ) {
      return null;
    }
  } catch {
    return null;
  }

  type MpJsApi = {
    invoke?: (req: {
      apiName: string;
      apiParam?: Record<string, unknown>;
      sucCb?: (res: unknown) => void;
      errCb?: (err: unknown) => void;
    }) => void;
  };
  const jsapi = (window as unknown as { __MP_Editor_JSAPI__?: MpJsApi }).__MP_Editor_JSAPI__;
  if (!jsapi || typeof jsapi.invoke !== 'function') return null;

  const invokeApi = <T,>(apiName: string, apiParam?: Record<string, unknown>, timeoutMs = 4500) =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${apiName} 超时`)), timeoutMs);
      try {
        jsapi.invoke!({
          apiName,
          ...(apiParam ? { apiParam } : {}),
          sucCb: (res: unknown) => { clearTimeout(timer); resolve(res as T); },
          errCb: (err: unknown) => { clearTimeout(timer); reject(err instanceof Error ? err : new Error(typeof err === 'string' ? err : `${apiName} 失败`)); },
        });
      } catch (e) {
        clearTimeout(timer);
        reject(e);
      }
    });

  try {
    const ready = await invokeApi<{ isReady?: boolean; isNew?: boolean }>('mp_editor_get_isready', undefined, 3000);
    if (!ready?.isReady || !ready?.isNew) return null;
  } catch {
    return null;
  }

  const warnings: string[] = [];
  if (payload.titleTruncated) warnings.push('标题超过公众号 64 字上限，已自动截取前 64 字。');

  const isSearch = (el: Element) => {
    if (el.getAttribute('type') === 'search' || el.getAttribute('role') === 'searchbox') return true;
    if (/搜索|search|查找|关键词/i.test(el.getAttribute('placeholder') ?? '')) return true;
    return Boolean(el.closest('.weui-desktop-search, [class*="search" i], [role="search"]'));
  };
  const ownHint = (el: Element) => `${el.id} ${el.className?.toString() ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('data-placeholder') ?? ''} ${el.getAttribute('aria-placeholder') ?? ''}`;
  const tightCtx = (el: Element) => {
    let node: Element | null = el;
    let text = '';
    let attrs = ownHint(el);
    for (let depth = 0; depth < 3 && node?.parentElement; depth++) {
      const parent: HTMLElement = node.parentElement;
      if (parent.tagName === 'BODY' || parent.tagName === 'HTML') break;
      if (parent.querySelectorAll('[contenteditable="true"]').length > 1) break;
      const txt = (parent.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (txt.length > 260) break;
      text += ` ${txt}`;
      attrs += ` ${parent.id} ${parent.className?.toString() ?? ''}`;
      node = parent;
    }
    return { text, attrs };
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
  const writePlain = (el: HTMLElement, value: string) => {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return setVal(el as HTMLInputElement | HTMLTextAreaElement, value);
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof document.execCommand === 'function') document.execCommand('insertText', false, value);
    } catch { /* fallback */ }
    if ((el.textContent ?? '').trim() !== value) {
      el.textContent = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return (el.textContent ?? '').trim() === value;
  };

  // Fill Title / Author / Digest cleanly via strict selectors.
  const editables = Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).filter(el => !isSearch(el));
  const titleInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#title, textarea#title, input#title, textarea[placeholder*="输入标题"], input[placeholder*="输入标题"], .title_input textarea, .title_input input',
  )).find(el => !isSearch(el)) ?? null;
  const titleEl: HTMLElement | null = titleInput ?? (editables.find(el => {
    if (/请在这里输入标题|输入标题|\btitle\b|title_input|appmsg_title/i.test(ownHint(el))) return true;
    const ctx = tightCtx(el);
    return !/从这里开始写正文/.test(ctx.text) && (/请在这里输入标题|输入标题|\b0\s*\/\s*64\b/.test(ctx.text) || /title_area|title_input|appmsg_title|js_title/i.test(ctx.attrs));
  }) ?? null);

  const authorInput = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#author, input#author, textarea#author, input[placeholder*="输入作者"], textarea[placeholder*="输入作者"]',
  )).find(el => el !== titleEl && !isSearch(el)) ?? null;
  const authorEl: HTMLElement | null = authorInput ?? (editables.find(el => {
    if (el === titleEl) return false;
    if (/请输入作者|输入作者|\bauthor\b|author_input|appmsg_author/i.test(ownHint(el))) return true;
    const ctx = tightCtx(el);
    return !/从这里开始写正文/.test(ctx.text) && (/请输入作者|输入作者|\b0\s*\/\s*8\b/.test(ctx.text) || /author_area|author_input|appmsg_author|js_author/i.test(ctx.attrs));
  }) ?? null);

  const digestEl = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#js_description, textarea#js_description, textarea[name="digest"], textarea[placeholder*="选填，不填写则默认抓取正文"], textarea[placeholder*="选填，摘要"], textarea[placeholder*="请输入摘要"]',
  )).find(el => !isSearch(el)) ?? null;

  let filledTitle = false;
  if (titleEl && payload.title) filledTitle = writePlain(titleEl, payload.title);

  let filledAuthor = false;
  if (authorEl && payload.author) filledAuthor = writePlain(authorEl, payload.author);

  let filledDigest = false;
  if (digestEl && payload.digest) filledDigest = setVal(digestEl, payload.digest);

  // Set full rich-text body via WeChat's official JSAPI!
  let filledBody = false;
  try {
    await invokeApi('mp_editor_set_content', { content: payload.bodyHtml }, 6000);
    filledBody = true;
  } catch {
    // Let caller fall back to DOM / clipboard if official set_content fails.
    return null;
  }

  // Optionally set cover image via WeChat's official JSAPI when a cover URL is present.
  let filledCover = false;
  if (payload.coverUrl) {
    try {
      await invokeApi('mp_editor_change_cover', { oriImgUrl: payload.coverUrl }, 5000);
      filledCover = true;
    } catch {
      // Non-fatal: external non-mmbiz cover URLs may require manual selection or official Draft API upload.
    }
  }

  return {
    ok: filledTitle || filledBody,
    filledTitle,
    filledAuthor,
    filledDigest,
    filledBody,
    filledCover,
    method: 'jsapi',
    warnings,
  };
}

export async function fillWechatEditorTab(
  tabId: number,
  markdown: string,
  theme: WechatTheme = 'auto',
  options: WechatDraftOptions = {},
): Promise<WechatFillResult & { copiedFallback: boolean; insertedImages: number; strippedMetaNotes: boolean; resolvedThemeLabel?: string }> {
  const payload = await prepareWechatDraft(markdown, theme, options);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: WechatFillResult | null = null;
  let transportError = '';

  // Priority 1: Official WeChat MP Editor JSAPI (window.__MP_Editor_JSAPI__) in MAIN world.
  if (browser.scripting?.executeScript) {
    try {
      const exec = await browser.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: fillWechatEditorViaJsApiInMainWorld,
        args: [payload],
      });
      const jsapiRes = exec?.[0]?.result as WechatFillResult | null | undefined;
      if (jsapiRes && typeof jsapiRes === 'object' && 'ok' in jsapiRes && jsapiRes.ok) {
        result = jsapiRes;
      }
    } catch {
      // Fall through to content script messaging below.
    }
  }

  // Priority 2: Content script DOM / paste fill (supports classic UEditor and fallback environments).
  if (!result || !result.ok) {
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
  }

  // Priority 3: ISOLATED world scripting injection fallback (works even if tab wasn't refreshed).
  if ((!result || !result.ok) && browser.scripting?.executeScript) {
    try {
      const exec = await browser.scripting.executeScript({
        target: { tabId },
        func: fillWechatEditorInPage,
        args: [payload],
      });
      const injected = exec?.[0]?.result as WechatFillResult | undefined;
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
      await copyWechatRichText(markdown, theme, options);
      copiedFallback = true;
    } catch {
      copiedFallback = false;
    }
  }

  if (result?.ok) {
    void appendDebugLog({
      level: result.filledBody ? 'info' : 'warn',
      scope: 'wechat-editor',
      summary: `填充公众号编辑页成功 (method=${result.method}, theme=${payload.resolvedTheme ?? theme}, engine=${payload.formatterEngine ?? 'fallback'}, title=${result.filledTitle}, body=${result.filledBody}, cover=${Boolean(result.filledCover)})`,
      detail: result.warnings.join(' ') || undefined,
    });
    await browser.tabs.update(tabId, { active: true }).catch(() => undefined);
    return {
      ...result,
      copiedFallback,
      insertedImages: payload.insertedImages,
      strippedMetaNotes: payload.strippedMetaNotes,
      resolvedThemeLabel: payload.resolvedThemeLabel,
    };
  }

  const warnings = [
    ...(result?.warnings ?? [`未能连接到公众号编辑页（${transportError || '请先按 F5 刷新公众号编辑页'}），请确认处于「写新图文」界面。`]),
    ...(copiedFallback ? ['已将排版好的富文本复制到剪贴板，请直接按 Ctrl+V 粘贴。'] : []),
  ];
  void appendDebugLog({
    level: 'error',
    scope: 'wechat-editor',
    summary: `填充公众号编辑页失败 (tabId=${tabId})`,
    detail: warnings.join(' | '),
  });

  return {
    ok: false,
    filledTitle: result?.filledTitle ?? false,
    filledAuthor: result?.filledAuthor ?? false,
    filledDigest: result?.filledDigest ?? false,
    filledBody: false,
    filledCover: false,
    method: 'none',
    copiedFallback,
    insertedImages: payload.insertedImages,
    strippedMetaNotes: payload.strippedMetaNotes,
    resolvedThemeLabel: payload.resolvedThemeLabel,
    warnings,
  };
}
