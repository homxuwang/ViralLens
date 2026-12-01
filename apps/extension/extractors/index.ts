import { classifyPage, githubRepoSlug, isKnownPlatformHost, isReadableWebUrl, xPostId } from '../lib/page-context';
import type { ExtractResult, NoteContent } from '../lib/models';
export interface PlatformExtractor {
  canHandle(url: string): boolean;
  extractCurrentPage(doc: Document, url: string): ExtractResult;
}
export function parseMetric(text: string | null): number | null {
  const m = text?.replace(/,/g, '').trim().match(/^(\d+(?:\.\d+)?)\s*(万|千|[kKwW])?\+?$/);
  return m ? Math.round(Number(m[1]) * (/万|w/i.test(m[2] ?? '') ? 10000 : /千|k/i.test(m[2] ?? '') ? 1000 : 1)) : null;
}
const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent?.trim() || null;
const safeUrl = (raw: string | null | undefined, base: string) => { try { const u = new URL(raw ?? '', base); return raw && /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };

function readableBlocks(container: Element | null): string {
  if (!container) return '';
  const blocks = Array.from(container.querySelectorAll('h1, h2, h3, h4, p, li, blockquote'))
    .filter(el => !el.querySelector('p, li, blockquote, h1, h2, h3, h4'))
    .map(el => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter(Boolean);
  if (blocks.length) return blocks.join('\n\n');
  return container.textContent?.replace(/\n{3,}/g, '\n\n').trim() ?? '';
}

function collectImages(root: ParentNode, url: string, preferredSelector?: string): string[] {
  const preferred = preferredSelector ? Array.from(root.querySelectorAll(preferredSelector)) : [];
  const raw = preferred.length
    ? preferred
    : Array.from(root.querySelectorAll('img')).filter(img => !img.closest('.avatar, .avatar-wrapper, .comment-item, .comments-container'));
  return [...new Set(raw.map(img => safeUrl(img.getAttribute('data-src') || img.getAttribute('src'), url)).filter((v): v is string => !!v))];
}

function note(root: ParentNode, url: string, platform: NoteContent['platform'], preferredImageSelector?: string): NoteContent {
  const images = collectImages(root, url, preferredImageSelector);
  const videoEl = root.querySelector('video');
  const video = safeUrl(videoEl?.getAttribute('src') || videoEl?.querySelector('source')?.getAttribute('src'), url);
  const contentEl = root.querySelector('#detail-desc, .note-text, #js_content');
  const content = platform === 'wechat' ? readableBlocks(contentEl) : (contentEl?.textContent?.trim() ?? '');
  return {
    id: `${platform}:${new URL(url).pathname}`, platform, sourceUrl: url,
    author: text(root, '.author .name, .author-wrapper .username, .nickname, #js_name'),
    title: text(root, '#detail-title, a.title span, a.title, .footer .title, .title, #activity-name') ?? '',
    content,
    noteType: platform === 'wechat' || platform === 'web' ? 'article' : videoEl || root.querySelector('.video-icon, .play-icon, .play-btn') ? 'video' : images.length ? 'image' : 'unknown',
    images, video, tags: Array.from(root.querySelectorAll('.tag, a.tag')).map(e => e.textContent?.trim() ?? '').filter(Boolean),
    publishedAt: text(root, '.date, .publish-time, #publish_time'),
    metrics: { likes: parseMetric(text(root, '.like-wrapper .count, .like-wrapper .count-text')), collects: parseMetric(text(root, '.collect-wrapper .count')), comments: parseMetric(text(root, '.chat-wrapper .count, .comment-wrapper .count')), shares: null },
    extractionMethod: 'visible-dom', extractionConfidence: 'low', capturedAt: new Date().toISOString(),
  };
}
const XHS_NOISE_IMG_RE = /(?:\/avatar\/|sns-avatar|fe-platform|picasso-static|\/emoji\/|icon\.png|\.svg(?:\?|$))/i;

function extractCssBgUrl(el: Element, base: string): string | null {
  const bg = el.getAttribute('style') ?? '';
  const match = bg.match(/background-image\s*:\s*url\((['"]?)([^'")]+)\1\)/i);
  return match?.[2] ? safeUrl(match[2], base) : null;
}

function collectXiaohongshuNoteImages(doc: Document, root: ParentNode, url: string): string[] {
  const ordered: string[] = [];
  const seenKey = new Set<string>();
  const pushUrl = (raw: string | null | undefined) => {
    const href = safeUrl(raw, url);
    if (!href || XHS_NOISE_IMG_RE.test(href)) return;
    // Deduplicate identical CDN asset paths and upgrade plain http:// Xiaohongshu CDN URLs to https://.
    const parsed = new URL(href);
    if (parsed.protocol === 'http:' && /(?:^|\.)(?:xhscdn\.com|xiaohongshu\.com)$/i.test(parsed.hostname)) {
      parsed.protocol = 'https:';
    }
    const normalized = parsed.href;
    const key = `${parsed.hostname}${parsed.pathname}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    ordered.push(normalized);
  };

  // 1. Official Xiaohongshu note cover (首图) from OpenGraph metadata.
  const ogImg = doc.querySelector('meta[property="og:image"], meta[name="og:image"]')?.getAttribute('content');
  pushUrl(ogImg);

  // 2. Real non-duplicate carousel slides ordered by data-swiper-slide-index (skip Swiper's cloned .swiper-slide-duplicate!).
  const slideNodes = Array.from(root.querySelectorAll('.swiper-slide:not(.swiper-slide-duplicate), .note-slider-img, .media-container .img-container, .media-container'))
    .filter(el => !el.closest('.swiper-slide-duplicate, .avatar, .avatar-wrapper, .comment-item, .comments-container'));

  const indexedSlides = slideNodes.map((el, domIdx) => {
    const rawIdx = el.getAttribute('data-swiper-slide-index') ?? el.closest('[data-swiper-slide-index]')?.getAttribute('data-swiper-slide-index');
    const parsedIdx = rawIdx !== null && rawIdx !== undefined && /^\d+$/.test(rawIdx) ? Number(rawIdx) : 1000 + domIdx;
    return { el, sortIdx: parsedIdx };
  }).sort((a, b) => a.sortIdx - b.sortIdx);

  for (const { el } of indexedSlides) {
    pushUrl(extractCssBgUrl(el, url));
    for (const img of Array.from(el.querySelectorAll('img'))) {
      if (img.closest('.swiper-slide-duplicate, .avatar, .avatar-wrapper, .comment-item, .comments-container')) continue;
      const w = Number(img.getAttribute('width') || 0);
      if (w > 0 && w < 80) continue;
      pushUrl(img.getAttribute('data-src') || img.getAttribute('src'));
    }
  }

  // 3. Fallback to any non-avatar, non-comment image inside the note container if slide selectors didn't match.
  if (!ordered.length) {
    for (const img of Array.from(root.querySelectorAll('img'))) {
      if (img.closest('.swiper-slide-duplicate, .avatar, .avatar-wrapper, .comment-item, .comments-container')) continue;
      const w = Number(img.getAttribute('width') || 0);
      if (w > 0 && w < 80) continue;
      pushUrl(img.getAttribute('data-src') || img.getAttribute('src'));
    }
  }

  return ordered.slice(0, 9);
}

export class XiaohongshuExtractor implements PlatformExtractor {
  canHandle(url: string) { return classifyPage(url).platform === 'xiaohongshu'; }
  extractCurrentPage(doc: Document, url: string): ExtractResult {
    const creator = classifyPage(url).kind === 'creator';
    const author = text(doc, '.user-name, .user-nickname, .nickname, .author .name');
    const avatarEl = creator ? doc.querySelector('.avatar-wrapper img, .user-image img, .info-part .avatar img, img.user-avatar') : null;
    const avatar = safeUrl(avatarEl?.getAttribute('src') || avatarEl?.getAttribute('data-src'), url);
    const roots = creator ? Array.from(doc.querySelectorAll('section.note-item, .feeds-container .note-item, #userPostedFeeds section.note-item')) : [doc.querySelector('.note-detail-mask .note-container, #noteContainer, .note-container') ?? doc];
    const notes: NoteContent[] = [];
    for (const root of roots) {
      const href = creator ? safeUrl(root.querySelector('a[href*="/explore/"], a[href*="/discovery/item/"]')?.getAttribute('href'), url) : url;
      if (!href) continue;
      const item = note(root, href, 'xiaohongshu', creator ? undefined : '.media-container img, .swiper-slide:not(.swiper-slide-duplicate) img, .note-slider-img img');
      if (!creator) {
        const orderedImages = collectXiaohongshuNoteImages(doc, root, href);
        if (orderedImages.length) {
          item.images = orderedImages;
          if (item.noteType === 'unknown') item.noteType = 'image';
        }
      }
      item.author ??= author;
      if (item.title || item.content || item.images.length) notes.push(item);
    }
    return { url, author, avatar, bio: text(doc, '.user-desc, .user-bio'), notes: [...new Map(notes.map(n => [n.id, n])).values()], warnings: ['仅包含当前 DOM 已加载内容，不代表全部历史作品；缺失指标为未知。', ...(notes.length ? [] : ['未找到笔记，请确认页面已加载或通过手动文本导入。'])] };
  }
}
export class WechatArticleExtractor implements PlatformExtractor {
  canHandle(url: string) { return classifyPage(url).platform === 'wechat'; }
  extractCurrentPage(doc: Document, url: string): ExtractResult {
    const item = note(doc.querySelector('#img-content') ?? doc, url, 'wechat', '#js_content img');
    return { url, author: item.author, avatar: null, bio: null, notes: item.content ? [item] : [], warnings: item.content ? ['仅提取当前文章 DOM，互动指标可能不可见。'] : ['文章正文未加载或页面不可访问。'] };
  }
}
class XPostExtractor implements PlatformExtractor {
  canHandle(url: string) { return Boolean(xPostId(url)); }

  extractCurrentPage(doc: Document, url: string): ExtractResult {
    const id = xPostId(url);
    const articles = Array.from(doc.querySelectorAll('article[data-testid="tweet"]'));
    const post = articles.find(article => {
      const timestamp = article.querySelector('time');
      const link = timestamp?.closest('a');
      const permalink = safeUrl(link?.getAttribute('href'), url);
      return permalink && xPostId(permalink) === id;
    }) ?? articles.find(article => Boolean(article.querySelector(`a[href*="/status/${id}"]`)));
    const tweetText = post && Array.from(post.querySelectorAll('[data-testid="tweetText"]'))
      .find(element => element.closest('article') === post && !element.closest('[role="link"]'))?.textContent?.trim();
    const articleBody = post ? readableBlocks(post.querySelector('[data-testid="twitterArticleReadView"], [data-testid="longformRichTextComponent"]')) : '';
    const content = tweetText || articleBody;
    if (!post || !content) return { url, author: null, avatar: null, bio: null, notes: [], warnings: ['当前帖子正文未加载，请展开帖子后重试，或手动粘贴原文。'] };

    const permalink = new URL(url);
    permalink.pathname = permalink.pathname.replace(/(\/status\/\d+).*$/, '$1');
    permalink.search = '';
    permalink.hash = '';
    const item = note(post, permalink.href, 'x');
    item.id = `x:${id}`;
    item.content = content;
    item.title = content.split('\n')[0]?.slice(0, 80) ?? '';
    item.author = text(post, '[data-testid="User-Name"] a');
    item.publishedAt = post.querySelector('time')?.getAttribute('datetime') ?? null;
    item.images = Array.from(post.querySelectorAll('[data-testid="tweetPhoto"] img')).map(img => safeUrl(img.getAttribute('src'), url)).filter((value): value is string => Boolean(value));
    item.noteType = post.querySelector('video') ? 'video' : item.images.length ? 'image' : 'unknown';
    return { url, author: item.author, avatar: null, bio: null, notes: [item], warnings: ['已读取当前帖子可见正文。长帖请先展开全文。'] };
  }
}
const BADGE_URL_PATTERN = /(?:img\.shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.|circleci\.com|\/actions\/workflows\/[^/]+\/badge\.svg|\/badge\.svg(?:\?|$))/i;

function readableReadme(container: Element | null): string {
  if (!container) return '';
  const blocks = Array.from(container.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre'))
    .filter(el => !el.closest('pre') || el.tagName === 'PRE')
    .filter(el => el.tagName === 'PRE' || !el.querySelector('p, li, blockquote, pre, h1, h2, h3, h4'))
    .map(el => {
      if (el.tagName === 'PRE') {
        const code = el.textContent?.trim() ?? '';
        return code ? `\`\`\`\n${code.slice(0, 600)}\n\`\`\`` : '';
      }
      const raw = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (!raw) return '';
      if (/^H[1-4]$/.test(el.tagName)) return `${'#'.repeat(Number(el.tagName[1]))} ${raw}`;
      return raw;
    })
    .filter(Boolean);
  if (blocks.length) return blocks.join('\n\n').slice(0, 16000);
  return (container.textContent?.replace(/\n{3,}/g, '\n\n').trim() ?? '').slice(0, 16000);
}

export class GitHubRepoExtractor implements PlatformExtractor {
  canHandle(url: string) { return Boolean(githubRepoSlug(url)); }

  extractCurrentPage(doc: Document, url: string): ExtractResult {
    const slug = githubRepoSlug(url)!;
    const owner = slug.split('/')[0] ?? null;
    const repoUrl = `https://github.com/${slug}`;
    const about = text(doc, '.BorderGrid-cell p.f4, p.f4.my-3')
      ?? doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim()
      ?? null;
    const starEl = doc.querySelector('#repo-stars-counter-star, a[href$="/stargazers"] strong, a[href$="/stargazers"] .Counter');
    const starRaw = starEl?.getAttribute('title') || starEl?.textContent || null;
    const stars = parseMetric(starRaw);
    const forkEl = doc.querySelector('#repo-network-counter, a[href$="/forks"] strong, a[href$="/forks"] .Counter');
    const forkRaw = forkEl?.getAttribute('title') || forkEl?.textContent || null;
    const forks = parseMetric(forkRaw);
    const topics = [...new Set(Array.from(doc.querySelectorAll('.topic-tag, a[data-octo-click="topic_click"]')).map(el => el.textContent?.trim() ?? '').filter(Boolean))];
    const license = text(doc, '.BorderGrid a[href*="LICENSE"], .BorderGrid a[href*="license"], [data-analytics-event*="license"]');
    const languages = [...new Set(
      Array.from(doc.querySelectorAll('.BorderGrid a[href*="/search?l="] span.color-fg-default, .BorderGrid .text-bold.mr-1'))
        .map(el => el.textContent?.trim() ?? '')
        .filter(Boolean),
    )].slice(0, 5);

    const readmeEl = doc.querySelector('#readme article.markdown-body, article.markdown-body');
    const readmeText = readableReadme(readmeEl);
    const images = readmeEl
      ? [...new Set(
          Array.from(readmeEl.querySelectorAll('img'))
            .map(img => safeUrl(img.getAttribute('data-canonical-src') || img.getAttribute('src'), url))
            .filter((href): href is string => Boolean(href))
            .filter(href => !BADGE_URL_PATTERN.test(href)),
        )].slice(0, 9)
      : [];

    const metaLines = [
      `项目名称：${slug}`,
      `开源地址：${repoUrl}`,
      about ? `项目简介：${about}` : '',
      stars !== null ? `GitHub Stars：${stars}` : '',
      forks !== null ? `Forks：${forks}` : '',
      license ? `开源协议：${license}` : '',
      languages.length ? `主要技术栈：${languages.join(' / ')}` : '',
      topics.length ? `项目标签：${topics.join(', ')}` : '',
    ].filter(Boolean).join('\n');

    const content = [metaLines, readmeText ? `README 节选：\n${readmeText}` : ''].filter(Boolean).join('\n\n');
    const item: NoteContent = {
      id: `github:${slug}`,
      platform: 'github',
      sourceUrl: repoUrl,
      author: owner,
      title: slug,
      content,
      noteType: 'article',
      images,
      video: null,
      tags: topics,
      publishedAt: doc.querySelector('relative-time')?.getAttribute('datetime') ?? null,
      metrics: { likes: stars, collects: forks, comments: null, shares: null },
      extractionMethod: 'visible-dom',
      extractionConfidence: readmeText ? 'medium' : 'low',
      capturedAt: new Date().toISOString(),
    };

    return {
      url: repoUrl,
      author: owner,
      avatar: null,
      bio: about,
      notes: readmeText || about ? [item] : [],
      warnings: readmeText
        ? ['已提取 GitHub 仓库元数据与 README 可见内容（自动过滤徽章图标）。']
        : ['当前页面未检测到 README 正文，请切换到仓库首页后重试，或手动粘贴 README。'],
    };
  }
}

export class GenericWebExtractor implements PlatformExtractor {
  canHandle(url: string) { return isReadableWebUrl(url) && !isKnownPlatformHost(url); }

  extractCurrentPage(doc: Document, url: string): ExtractResult {
    const sourceRoot = doc.querySelector('article, main, [role="main"]') ?? doc.body;
    const clone = sourceRoot.cloneNode(true) as Element;
    for (const el of clone.querySelectorAll('script, style, noscript, nav, header, footer, aside, [aria-hidden="true"]')) el.remove();
    const content = readableBlocks(clone).slice(0, 20000);
    const title = doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
      || text(doc, 'article h1, main h1, h1')
      || doc.title.trim();
    const author = doc.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() || null;
    const images = collectImages(sourceRoot, url).slice(0, 9);
    const parsed = new URL(url);
    const item: NoteContent = {
      id: `web:${parsed.origin}${parsed.pathname}`,
      platform: 'web',
      sourceUrl: url,
      author,
      title,
      content,
      noteType: 'article',
      images,
      video: null,
      tags: [],
      publishedAt: doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content')?.trim()
        || doc.querySelector('time')?.getAttribute('datetime')
        || null,
      metrics: { likes: null, collects: null, comments: null, shares: null },
      extractionMethod: 'visible-dom',
      extractionConfidence: 'low',
      capturedAt: new Date().toISOString(),
    };
    return {
      url,
      author,
      avatar: null,
      bio: null,
      notes: content || title ? [item] : [],
      warnings: content ? ['已提取当前网页可见正文，请在保存前核对关键信息。'] : ['未读取到网页正文，请确认页面已加载或手动粘贴。'],
    };
  }
}
const adapters: PlatformExtractor[] = [
  new XiaohongshuExtractor(),
  new WechatArticleExtractor(),
  new XPostExtractor(),
  new GitHubRepoExtractor(),
  new GenericWebExtractor(),
];
export function extractPage(doc: Document, url: string): ExtractResult {
  const adapter = adapters.find(a => a.canHandle(url));
  if (!adapter) throw new Error('请打开小红书笔记、博主主页、公众号文章、X 帖子详情、GitHub 开源项目或可读网页。');
  return adapter.extractCurrentPage(doc, url);
}
