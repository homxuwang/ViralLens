const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export type ResolvedWechatTheme =
  | 'wechat-green'
  | 'minimal'
  | 'default'
  | 'phycat'
  | 'lapis'
  | 'pie'
  | 'orangeheart'
  | 'rainbow'
  | 'maize'
  | 'purple';

export type WechatTheme = 'auto' | ResolvedWechatTheme;

interface ThemePalette {
  accent: string;
  text: string;
  quoteBg: string;
  quoteText: string;
  codeBg: string;
  hrColor: string;
  h2Border: string;
}

const PALETTES: Record<ResolvedWechatTheme, ThemePalette> = {
  'wechat-green': {
    accent: '#225d4d',
    text: '#283d35',
    quoteBg: '#f5f8f6',
    quoteText: '#3d5248',
    codeBg: '#f2f5f3',
    hrColor: '#dce3de',
    h2Border: 'border-left:4px solid #225d4d;padding-left:10px;color:#1b4b3e;',
  },
  minimal: {
    accent: '#1f2937',
    text: '#222222',
    quoteBg: '#f6f7f9',
    quoteText: '#4b5563',
    codeBg: '#f3f4f6',
    hrColor: '#e5e7eb',
    h2Border: 'border-bottom:1px solid #e5e7eb;padding-bottom:6px;color:#111827;',
  },
  default: {
    accent: '#07c160',
    text: '#2c3e50',
    quoteBg: '#f7f8fa',
    quoteText: '#555555',
    codeBg: '#f5f6f8',
    hrColor: '#e5e7eb',
    h2Border: 'border-left:4px solid #07c160;padding-left:10px;color:#1f2937;',
  },
  phycat: {
    accent: '#0f9d78',
    text: '#22332d',
    quoteBg: '#effaf6',
    quoteText: '#2f5a4c',
    codeBg: '#f2f7f5',
    hrColor: '#cde8df',
    h2Border: 'border-left:4px solid #0f9d78;padding-left:10px;color:#0b7a5d;',
  },
  lapis: {
    accent: '#2b5ea8',
    text: '#243040',
    quoteBg: '#f2f6fc',
    quoteText: '#415570',
    codeBg: '#f3f6fa',
    hrColor: '#d7e2f1',
    h2Border: 'border-left:4px solid #2b5ea8;padding-left:10px;color:#1e4782;',
  },
  pie: {
    accent: '#d9483b',
    text: '#262626',
    quoteBg: '#fdf4f3',
    quoteText: '#593734',
    codeBg: '#f6f6f6',
    hrColor: '#f0d8d5',
    h2Border: 'border-left:4px solid #d9483b;padding-left:10px;color:#b83227;',
  },
  orangeheart: {
    accent: '#ef7060',
    text: '#2b2b2b',
    quoteBg: '#fff5f2',
    quoteText: '#664038',
    codeBg: '#faf4f2',
    hrColor: '#f7d8cf',
    h2Border: 'border-left:4px solid #ef7060;padding-left:10px;color:#d65242;',
  },
  rainbow: {
    accent: '#2563eb',
    text: '#27303f',
    quoteBg: '#f0f7ff',
    quoteText: '#3b4e6b',
    codeBg: '#f4f6fb',
    hrColor: '#dbe7fa',
    h2Border: 'border-left:4px solid #2563eb;padding-left:10px;color:#1d4ed8;',
  },
  maize: {
    accent: '#c2820a',
    text: '#332c22',
    quoteBg: '#fdf9ee',
    quoteText: '#635334',
    codeBg: '#f9f6ec',
    hrColor: '#efe2be',
    h2Border: 'border-left:4px solid #c2820a;padding-left:10px;color:#9a6507;',
  },
  purple: {
    accent: '#7c5cbf',
    text: '#2d2638',
    quoteBg: '#f7f3fc',
    quoteText: '#524469',
    codeBg: '#f5f2f9',
    hrColor: '#e3d8f3',
    h2Border: 'border-left:4px solid #7c5cbf;padding-left:10px;color:#5e4299;',
  },
};

