import { browser } from 'wxt/browser';
import { generate, loadSettings } from './ai';
import { extractSchema, type NoteContent } from './models';
import { classifyPage, githubRepoSlug, isKnownPlatformHost, isReadableWebUrl, xPostId } from './page-context';
import { saveContent } from './storage';
import { auditAiSmell, buildHumanizerPrompt, HUMANIZER_ZH_RULES, type HumanizeMode } from './humanizer';
import { stripWechatEditorialNotes } from './wechat-publish';
import {
  applyVisionImagePlaceholders,
  buildVisionPlacementInstructions,
  prepareVisionThumbnails,
} from './vision-images';
import { appendDebugLog } from './debug-log';
import { cacheImagesForUrls } from './image-cache';
import { fetchGitHubRepoAnalysis } from './github-repo';
import { getRewriteSkillInstructions, type RewriteSkillId } from './rewrite-skills';

export type QuickAction = 'rewrite' | 'summarize';
export type TargetPlatform = 'wechat' | 'xiaohongshu' | 'x';
export type RewriteLevel = 'light' | 'medium' | 'deep';

export interface QuickTransformOptions {
  action?: QuickAction;
  target?: TargetPlatform;
  level?: RewriteLevel;
  skill?: RewriteSkillId;
  extraNote?: string;
  autoHumanize?: boolean;
  humanizeMode?: HumanizeMode;
  useVisionLayout?: boolean;
  cacheImages?: boolean;
  enrichGitHub?: boolean;
}

export const TARGET_LABELS: Record<TargetPlatform, string> = {
  wechat: '微信公众号',
  xiaohongshu: '小红书',
  x: 'X (Twitter)',
};

export const ACTION_LABELS: Record<QuickAction, string> = {
  rewrite: '改写',
  summarize: '总结',
};

export const LEVEL_DESCRIPTIONS: Record<QuickAction, Record<RewriteLevel, { label: string; hint: string }>> = {
  rewrite: {
    light: { label: '轻度润色', hint: '忠实保留原意与结构，主要去翻译腔和适配阅读节奏' },
    medium: { label: '中度重构（推荐）', hint: '打散原句式，用独立真人表达按目标平台重新组织' },
    deep: { label: '深度再创作', hint: '换切入角度重搭框架，补充场景与启发，不虚构事实' },
  },
  summarize: {
    light: { label: '精简速览', hint: '30 秒抓重点，提炼 3–5 条最核心事实与结论' },
    medium: { label: '结构化干货（推荐）', hint: '梳理核心主张、关键依据与结论，按目标平台排版' },
    deep: { label: '深度提炼', hint: '提炼要点并拆解隐含逻辑、适用边界与可落地参考' },
  },
};

export const ANTI_AI_GUIDELINES = [
  '去 AI 味写作约束：',
  HUMANIZER_ZH_RULES,
].join('\n');

const TARGET_INSTRUCTIONS: Record<TargetPlatform, string> = {
  wechat: '目标平台形式：微信公众号文章。输出 1 个自然克制的主标题（# 标题）、1 行精炼摘要（摘要：...）、简短导语、2–4 个有推进感的分节小标题（##）与适合手机阅读的短段落正文（每段 2–4 句）、自然收尾。避免公文腔和教科书式总结。严禁在正文里输出「配图建议」「插图建议」「封面文案」「封面建议」「话题标签」或任何给作者看的内部提示。',
  xiaohongshu: '目标平台形式：小红书图文笔记。输出 2–3 个真实不标题党的备选标题、口语化分段正文（像真人在分享实测或思考，每段 1–3 句）、末尾 3–5 个精准话题标签（#标签）。严禁满屏 emoji 堆砌（全文最多 0–3 个点缀，禁止每行开头放 emoji）。',
  x: '目标平台形式：X（Twitter）帖子。信息量精炼时输出 1 条高密度单帖（约 280 字内）；内容较丰富时拆分为 3–6 条编号串推（1/、2/……）。首句直接抛核心信息或具体反差，短句克制、去翻译腔、不滥用感叹号和 hashtag（0–2 个或不用）。',
};

