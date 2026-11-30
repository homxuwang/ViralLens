// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  recommendWechatTheme,
  renderWechatArticleHtml,
  WECHAT_THEME_CATALOG,
} from './wechat-formatter';

describe('开源「文颜」(@wenyan-md/core) 微信公众号智能排版引擎', () => {
  it('按文章题材智能推荐合适的排版主题', () => {
    const tech = recommendWechatTheme('## 开源项目部署\n\n```ts\nconst ok = true;\n```\n支持 GitHub 与 API 调用。');
    expect(tech.theme).toBe('phycat');
    expect(tech.reason).toContain('物理猫');

    const business = recommendWechatTheme('## 行业商业复盘\n\n从财报营收、市场增长策略和组织竞争趋势看核心赛道。');
    expect(business.theme).toBe('lapis');

    const review = recommendWechatTheme('## 效率工具上手测评\n\n这款插件工作流体验对比同类产品非常顺手。');
    expect(review.theme).toBe('pie');

    const story = recommendWechatTheme('## 职场成长感悟\n\n和一位朋友聊完人生心态与亲历故事后的思考。');
    expect(story.theme).toBe('orangeheart');

    const guide = recommendWechatTheme('## 新手保姆级攻略清单\n\n一文看懂避坑步骤与入门指南。');
    expect(guide.theme).toBe('rainbow');
  });

  it('通过 @wenyan-md/core 渲染表格、代码高亮、外链文末脚注，并满足微信 2026 规范与 XSS 安全清洗', async () => {
    const md = [
      '## 核心亮点',
      '',
      '查看 [项目主页](https://github.com/homxuwang/ViralLens) 与 [恶意链接](javascript:alert(1))。',
      '',
      '<script>window.__xss = 1;</script><img src="https://cdn.example.com/a.png" onerror="alert(1)" />',
      '',
      '| 能力 | 状态 |',
      '| --- | --- |',
      '| 文颜主题 | 已集成 |',
      '',
      '```ts',
      'const greeting = "hello wechat";',
      '```',
    ].join('\n');

    const result = await renderWechatArticleHtml(md, {
      theme: 'auto',
      footnoteLinks: true,
      macCodeBlock: true,
    });

    expect(result.engine).toBe('wenyan');
    expect(result.resolvedTheme).toBe('phycat');
    expect(result.html).toContain('data-provider="ViralLens-WenYan"');
    // Tables and syntax-highlighted code blocks are rendered with inline styles.
    expect(result.html).toContain('<table');
    expect(result.html).toContain('文颜主题');
    expect(result.html).toContain('<pre');
    expect(result.html).toContain('white-space: pre-wrap');
    expect(result.html).toContain('word-break: break-word');
    // External links are converted into WeChat-friendly footnotes.
    expect(result.html).toContain('https://github.com/homxuwang/ViralLens');
    // XSS payloads must be completely stripped.
    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('onerror');
    expect(result.html).not.toContain('javascript:');
    // Non-code root section omits custom font-family per WeChat 2026 plugin_spec.html.
    expect(result.html).not.toMatch(/<section[^>]*style="[^"]*font-family/i);
  });

  it('支持全部内置主题（文颜 8 套 + ViralLens 2 套经典）稳定渲染', async () => {
    const themes = WECHAT_THEME_CATALOG.map(t => t.id).filter(id => id !== 'auto');
    expect(themes.length).toBeGreaterThanOrEqual(10);

    for (const theme of ['default', 'orangeheart', 'lapis', 'pie', 'wechat-green', 'minimal'] as const) {
      const rendered = await renderWechatArticleHtml('## 标题\n\n这是一段 **重点** 测试正文。', { theme });
      expect(rendered.engine).toBe('wenyan');
      expect(rendered.resolvedTheme).toBe(theme);
      expect(rendered.html).toContain('重点');
    }
  });
});
