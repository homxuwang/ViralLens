import { browser } from 'wxt/browser';
import type { NoteContent } from './models';
import { githubRepoSlug } from './page-context';
import { appendDebugLog, sanitizeUrlForLog } from './debug-log';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  slug: string;
  repoUrl: string;
}

export interface GitHubRepoSummary {
  slug: string;
  repoUrl: string;
  description: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  license: string | null;
  defaultBranch: string;
  topics: string[];
  homepage: string | null;
  pushedAt: string | null;
  languages: Array<{ name: string; percent: number }>;
  latestRelease: { tag: string; publishedAt: string | null; summary: string } | null;
  treeFileCount: number;
  manifestFilesRead: string[];
  images: string[];
}

export interface GitHubRepoAnalysisResult {
  note: NoteContent;
  summary: GitHubRepoSummary;
}

// Inspired by repomix & gitingest ignore rules: filter out build noise, lockfiles, vendored deps & binary blobs.
const IGNORED_PATH_SEGMENTS_RE = /(?:^|\/)(?:node_modules|\.git|\.github\/workflows|\.vscode|\.idea|dist|build|out|\.next|\.nuxt|\.output|coverage|target|vendor|venv|\.venv|__pycache__|\.pytest_cache|Pods|\.gradle|third_party|assets\/fonts)(?:\/|$)/i;
const IGNORED_FILE_EXT_RE = /\.(?:lock|png|jpe?g|gif|webp|avif|ico|svg|mp4|mov|webm|mp3|wav|pdf|zip|tar|gz|woff2?|ttf|eot|exe|dll|so|dylib|pyc|class|map|min\.js|min\.css)$/i;
const IGNORED_LOCKFILE_RE = /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/i;

const BADGE_URL_RE = /(?:img\.shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.|circleci\.com|star-history\.com|api\.star-history\.com|trendshift\.io|ossinsight\.io|repobeats\.axiom\.co|\/actions\/workflows\/[^/]+\/badge\.svg|\/badge\.svg(?:\?|$)|\.svg(?:\?|$))/i;

// Priority manifest & architecture config files to inspect for accurate tech stack & deployment understanding.
const KEY_MANIFEST_PRIORITY: RegExp[] = [
  /^package\.json$/i,
  /^pyproject\.toml$/i,
  /^Cargo\.toml$/i,
  /^go\.mod$/i,
  /^pom\.xml$/i,
  /^build\.gradle(?:\.kts)?$/i,
  /^requirements\.txt$/i,
  /^docker-compose\.ya?ml$/i,
  /^compose\.ya?ml$/i,
  /^Dockerfile$/i,
  /^pnpm-workspace\.yaml$/i,
  /^Makefile$/i,
  /^(?:apps|packages|src)\/[^/]+\/package\.json$/i,
  /^(?:wxt|next|vite|nuxt|astro)\.config\.(?:ts|js|mjs|cjs)$/i,
];

const GITHUB_API_ORIGINS = ['https://api.github.com/*', 'https://raw.githubusercontent.com/*'];