const GITHUB_TARGET_INSTRUCTIONS: Record<TargetPlatform, string> = {
  wechat: '任务：将这个 GitHub 开源项目整理为微信公众号推荐文章。输出：1 个真实克制的主标题（# 标题）、1 行摘要（摘要：...，便于自动填充公众号摘要）、开篇直接点出它解决的具体痛点与核心特色、基于真实目录树/配置文件的技术架构与模块拆解、面向人群与典型使用场景（含不适合谁）、基于 README 的快速上手/部署要点、客观局限与开源协议说明，并在文末保留真实 GitHub 开源地址链接。禁用“震撼/重磅/吊打/彻底颠覆”等营销词，严禁编造未提及的 Star 数、性能跑分、文件名或安装命令，严禁输出「配图建议」「封面文案」等内部备注。',
  xiaohongshu: '任务：将这个 GitHub 开源项目整理为小红书推荐笔记。输出：2–3 个接地气不夸张的备选标题、口语化短段正文（一句话说清它能帮你解决什么痛点 → 3 个最实用特色与底层架构亮点 → 最适合哪类人用与上手难度 → 坦诚提一句局限或门槛）、保留项目名与 GitHub 仓库路径（如 owner/repo）、末尾 3–5 个精准标签（如 #开源项目 #效率工具）。严禁满屏 emoji 堆砌（全文最多 0–3 个，禁止每行开头放 emoji），严禁编造功能或命令。',
  x: '任务：将这个 GitHub 开源项目整理为 X（Twitter）推荐帖。信息简洁时输出 1 条高密度单帖，内容较丰富时输出 3–5 条编号串推（1/、2/……）。首句直击它解决的真实痛点并给出项目名与 GitHub 链接，中间用短句交代核心特色、架构亮点、面向人群与局限，去翻译腔、不喊口号。',
};

const LEVEL_INSTRUCTIONS: Record<QuickAction, Record<RewriteLevel, string>> = {
  rewrite: {
    light: '任务与改写程度：轻度改写。尽量忠实保留原文核心信息、论据和逻辑顺序，重点去除翻译腔、生硬句式和平台水土不服，改为自然流畅的中文表达，不大幅增删观点。',
    medium: '任务与改写程度：中度重构。提取原文核心观点与事实后，打散原有句式和段落顺序，按目标平台读者的阅读节奏完全用独立表达重写，不照抄原句。',
    deep: '任务与改写程度：深度再创作。以原文为切入点，重新设计叙事角度与文章框架，强化观点对比、适用场景与实操启发；所有延伸判断必须与原文事实明确区分，绝不编造案例或数据。',
  },
  summarize: {
    light: '任务与总结程度：精简总结。快速提炼最核心的 3–5 个关键结论与事实要点，删去铺垫和冗余细节，让读者 30 秒抓住重点，并按目标平台习惯呈现。',
    medium: '任务与总结程度：结构化总结。清晰梳理原文的核心主张、关键依据/案例与主要结论，剔除水分，按目标平台的阅读习惯重组为易读内容。',
    deep: '任务与总结程度：深度总结。除准确提炼原文核心要点外，进一步拆解背后的隐含前提、适用边界与可复用参考，清楚区分“原文事实”与“延伸归纳”。',
  },
};

export function buildQuickTransformPrompt(
  post: Pick<NoteContent, 'platform' | 'title' | 'content' | 'author' | 'sourceUrl'>,
  options: QuickTransformOptions = {},
  imagesInfo: boolean | number = false,
): string {
  const action: QuickAction = options.action ?? 'rewrite';
  const target: TargetPlatform = options.target ?? 'wechat';
  const level: RewriteLevel = options.level ?? 'medium';
  const extra = options.extraNote?.trim();
  const isGithub = post.platform === 'github';
  const imageCount = typeof imagesInfo === 'number' ? imagesInfo : imagesInfo ? 1 : 0;
  const hasImages = imageCount > 0;
  const visionPlacement = options.useVisionLayout && hasImages
    ? buildVisionPlacementInstructions(imageCount)
    : '';
  const skillMeta = options.skill
    ? getRewriteSkillInstructions(options.skill, post.platform, target)
    : null;

  return [
    isGithub ? GITHUB_TARGET_INSTRUCTIONS[target] : TARGET_INSTRUCTIONS[target],
    LEVEL_INSTRUCTIONS[action][level],
    skillMeta?.instructions ?? '',
    ANTI_AI_GUIDELINES,
    visionPlacement || (hasImages ? '仅引用实际可辨认的图像信息，不脑补看不清的细节。' : '仅依据提供的文字内容，不推测未提供图片或视频的画面。'),
    extra ? `用户补充要求：${extra}` : '',
    `来源素材：\n${JSON.stringify({ platform: post.platform, title: post.title, content: post.content, author: post.author, sourceUrl: post.sourceUrl })}`,
  ].filter(Boolean).join('\n\n');
}