function renderInline(raw: string, palette: ThemePalette): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    const idx = tokens.push(html) - 1;
    return `\uE000${idx}\uE001`;
  };

  let text = escapeHtml(raw);
  text = text.replace(/`([^`\n]+)`/g, (_, code: string) =>
    stash(`<code style="background:${palette.codeBg};padding:2px 5px;border-radius:4px;font-size:0.9em">${code}</code>`),
  );
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt: string, url: string) => {
    const href = safeHttpUrl(url.replace(/&amp;/g, '&'));
    return href ? stash(`<img src="${escapeHtml(href)}" alt="${alt}" style="max-width:100%;height:auto;border-radius:8px;margin:12px auto;display:block">`) : match;
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) => {
    const href = safeHttpUrl(url.replace(/&amp;/g, '&'));
    return href ? stash(`<a href="${escapeHtml(href)}" style="color:${palette.accent}">${label}</a>`) : match;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
  return text.replace(/\uE000(\d+)\uE001/g, (_, idx: string) => tokens[Number(idx)] ?? '');
}

function renderMarkdownBlocks(markdown: string, palette: ThemePalette, styledHeadings = false): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }

    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test((lines[i] ?? '').trim())) {
        codeLines.push(lines[i] ?? '');
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre style="background:${palette.codeBg};padding:12px;border-radius:8px;overflow-x:auto;white-space:pre-wrap;word-break:break-word;font-size:14px;line-height:1.6"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push(`<hr style="border:none;border-top:1px solid ${palette.hrColor};margin:20px 0">`);
      i++;
      continue;
    }

    const standaloneImg = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (standaloneImg) {
      const href = safeHttpUrl(standaloneImg[2]!);
      if (href) {
        const alt = escapeHtml(standaloneImg[1] ?? '');
        const caption = alt && !/^插图\s*\d*$|^配图\s*\d*$|^image$/i.test(alt)
          ? `<span style="display:block;font-size:12px;color:#7a8680;margin-top:6px">${alt}</span>`
          : '';
        out.push(`<p style="text-align:center;margin:16px 0"><img src="${escapeHtml(href)}" alt="${alt}" style="max-width:100%;height:auto;border-radius:8px;display:block;margin:0 auto">${caption}</p>`);
        i++;
        continue;
      }
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1]!.length;
      const headingStyle = !styledHeadings
        ? ''
        : level === 1
          ? ` style="font-size:20px;font-weight:700;margin:20px 0 12px;color:${palette.accent}"`
          : level === 2
            ? ` style="font-size:17px;font-weight:700;margin:22px 0 10px;${palette.h2Border}"`
            : ` style="font-size:16px;font-weight:700;margin:16px 0 8px;color:${palette.text}"`;
      out.push(`<h${level}${headingStyle}>${renderInline(heading[2]!, palette)}</h${level}>`);
      i++;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test((lines[i] ?? '').trim())) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote style="margin:14px 0;padding:10px 14px;border-left:3px solid ${palette.accent};background:${palette.quoteBg};color:${palette.quoteText};line-height:1.75">${quoteLines.map(l => renderInline(l, palette)).join('<br>')}</blockquote>`);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      const liStyle = styledHeadings ? ' style="margin:6px 0"' : '';
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? '').trim())) {
        items.push(`<li${liStyle}>${renderInline((lines[i] ?? '').trim().replace(/^[-*+]\s+/, ''), palette)}</li>`);
        i++;
      }
      out.push(`<ul style="padding-left:20px;margin:12px 0">${items.join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      const liStyle = styledHeadings ? ' style="margin:6px 0"' : '';
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push(`<li${liStyle}>${renderInline((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''), palette)}</li>`);
        i++;
      }
      out.push(`<ol style="padding-left:20px;margin:12px 0">${items.join('')}</ol>`);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() &&
      !/^(?:```|#{1,4}\s+|>\s?|[-*+]\s+|\d+\.\s+|-{3,}$|\*{3,}$|_{3,}$|!\[[^\]]*\]\([^)\s]+\)$)/.test((lines[i] ?? '').trim())
    ) {
      paraLines.push(lines[i] ?? '');
      i++;
    }
    const pStyle = styledHeadings ? ` style="margin:0 0 14px;line-height:1.85;font-size:15px;color:${palette.text};letter-spacing:0.3px"` : '';
    out.push(`<p${pStyle}>${paraLines.map(l => renderInline(l, palette)).join('<br>')}</p>`);
  }

  return out.join('\n');
}

export function toWechatHtml(markdown: string, theme: WechatTheme = 'wechat-green'): string {
  const resolved: ResolvedWechatTheme = theme === 'auto' ? 'wechat-green' : theme;
  const palette = PALETTES[resolved] ?? PALETTES['wechat-green'];
  const inner = renderMarkdownBlocks(markdown, palette, true);
  // Follow WeChat MP official plugin_spec (2026-08): omit custom font-family so iOS/Android use the native font stack.
  return `<section style="font-size:15px;line-height:1.85;color:${palette.text}">${inner}</section>`;
}

export function toHtml(markdown: string) {
  const palette = PALETTES['wechat-green'];
  const body = renderMarkdownBlocks(markdown, palette, false);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>ViralLens 创作</title><body><article style="max-width:680px;margin:auto;font:16px/1.9 sans-serif;color:${palette.text}">${body}</article></body></html>`;
}

export function download(body: string, name: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
