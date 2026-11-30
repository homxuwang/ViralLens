const GITHUB_RESERVED_ROOTS = new Set([
  'about', 'account', 'codespaces', 'collections', 'contact', 'customer-stories',
  'enterprise', 'events', 'explore', 'features', 'issues', 'login', 'logout',
  'marketplace', 'new', 'notifications', 'organizations', 'orgs', 'pricing',
  'pulls', 'readme', 'search', 'security', 'sessions', 'settings', 'signup',
  'sponsors', 'stars', 'team', 'topics', 'trending', 'users', 'watching',
]);

export function githubRepoSlug(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return;
    const [owner, repo, sub] = parts;
    if (!owner || !repo || GITHUB_RESERVED_ROOTS.has(owner.toLowerCase())) return;
    if (sub && !['tree', 'blob', 'releases'].includes(sub)) return;
    return `${owner}/${repo.replace(/\.git$/, '')}`;
  } catch { return; }
}

export function classifyPage(raw: string) {
  const unknown = { platform: 'unknown', kind: 'unsupported', label: '暂不支持的页面' } as const;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return unknown;
    if (xPostId(url.href)) return { platform: 'x', kind: 'post', label: 'X · 帖子' };
    if (githubRepoSlug(url.href)) return { platform: 'github', kind: 'repo', label: 'GitHub · 开源项目' };
    if (url.hostname === 'www.xiaohongshu.com') {
      if (/^\/user\/profile\/[^/]+/.test(url.pathname)) return { platform: 'xiaohongshu', kind: 'creator', label: '小红书 · 博主主页' };
      if (/^\/(explore|discovery\/item)\/[^/]+/.test(url.pathname)) return { platform: 'xiaohongshu', kind: 'note', label: '小红书 · 笔记' };
    }
    if (url.hostname === 'mp.weixin.qq.com' && (/^\/s\/[^/]+/.test(url.pathname) || (url.pathname === '/s' && url.searchParams.has('__biz')))) return { platform: 'wechat', kind: 'article', label: '微信公众号 · 文章' };
    return unknown;
  } catch { return unknown; }
}

export function xPostId(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(url.hostname)) return;
    return url.pathname.match(/^\/(?:i\/web|[A-Za-z0-9_]+)\/status\/(\d+)(?:\/|$)/)?.[1];
  } catch { return; }
}

const KNOWN_PLATFORM_HOSTS = new Set([
  'www.xiaohongshu.com',
  'mp.weixin.qq.com',
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'github.com',
]);

export function isKnownPlatformHost(raw: string): boolean {
  try {
    return KNOWN_PLATFORM_HOSTS.has(new URL(raw).hostname);
  } catch { return false; }
}

export function isReadableWebUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch { return false; }
}