export function canQuickTransformUrl(raw: string): boolean {
  const page = classifyPage(raw);
  if (page.kind === 'post' || page.kind === 'note' || page.kind === 'article' || page.kind === 'repo') return true;
  if (page.kind === 'creator') return false;
  return isReadableWebUrl(raw) && !isKnownPlatformHost(raw);
}

function pageKey(url: string): string | undefined {
  const page = classifyPage(url);
  if (page.kind === 'post') return `x:${xPostId(url)}`;
  if (page.kind === 'repo') return `github:${githubRepoSlug(url)}`;
  if (page.kind === 'note') {
    const id = new URL(url).pathname.split('/').filter(Boolean).at(-1);
    return `xiaohongshu:${id}`;
  }
  if (page.kind === 'article') {
    const parsed = new URL(url);
    const biz = parsed.searchParams.get('__biz');
    return biz
      ? `wechat:${parsed.pathname}?${biz}&${parsed.searchParams.get('mid') ?? ''}&${parsed.searchParams.get('idx') ?? ''}`
      : `wechat:${parsed.pathname}`;
  }
  if (page.kind === 'creator') return undefined;
  if (isReadableWebUrl(url) && !isKnownPlatformHost(url)) {
    const parsed = new URL(url);
    return `web:${parsed.origin}${parsed.pathname}`;
  }
  return undefined;
}

// Self-contained DOM reader injected only on generic http(s) pages via activeTab + scripting.
function extractGenericInPage() {
  const url = location.href;
  const safeUrl = (raw: string | null | undefined) => {
    try {
      const parsed = new URL(raw ?? '', url);
      return raw && (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : null;
    } catch { return null; }
  };
  const sourceRoot = document.querySelector('article, main, [role="main"]') ?? document.body;
  const clone = sourceRoot.cloneNode(true) as Element;
  for (const el of clone.querySelectorAll('script, style, noscript, nav, header, footer, aside, [aria-hidden="true"]')) el.remove();
  const blocks = Array.from(clone.querySelectorAll('h1, h2, h3, h4, p, li, blockquote'))
    .filter(el => !el.querySelector('p, li, blockquote, h1, h2, h3, h4'))
    .map(el => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter(Boolean);
  const content = (blocks.length ? blocks.join('\n\n') : (clone.textContent?.replace(/\n{3,}/g, '\n\n').trim() ?? '')).slice(0, 20000);
  const title = document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
    || document.querySelector('article h1, main h1, h1')?.textContent?.trim()
    || document.title.trim();
  const author = document.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() || null;
  const images = [...new Set(
    Array.from(sourceRoot.querySelectorAll('img'))
      .filter(img => !img.closest('.avatar, .avatar-wrapper, nav, header, footer'))
      .map(img => safeUrl(img.getAttribute('data-src') || img.getAttribute('src')))
      .filter((v): v is string => Boolean(v)),
  )].slice(0, 9);
  const parsed = new URL(url);
  const item = {
    id: `web:${parsed.origin}${parsed.pathname}`,
    platform: 'web' as const,
    sourceUrl: url,
    author,
    title,
    content,
    noteType: 'article' as const,
    images,
    video: null,
    tags: [],
    publishedAt: document.querySelector('meta[property="article:published_time"]')?.getAttribute('content')?.trim()
      || document.querySelector('time')?.getAttribute('datetime')
      || null,
    metrics: { likes: null, collects: null, comments: null, shares: null },
    extractionMethod: 'visible-dom' as const,
    extractionConfidence: 'low' as const,
    capturedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    data: {
      url,
      author,
      avatar: null,
      bio: null,
      notes: content || title ? [item] : [],
      warnings: content ? ['已提取当前网页可见正文。'] : ['未读取到网页正文。'],
    },
  };
}

async function captureActivePage(tabId: number, expectedUrl: string) {
  if (classifyPage(expectedUrl).platform !== 'unknown') {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const response = await Promise.race([
      browser.tabs.sendMessage(tabId, { type: 'EXTRACT_PAGE' }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('读取超时')), 10000);
      }),
    ]).catch(() => { throw new Error('无法读取当前页，请刷新页面后重试。'); })
      .finally(() => clearTimeout(timeout));
    if (!response?.ok) throw new Error(response?.error ?? '无法读取当前页面，请刷新页面后重试。');
    return extractSchema.parse(response.data);
  }

  if (!browser.scripting?.executeScript) {
    throw new Error('当前环境不支持读取普通网页，请先打开 X、小红书或公众号页面，或手动粘贴素材。');
  }
  const results = await browser.scripting.executeScript({
    target: { tabId },
    func: extractGenericInPage,
  }).catch(() => {
    throw new Error('无法读取当前网页。请先点击浏览器工具栏 ViralLens 图标授权读取，或手动粘贴正文。');
  });
  const payload = results[0]?.result as { ok?: boolean; data?: unknown } | undefined;
  if (!payload?.ok || !payload.data) throw new Error('未能提取当前网页正文，请确认页面已加载完成。');
  return extractSchema.parse(payload.data);
}