export function parseGitHubRepoInput(raw: string): ParsedGitHubRepo | null {
  const trimmed = raw.trim().replace(/^@/, '');
  if (!trimmed) return null;

  // Support shorthand `owner/repo` or `github.com/owner/repo` or full HTTPS URL.
  let candidateUrl = trimmed;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(trimmed)) {
    candidateUrl = `https://github.com/${trimmed.replace(/\.git$/i, '')}`;
  } else if (/^(?:www\.)?github\.com\//i.test(trimmed)) {
    candidateUrl = `https://${trimmed}`;
  }

  let slug = githubRepoSlug(candidateUrl);
  if (!slug) {
    // Handle trailing `.git` on full URLs like `https://github.com/owner/repo.git`.
    const cleaned = candidateUrl.replace(/\.git(?:[?#].*)?$/i, '');
    slug = githubRepoSlug(cleaned);
  }
  if (!slug) return null;

  const cleanSlug = slug.replace(/\.git$/i, '');
  const [owner, repo] = cleanSlug.split('/');
  if (!owner || !repo) return null;
  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
    repoUrl: `https://github.com/${owner}/${repo}`,
  };
}

export async function authorizeGitHubApi(): Promise<void> {
  if (typeof browser.permissions?.contains === 'function') {
    const already = await browser.permissions.contains({ origins: GITHUB_API_ORIGINS }).catch(() => false);
    if (already) return;
  }
  if (typeof browser.permissions?.request === 'function') {
    const granted = await browser.permissions.request({ origins: GITHUB_API_ORIGINS }).catch(() => false);
    if (!granted) {
      throw new Error('未授予 GitHub 公开接口访问权限（api.github.com / raw.githubusercontent.com）');
    }
  }
}

export function filterAndFormatRepoTree(paths: string[], maxEntries = 110): string {
  const filtered = paths
    .filter(p => p && !IGNORED_PATH_SEGMENTS_RE.test(p) && !IGNORED_FILE_EXT_RE.test(p) && !IGNORED_LOCKFILE_RE.test(p))
    .sort((a, b) => {
      const depthA = a.split('/').length;
      const depthB = b.split('/').length;
      if (depthA !== depthB) return depthA - depthB;
      return a.localeCompare(b);
    });

  if (!filtered.length) return '';
  const selected = filtered.slice(0, maxEntries);
  const lines = selected.map(p => `- ${p}`);
  if (filtered.length > maxEntries) {
    lines.push(`- ...（其余 ${filtered.length - maxEntries} 个代码文件已省略）`);
  }
  return lines.join('\n');
}

export function selectKeyManifestPaths(paths: string[], maxFiles = 4): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const pattern of KEY_MANIFEST_PRIORITY) {
    for (const p of paths) {
      if (picked.length >= maxFiles) return picked;
      if (seen.has(p) || IGNORED_PATH_SEGMENTS_RE.test(p)) continue;
      if (pattern.test(p)) {
        seen.add(p);
        picked.push(p);
      }
    }
  }
  return picked;
}

