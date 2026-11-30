import { createWenyanCore, registerTheme, type WenyanCoreInstance } from '@wenyan-md/core';
import { toWechatHtml, type ResolvedWechatTheme, type WechatTheme } from './export';
import {
  recommendWechatTheme,
  resolveWechatTheme,
  WECHAT_THEME_CATALOG,
  WECHAT_THEME_MAP,
  type ThemeRecommendation,
  type WechatThemeMeta,
} from './wechat-themes';

export {
  recommendWechatTheme,
  resolveWechatTheme,
  WECHAT_THEME_CATALOG,
  WECHAT_THEME_MAP,
  type ThemeRecommendation,
  type WechatThemeMeta,
};

const VIRALLENS_GREEN_CSS = `
#wenyan {
  line-height: 1.85;
  font-size: 15px;
  color: #283d35;
}
#wenyan p {
  margin: 0 0 14px;
  line-height: 1.85;
  font-size: 15px;
  color: #283d35;
  letter-spacing: 0.3px;
}
#wenyan h1 {
  font-size: 20px;
  font-weight: 700;
  margin: 22px 0 12px;
  color: #1b4b3e;
}
#wenyan h2 {
  font-size: 17px;
  font-weight: 700;
  margin: 24px 0 12px;
  border-left: 4px solid #225d4d;
  padding-left: 10px;
  color: #1b4b3e;
}
#wenyan h3, #wenyan h4 {
  font-size: 16px;
  font-weight: 700;
  margin: 18px 0 8px;
  color: #225d4d;
}
#wenyan blockquote {
  margin: 16px 0;
  padding: 12px 14px;
  border-left: 3px solid #225d4d;
  background-color: #f5f8f6;
  color: #3d5248;
  border-radius: 0 6px 6px 0;
}
#wenyan blockquote p {
  margin: 0;
  color: #3d5248;
}
#wenyan strong {
  color: #1b4b3e;
  font-weight: 700;
}
#wenyan ul, #wenyan ol {
  margin: 12px 0;
  padding-left: 22px;
}
#wenyan li {
  margin: 6px 0;
  line-height: 1.8;
}
#wenyan a {
  color: #225d4d;
  text-decoration: underline;
}
#wenyan hr {
  border: none;
  border-top: 1px solid #dce3de;
  margin: 22px 0;
}
#wenyan p code, #wenyan li code {
  background-color: #f2f5f3;
  color: #1b4b3e;
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 13px;
}
#wenyan pre {
  background-color: #f5f8f6;
  border-radius: 8px;
  padding: 12px;
  margin: 14px 0;
  font-size: 13px;
  line-height: 1.65;
}
#wenyan table {
  border-collapse: collapse;
  width: 100%;
  margin: 16px 0;
  font-size: 14px;
}
#wenyan table th {
  background-color: #edf4f0;
  color: #1b4b3e;
  font-weight: 700;
  border: 1px solid #d5e2db;
  padding: 8px 10px;
  text-align: left;
}
#wenyan table td {
  border: 1px solid #d5e2db;
  padding: 8px 10px;
  color: #283d35;
}
#wenyan img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 14px auto;
  border-radius: 8px;
}
#wenyan .footnote {
  color: #225d4d;
}
#wenyan #footnotes p {
  display: flex;
  margin: 4px 0;
  font-size: 13px;
  color: #5b6d65;
}
#wenyan .footnote-num {
  display: inline;
  width: 10%;
}
#wenyan .footnote-txt {
  display: inline;
  width: 90%;
  word-break: break-all;
}
`;