export function formatQuickRecordLabel(meta?: { action?: QuickAction; target?: TargetPlatform; level?: RewriteLevel }): string {
  if (!meta?.target || !meta?.action) return '图文改写';
  const levelLabel = meta.level ? LEVEL_DESCRIPTIONS[meta.action][meta.level].label.replace('（推荐）', '') : '';
  return `${TARGET_LABELS[meta.target]}${ACTION_LABELS[meta.action]}${levelLabel ? ` · ${levelLabel}` : ''}`;
}

async function transformCapturedPost(
  post: NoteContent,
  settings: Awaited<ReturnType<typeof loadSettings>>,
  options: QuickTransformOptions,
  tabId?: number,
) {
  const action: QuickAction = options.action ?? 'rewrite';
  const target: TargetPlatform = options.target ?? 'wechat';
  const level: RewriteLevel = options.level ?? 'medium';

  if (options.cacheImages && post.images.length > 0) {
    await cacheImagesForUrls(post.images, {
      tabId,
      sourceUrl: post.sourceUrl,
      maxCount: 9,
    });
  }

  const wantVisionLayout = options.useVisionLayout === true && settings.mode === 'byok';
  let visionOriginalUrls: string[] = [];
  let modelImages: string[] = [];

  if (wantVisionLayout && post.images.length > 0) {
    const prepared = await prepareVisionThumbnails(post.images, 6, {
      tabId,
      sourceUrl: post.sourceUrl,
    });
    visionOriginalUrls = prepared.map(entry => entry.originalUrl);
    modelImages = prepared.map(entry => entry.payloadUrl);
  } else if (
    options.useVisionLayout === undefined &&
    settings.mode === 'byok' &&
    settings.vision &&
    (settings.provider === 'openai' || settings.provider === 'custom')
  ) {
    modelImages = post.images.filter(img => img.startsWith('https://')).slice(0, 4);
  }

  if (!(post.title.trim() || post.content.trim() || modelImages.length)) {
    throw new Error('当前页面没有可处理的正文。纯图片素材需要开启识图功能并使用支持看图的模型。');
  }

  const input = buildQuickTransformPrompt(
    post,
    { action, target, level, skill: options.skill, extraNote: options.extraNote, useVisionLayout: wantVisionLayout },
    modelImages.length,
  );

  let body = '';
  if (wantVisionLayout && modelImages.length > 0) {
    try {
      body = (await generate({ ...settings, vision: true }, 'quickTransform', input, modelImages)).trim();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      void appendDebugLog({
        level: 'warn',
        scope: 'llm',
        summary: '识图调用受限，已自动回退纯文字模式继续生成',
        detail: msg,
      });
      const fallbackInput = buildQuickTransformPrompt(
        post,
        { action, target, level, skill: options.skill, extraNote: options.extraNote, useVisionLayout: false },
        0,
      );
      body = (await generate(settings, 'quickTransform', fallbackInput, [])).trim();
      visionOriginalUrls = [];
    }
  } else {
    body = (await generate(settings, 'quickTransform', input, modelImages)).trim();
  }
  if (!body) throw new Error('模型返回了空稿，请重试。');

  // Resolve {{IMG_k}} and {{COVER_k}} placeholders into high-res original URLs & preferred cover image.
  let savedOriginal: NoteContent = post;
  if (visionOriginalUrls.length > 0) {
    const resolved = applyVisionImagePlaceholders(body, visionOriginalUrls);
    body = resolved.markdown || body;
    if (resolved.coverUrl && post.images[0] !== resolved.coverUrl) {
      savedOriginal = {
        ...post,
        images: [resolved.coverUrl, ...post.images.filter(u => u !== resolved.coverUrl)],
      };
    }
  }

  // Optional 2nd pass: run embedded Chinese Humanizer (shuorenhua / Humanizer-zh) when AI-smell cues are detected.
  if (options.autoHumanize) {
    const audit = auditAiSmell(body);
    if (audit.hits.length > 0 || audit.score < 92) {
      try {
        const mode: HumanizeMode = options.humanizeMode ?? (target === 'wechat' ? 'colloquial' : 'natural');
        const refined = (await generate(settings, 'humanize', buildHumanizerPrompt(body, mode, audit))).trim();
        if (refined) body = refined;
      } catch {
        // Keep first-pass draft safely if second pass times out or hits rate limit.
      }
    }
  }

  if (target === 'wechat') {
    body = stripWechatEditorialNotes(body).markdown || body;
  }

  const title = body.split('\n').find(line => line.trim())?.replace(/^#+\s*/, '').trim();
  const fallbackTitle = `${TARGET_LABELS[target]}${ACTION_LABELS[action]}`;
  return saveContent({
    title: title || post.title || fallbackTitle,
    kind: 'quick-rewrite',
    body,
    sourceUrl: post.sourceUrl,
    original: savedOriginal,
    meta: { action, target, level },
  });
}

export async function quickRewrite(expectedUrl: string, options: QuickTransformOptions = {}) {
  const expected = pageKey(expectedUrl);
  if (!expected) throw new Error('请打开 X 帖子、小红书笔记、公众号文章、GitHub 仓库或可读网页。');

  const settings = await loadSettings();
  if (settings.mode === 'saas' && (!settings.workerUrl || !settings.token)) {
    throw new Error('请先到「设置 → AI 模型」填写你的模型 API Key，或配置完整的云端服务地址与口令。');
  }

  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error('找不到当前标签页。');

  const { url, notes } = await captureActivePage(tab.id, expectedUrl);
  if (pageKey(url) !== expected) throw new Error('页面已切换，请刷新识别后重试。');
  let post = notes.find(note => pageKey(note.sourceUrl) === expected) ?? notes[0];
  if (!post) throw new Error('未采集到当前页面的正文，请展开全文后重试。');
  if (post.noteType === 'video') throw new Error('一键改写/总结暂不支持纯视频帖。视频请进入单篇分析（可粘贴字幕）。');

  // When browsing a GitHub repo page, enrich with deep API tree + manifest analysis (graceful fallback to DOM).
  if (options.enrichGitHub && post.platform === 'github') {
    try {
      const deep = await fetchGitHubRepoAnalysis(post.sourceUrl, { githubToken: settings.githubToken });
      const mergedImages = Array.from(new Set([...deep.note.images, ...post.images])).slice(0, 9);
      post = { ...deep.note, images: mergedImages };
    } catch {
      // Keep visible DOM extraction if GitHub API is offline or rate-limited.
    }
  }

  return transformCapturedPost(post, settings, options, tab.id);
}

export async function quickRewriteGitHubRepo(repoInput: string, options: QuickTransformOptions = {}) {
  const settings = await loadSettings();
  if (settings.mode === 'saas' && (!settings.workerUrl || !settings.token)) {
    throw new Error('请先到「设置 → AI 模型」填写你的模型 API Key，或配置完整的云端服务地址与口令。');
  }

  const { note } = await fetchGitHubRepoAnalysis(repoInput, { githubToken: settings.githubToken });
  return transformCapturedPost(note, settings, {
    ...options,
    skill: options.skill ?? 'github-deep-dive',
  });
}