function resolveReadmeImageUrl(rawSrc: string, owner: string, repo: string, branch: string): string | null {
  const trimmed = rawSrc.trim().replace(/^<|>$/g, '');
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('#')) return null;

  let resolved = '';
  if (/^https?:\/\//i.test(trimmed)) {
    // Convert GitHub blob image links (`github.com/o/r/blob/main/a.png`) to raw URLs so they render & upload cleanly.
    const blobMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^?#]+)/i);
    if (blobMatch) {
      resolved = `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}`;
    } else {
      resolved = trimmed;
    }
  } else if (trimmed.startsWith('//')) {
    resolved = `https:${trimmed}`;
  } else {
    const cleanRel = trimmed.replace(/^\.?\//, '');
    if (!cleanRel) return null;
    resolved = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${cleanRel}`;
  }

  try {
    const u = new URL(resolved);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (BADGE_URL_RE.test(u.href)) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function extractReadmeImages(markdown: string, owner: string, repo: string, branch: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const resolved = resolveReadmeImageUrl(raw, owner, repo, branch);
    if (!resolved || seen.has(resolved)) return;
    seen.add(resolved);
    urls.push(resolved);
  };

  // 1. Markdown image syntax: ![alt](url "optional title")
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g)) {
    if (match[1]) add(match[1]);
  }
  // 2. HTML <img src="..."> tags commonly used in centered GitHub README headers/demos.
  for (const match of markdown.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (match[1]) add(match[1]);
  }

  return urls.slice(0, 9);
}

function decodeBase64Utf8(rawBase64: string): string {
  const clean = rawBase64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function buildGitHubHeaders(token?: string, accept = 'application/vnd.github+json'): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const cleanToken = (token ?? '').trim();
  if (cleanToken) {
    headers.Authorization = `Bearer ${cleanToken}`;
  }
  return headers;
}

async function fetchGitHubJson<T>(url: string, token?: string): Promise<T> {
  const res = await fetch(url, {
    headers: buildGitHubHeaders(token),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404) {
    throw new Error('找不到该 GitHub 公开仓库（可能是私有仓库或地址拼写有误）');
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || res.status === 429) {
      throw new Error('GitHub 公开接口触发限流（匿名每小时 60 次）。可稍后再试，或在「设置 → AI 模型 → GitHub 仓库解析 Token」填入个人只读 Token 提升至 5000 次/小时。');
    }
    throw new Error(`GitHub 接口拒绝访问（HTTP ${res.status}），若为私有仓库请在设置中填写 GitHub Token。`);
  }
  if (!res.ok) {
    throw new Error(`GitHub 接口返回 HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function fetchOptionalJson<T>(url: string, token?: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: buildGitHubHeaders(token),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchRawFile(owner: string, repo: string, branch: string, path: string, token?: string): Promise<string | null> {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  // Prefer raw.githubusercontent.com for public repos (does not consume REST API rate limit!).
  if (!token?.trim()) {
    try {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${encodedPath}`;
      const res = await fetch(rawUrl, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return await res.text();
    } catch {
      // Fall back to GitHub contents API below.
    }
  }
  try {
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(apiUrl, {
      headers: buildGitHubHeaders(token, 'application/vnd.github.raw+json'),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return await res.text();
  } catch {
    // Ignore single optional manifest read failure.
  }
  return null;
}

interface RepoApiResponse {
  full_name?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  default_branch?: string;
  topics?: string[];
  homepage?: string | null;
  pushed_at?: string | null;
  created_at?: string | null;
  license?: { spdx_id?: string | null; name?: string | null } | null;
}

interface TreeApiResponse {
  tree?: Array<{ path?: string; type?: string }>;
}

interface ReleaseApiResponse {
  tag_name?: string;
  name?: string;
  published_at?: string;
  body?: string;
}

interface ReadmeApiResponse {
  content?: string;
  encoding?: string;
}

export async function fetchGitHubRepoAnalysis(
  input: string,
  options: { githubToken?: string } = {},
): Promise<GitHubRepoAnalysisResult> {
  const parsed = parseGitHubRepoInput(input);
  if (!parsed) {
    throw new Error('请输入有效的 GitHub 公开仓库地址（例如 https://github.com/owner/repo 或 owner/repo）');
  }
  const { owner, repo, slug, repoUrl } = parsed;
  const token = options.githubToken?.trim() || undefined;
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`;

  void appendDebugLog({
    level: 'info',
    scope: 'extract',
    summary: `开始深度解析 GitHub 仓库：${slug}`,
    detail: sanitizeUrlForLog(apiBase),
  });

  const repoData = await fetchGitHubJson<RepoApiResponse>(apiBase, token);
  const defaultBranch = repoData.default_branch || 'main';

  const [langsRaw, releaseRaw, treeRaw, readmeApi] = await Promise.all([
    fetchOptionalJson<Record<string, number>>(`${apiBase}/languages`, token),
    fetchOptionalJson<ReleaseApiResponse>(`${apiBase}/releases/latest`, token),
    fetchOptionalJson<TreeApiResponse>(`${apiBase}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`, token),
    fetchOptionalJson<ReadmeApiResponse>(`${apiBase}/readme`, token),
  ]);

  const langEntries = Object.entries(langsRaw ?? {}).filter(([, bytes]) => typeof bytes === 'number' && bytes > 0);
  const totalBytes = langEntries.reduce((sum, [, bytes]) => sum + bytes, 0);
  const languages = totalBytes > 0
    ? langEntries
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, bytes]) => ({ name, percent: Math.max(1, Math.round((bytes / totalBytes) * 100)) }))
    : [];

  const filePaths = (treeRaw?.tree ?? [])
    .filter(item => item.type === 'blob' && typeof item.path === 'string')
    .map(item => item.path as string);

  const formattedTree = filterAndFormatRepoTree(filePaths, 110);
  const manifestPaths = selectKeyManifestPaths(filePaths, 4);

  const manifestSnippets = (
    await Promise.all(
      manifestPaths.map(async path => {
        const text = await fetchRawFile(owner, repo, defaultBranch, path, token);
        if (!text?.trim()) return null;
        return { path, snippet: text.trim().slice(0, 2200) };
      }),
    )
  ).filter((item): item is { path: string; snippet: string } => Boolean(item));

  let readmeText = '';
  if (readmeApi?.content && readmeApi.encoding === 'base64') {
    try {
      readmeText = decodeBase64Utf8(readmeApi.content);
    } catch {
      readmeText = '';
    }
  }
  if (!readmeText) {
    readmeText = (await fetchRawFile(owner, repo, defaultBranch, 'README.md', token)) ?? '';
  }

  const images = readmeText ? extractReadmeImages(readmeText, owner, repo, defaultBranch) : [];
  const license = repoData.license?.spdx_id && repoData.license.spdx_id !== 'NOASSERTION'
    ? repoData.license.spdx_id
    : repoData.license?.name ?? null;
  const topics = Array.isArray(repoData.topics) ? repoData.topics.slice(0, 10) : [];
  const latestRelease = releaseRaw?.tag_name
    ? {
        tag: releaseRaw.tag_name,
        publishedAt: releaseRaw.published_at ?? null,
        summary: (releaseRaw.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 320),
      }
    : null;

  const metaLines = [
    `项目名称：${slug}`,
    `开源地址：${repoUrl}`,
    repoData.homepage ? `项目官网 / Demo：${repoData.homepage}` : '',
    repoData.description ? `一句话简介：${repoData.description}` : '',
    `GitHub Stars：${repoData.stargazers_count ?? 0} · Forks：${repoData.forks_count ?? 0} · Open Issues：${repoData.open_issues_count ?? 0}`,
    license ? `开源协议：${license}` : '开源协议：仓库未明确标注',
    languages.length ? `代码语言占比：${languages.map(l => `${l.name} ${l.percent}%`).join(' / ')}` : '',
    topics.length ? `项目标签：${topics.join(', ')}` : '',
    repoData.pushed_at ? `最近代码更新：${repoData.pushed_at.slice(0, 10)}` : '',
    latestRelease ? `最新版本：${latestRelease.tag}${latestRelease.publishedAt ? ` (${latestRelease.publishedAt.slice(0, 10)})` : ''}${latestRelease.summary ? ` — ${latestRelease.summary}` : ''}` : '',
  ].filter(Boolean).join('\n');

  const sections: string[] = [metaLines];
  if (formattedTree) {
    sections.push(`真实仓库目录结构（共扫描 ${filePaths.length} 个文件，用于准确拆解架构与核心模块）：\n${formattedTree}`);
  }
  if (manifestSnippets.length) {
    sections.push(
      `核心配置文件摘录（用于判断真实技术栈、依赖与部署方式）：\n${manifestSnippets
        .map(m => `### ${m.path}\n\`\`\`\n${m.snippet}\n\`\`\``)
        .join('\n\n')}`,
    );
  }
  if (readmeText.trim()) {
    sections.push(`README 原文节选：\n${readmeText.trim().slice(0, 12000)}`);
  }

  const content = sections.join('\n\n');
  const note: NoteContent = {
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
    publishedAt: repoData.pushed_at ?? null,
    metrics: {
      likes: repoData.stargazers_count ?? null,
      collects: repoData.forks_count ?? null,
      comments: repoData.open_issues_count ?? null,
      shares: null,
    },
    extractionMethod: 'visible-dom',
    extractionConfidence: 'medium',
    capturedAt: new Date().toISOString(),
  };

  const summary: GitHubRepoSummary = {
    slug,
    repoUrl,
    description: repoData.description ?? null,
    stars: repoData.stargazers_count ?? 0,
    forks: repoData.forks_count ?? 0,
    openIssues: repoData.open_issues_count ?? 0,
    license,
    defaultBranch,
    topics,
    homepage: repoData.homepage ?? null,
    pushedAt: repoData.pushed_at ?? null,
    languages,
    latestRelease,
    treeFileCount: filePaths.length,
    manifestFilesRead: manifestSnippets.map(m => m.path),
    images,
  };

  void appendDebugLog({
    level: 'info',
    scope: 'extract',
    summary: `GitHub 仓库深度解析完成：${slug}（${filePaths.length} 文件 · ${manifestSnippets.length} 配置 · ${images.length} 截图）`,
  });

  return { note, summary };
}