const VIRALLENS_MINIMAL_CSS = `
#wenyan {
  line-height: 1.85;
  font-size: 15px;
  color: #222222;
}
#wenyan p {
  margin: 0 0 14px;
  line-height: 1.85;
  font-size: 15px;
  color: #222222;
  letter-spacing: 0.3px;
}
#wenyan h1 {
  font-size: 20px;
  font-weight: 700;
  margin: 22px 0 12px;
  color: #111827;
}
#wenyan h2 {
  font-size: 17px;
  font-weight: 700;
  margin: 24px 0 12px;
  border-bottom: 1px solid #e5e7eb;
  padding-bottom: 6px;
  color: #111827;
}
#wenyan h3, #wenyan h4 {
  font-size: 16px;
  font-weight: 700;
  margin: 18px 0 8px;
  color: #1f2937;
}
#wenyan blockquote {
  margin: 16px 0;
  padding: 12px 14px;
  border-left: 3px solid #1f2937;
  background-color: #f6f7f9;
  color: #4b5563;
}
#wenyan blockquote p {
  margin: 0;
  color: #4b5563;
}
#wenyan strong {
  color: #111827;
  font-weight: 700;
}
#wenyan ul, #wenyan ol {
  margin: 12px 0;
  padding-left: 22px;
}
#wenyan li {
  margin: 6px 0;
  line-height: 1.8;
}
#wenyan a {
  color: #1f2937;
  text-decoration: underline;
}
#wenyan hr {
  border: none;
  border-top: 1px solid #e5e7eb;
  margin: 22px 0;
}
#wenyan p code, #wenyan li code {
  background-color: #f3f4f6;
  color: #111827;
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 13px;
}
#wenyan pre {
  background-color: #f3f4f6;
  border-radius: 8px;
  padding: 12px;
  margin: 14px 0;
  font-size: 13px;
  line-height: 1.65;
}
#wenyan table {
  border-collapse: collapse;
  width: 100%;
  margin: 16px 0;
  font-size: 14px;
}
#wenyan table th {
  background-color: #f3f4f6;
  color: #111827;
  font-weight: 700;
  border: 1px solid #e5e7eb;
  padding: 8px 10px;
  text-align: left;
}
#wenyan table td {
  border: 1px solid #e5e7eb;
  padding: 8px 10px;
  color: #222222;
}
#wenyan img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 14px auto;
  border-radius: 8px;
}
#wenyan .footnote {
  color: #374151;
}
#wenyan #footnotes p {
  display: flex;
  margin: 4px 0;
  font-size: 13px;
  color: #6b7280;
}
#wenyan .footnote-num {
  display: inline;
  width: 10%;
}
#wenyan .footnote-txt {
  display: inline;
  width: 90%;
  word-break: break-all;
}
`;

let wenyanInstancePromise: Promise<WenyanCoreInstance> | null = null;

async function getWenyanInstance(): Promise<WenyanCoreInstance> {
  if (!wenyanInstancePromise) {
    wenyanInstancePromise = (async () => {
      const instance = await createWenyanCore({
        isConvertMathJax: true,
        isWechat: true,
      });
      registerTheme(
        {
          meta: {
            id: 'wechat-green',
            name: 'ViralLens Green',
            description: 'ViralLens 经典深绿质感排版',
            appName: '深绿质感',
            author: 'homxuwang',
          },
          getCss: () => Promise.resolve(VIRALLENS_GREEN_CSS),
        },
      );
      registerTheme(
        {
          meta: {
            id: 'minimal',
            name: 'ViralLens Minimal',
            description: 'ViralLens 极简黑白排版',
            appName: '极简黑白',
            author: 'homxuwang',
          },
          getCss: () => Promise.resolve(VIRALLENS_MINIMAL_CSS),
        },
      );
      return instance;
    })();
  }
  return wenyanInstancePromise;
}

function isSafeLinkOrSrc(raw: string, allowDataImage = false): boolean {
  const val = raw.trim();
  if (!val) return false;
  if (val.startsWith('#')) return true;
  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|svg\+xml);base64,/i.test(val)) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function stripFontFamilyFromStyle(style: string): string {
  return style
    .split(';')
    .map(part => part.trim())
    .filter(part => part && !/^font-family\s*:/i.test(part))
    .join('; ');
}

