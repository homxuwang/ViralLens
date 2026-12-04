// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('wxt/browser', () => ({
  browser: {
    permissions: {
      contains: vi.fn().mockResolvedValue(true),
      request: vi.fn().mockResolvedValue(true),
    },
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({}),
        set: vi.fn().mockResolvedValue(undefined),
      },
    },
  },
}));

import {
  extractReadmeImages,
  fetchGitHubRepoAnalysis,
  filterAndFormatRepoTree,
  parseGitHubRepoInput,
  selectKeyManifestPaths,
} from './github-repo';

afterEach(() => vi.unstubAllGlobals());

describe('GitHub 公开仓库深度解析引擎（github-repo）', () => {
  it('支持完整链接、.git 链接、无协议地址与 owner/repo 简写，并拒绝非仓库保留路径', () => {
    expect(parseGitHubRepoInput('https://github.com/homxuwang/ViralLens')).toEqual({
      owner: 'homxuwang',
      repo: 'ViralLens',
      slug: 'homxuwang/ViralLens',
      repoUrl: 'https://github.com/homxuwang/ViralLens',
    });
    expect(parseGitHubRepoInput('homxuwang/ViralLens')).toMatchObject({ slug: 'homxuwang/ViralLens' });
    expect(parseGitHubRepoInput('github.com/homxuwang/ViralLens.git')).toMatchObject({ slug: 'homxuwang/ViralLens' });
    expect(parseGitHubRepoInput('https://github.com/trending')).toBeNull();
    expect(parseGitHubRepoInput('not-a-repo')).toBeNull();
  });

  it('过滤 node_modules/锁文件/二进制资源并优先挑出核心架构配置文件', () => {
    const paths = [
      'README.md',
      'package.json',
      'pnpm-lock.yaml',
      'Dockerfile',
      'node_modules/react/index.js',
      'apps/extension/package.json',
      'apps/extension/lib/ai.ts',
      'docs/screenshot.png',
    ];
    const tree = filterAndFormatRepoTree(paths);
    expect(tree).toContain('package.json');
    expect(tree).toContain('apps/extension/lib/ai.ts');
    expect(tree).not.toContain('node_modules');
    expect(tree).not.toContain('pnpm-lock.yaml');
    expect(tree).not.toContain('screenshot.png');

    expect(selectKeyManifestPaths(paths, 3)).toEqual([
      'package.json',
      'Dockerfile',
      'apps/extension/package.json',
    ]);
  });

  it('把 README 相对路径截图与 blob 链接转为高清 raw 链接，同时过滤徽章图标', () => {
    const md = [
      '![license](https://img.shields.io/badge/license-Apache2-blue.svg)',
      '![demo](./docs/demo.png)',
      '<img src="https://github.com/homxuwang/ViralLens/blob/main/assets/arch.jpg" />',
      '![stars](https://api.star-history.com/svg?repos=homxuwang/ViralLens)',
    ].join('\n');

    expect(extractReadmeImages(md, 'homxuwang', 'ViralLens', 'main')).toEqual([
      'https://raw.githubusercontent.com/homxuwang/ViralLens/main/docs/demo.png',
      'https://raw.githubusercontent.com/homxuwang/ViralLens/main/assets/arch.jpg',
    ]);
  });

  it('通过公开 GitHub API 拉取元数据、语言占比、目录树、配置文件与 README 组装深度素材', async () => {
    const readmeContent = '# DemoTool\n\n让开发者省一半时间。\n\n![界面预览](./docs/ui.png)';
    const readmeBase64 = btoa(unescape(encodeURIComponent(readmeContent)));

    const fetcher = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://api.github.com/repos/demo/tool') {
        return Promise.resolve(Response.json({
          full_name: 'demo/tool',
          description: '本地优先的效率引擎',
          stargazers_count: 1520,
          forks_count: 180,
          open_issues_count: 12,
          default_branch: 'main',
          topics: ['ai', 'typescript'],
          homepage: 'https://demo.example.com',
          pushed_at: '2026-12-01T00:00:00Z',
          license: { spdx_id: 'MIT' },
        }));
      }
      if (url.endsWith('/languages')) {
        return Promise.resolve(Response.json({ TypeScript: 80000, CSS: 20000 }));
      }
      if (url.endsWith('/releases/latest')) {
        return Promise.resolve(Response.json({ tag_name: 'v1.4.0', published_at: '2026-11-30T00:00:00Z', body: '新增架构分析' }));
      }
      if (url.includes('/git/trees/main')) {
        return Promise.resolve(Response.json({
          tree: [
            { path: 'package.json', type: 'blob' },
            { path: 'src/index.ts', type: 'blob' },
            { path: 'node_modules/a/b.js', type: 'blob' },
          ],
        }));
      }
      if (url.endsWith('/readme')) {
        return Promise.resolve(Response.json({ content: readmeBase64, encoding: 'base64' }));
      }
      if (url.includes('raw.githubusercontent.com/demo/tool/main/package.json')) {
        return Promise.resolve(new Response('{"name":"demo-tool","dependencies":{"react":"^19.0.0"}}', { status: 200 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetcher);

    const { note, summary } = await fetchGitHubRepoAnalysis('demo/tool');
    expect(summary.slug).toBe('demo/tool');
    expect(summary.stars).toBe(1520);
    expect(summary.license).toBe('MIT');
    expect(summary.languages).toEqual([
      { name: 'TypeScript', percent: 80 },
      { name: 'CSS', percent: 20 },
    ]);
    expect(summary.manifestFilesRead).toEqual(['package.json']);
    expect(note.platform).toBe('github');
    expect(note.content).toContain('TypeScript 80% / CSS 20%');
    expect(note.content).toContain('src/index.ts');
    expect(note.content).toContain('"react":"^19.0.0"');
    expect(note.content).toContain('v1.4.0');
    expect(note.images).toEqual(['https://raw.githubusercontent.com/demo/tool/main/docs/ui.png']);
  });

  it('遇到 GitHub 匿名限流 403 时给出清晰的 Token 配置引导', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('rate limit', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })),
    );
    await expect(fetchGitHubRepoAnalysis('demo/tool')).rejects.toThrow(/5000 次\/小时/);
  });
});