function sanitizeAndNormalizeWechatDom(root: HTMLElement): void {
  // 1. Remove dangerous executable / external embed elements.
  for (const el of Array.from(root.querySelectorAll('script, iframe, object, embed, form, style, link, meta, base'))) {
    el.remove();
  }

  // 2. Sanitize attributes and align with WeChat MP official plugin_spec (2026-08).
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  for (const el of elements) {
    const tag = el.tagName.toUpperCase();
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'href' && !isSafeLinkOrSrc(attr.value, false)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'src' && !isSafeLinkOrSrc(attr.value, true)) {
        el.removeAttribute(attr.name);
      }
    }

    // Strip custom font-family on non-code elements so iOS 17+ / Android WeChat render native font stack cleanly.
    if (tag !== 'PRE' && tag !== 'CODE') {
      const style = el.getAttribute('style');
      if (style && /font-family\s*:/i.test(style)) {
        const cleaned = stripFontFamilyFromStyle(style);
        if (cleaned) el.setAttribute('style', cleaned);
        else el.removeAttribute('style');
      }
    }

    // Mobile-safe code wrapping per WeChat 2026 plugin_spec.html.
    if (tag === 'PRE') {
      const existing = el.getAttribute('style') ?? '';
      const merged = [
        existing.replace(/;+\s*$/, ''),
        'white-space: pre-wrap',
        'word-break: break-word',
        'overflow-x: auto',
      ].filter(Boolean).join('; ');
      el.setAttribute('style', merged);
    }

    // Center & constrain content images cleanly without breaking small decorative icons.
    if (tag === 'IMG') {
      const existing = el.getAttribute('style') ?? '';
      const merged = [
        existing.replace(/;+\s*$/, ''),
        'max-width: 100%',
        'height: auto',
        'display: block',
        'margin: 12px auto',
      ].filter(Boolean).join('; ');
      el.setAttribute('style', merged);
    }
  }
}

export interface WechatRenderOptions {
  theme?: WechatTheme;
  footnoteLinks?: boolean;
  macCodeBlock?: boolean;
}

export interface WechatRenderResult {
  html: string;
  resolvedTheme: ResolvedWechatTheme;
  resolvedThemeLabel: string;
  resolvedThemeReason: string;
  engine: 'wenyan' | 'fallback';
}

export async function renderWechatArticleHtml(
  markdown: string,
  options: WechatRenderOptions = {},
): Promise<WechatRenderResult> {
  const requestedTheme = options.theme ?? 'auto';
  const resolved = resolveWechatTheme(requestedTheme, markdown);
  const meta = WECHAT_THEME_MAP[resolved.theme] ?? WECHAT_THEME_MAP['wechat-green'];

  if (typeof document === 'undefined') {
    return {
      html: toWechatHtml(markdown, resolved.theme),
      resolvedTheme: resolved.theme,
      resolvedThemeLabel: meta.label,
      resolvedThemeReason: resolved.reason,
      engine: 'fallback',
    };
  }

  try {
    const wenyan = await getWenyanInstance();
    const rawHtml = await wenyan.renderMarkdown(markdown, true);
    const container = document.createElement('section');
    container.id = 'wenyan';
    container.innerHTML = rawHtml;

    // Sanitize raw HTML BEFORE Wenyan applies styles/footnotes so malicious scripts/links never survive.
    sanitizeAndNormalizeWechatDom(container);

    const styledHtml = await wenyan.applyStylesWithTheme(container, {
      themeId: resolved.theme,
      hlThemeId: meta.hlThemeId,
      isMacStyle: options.macCodeBlock ?? true,
      isAddFootnote: options.footnoteLinks ?? true,
    });

    // Re-normalize final rendered DOM to guarantee WeChat 2026 plugin_spec compliance (no custom body font-family, safe <pre> wrap).
    const wrapper = document.createElement('div');
    wrapper.innerHTML = styledHtml;
    const articleRoot = (wrapper.firstElementChild as HTMLElement | null) ?? wrapper;
    sanitizeAndNormalizeWechatDom(articleRoot);
    articleRoot.setAttribute('data-provider', 'ViralLens-WenYan');
    const finalHtml = articleRoot === wrapper ? wrapper.innerHTML : articleRoot.outerHTML;

    return {
      html: finalHtml,
      resolvedTheme: resolved.theme,
      resolvedThemeLabel: meta.label,
      resolvedThemeReason: resolved.reason,
      engine: 'wenyan',
    };
  } catch {
    return {
      html: toWechatHtml(markdown, resolved.theme),
      resolvedTheme: resolved.theme,
      resolvedThemeLabel: meta.label,
      resolvedThemeReason: resolved.reason,
      engine: 'fallback',
    };
  }
}
