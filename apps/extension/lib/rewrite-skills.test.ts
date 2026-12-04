import { describe, expect, it } from 'vitest';
import {
  getRewriteSkillInstructions,
  REWRITE_SKILL_CATALOG,
  resolveRewriteSkill,
} from './rewrite-skills';
import { buildQuickTransformPrompt } from './quick-rewrite';

describe('内置开源写作技能包（rewrite-skills）', () => {
  it('auto 模式根据来源与目标平台自动匹配最合适的开源 Skill', () => {
    expect(resolveRewriteSkill('auto', 'github', 'wechat')).toBe('github-deep-dive');
    expect(resolveRewriteSkill('auto', 'github', 'xiaohongshu')).toBe('github-deep-dive');
    expect(resolveRewriteSkill('auto', 'x', 'wechat')).toBe('wechat-indie-tech');
    expect(resolveRewriteSkill('auto', 'wechat', 'xiaohongshu')).toBe('xhs-real-share');
    expect(resolveRewriteSkill('auto', 'web', 'x')).toBe('x-hook-thread');
    expect(resolveRewriteSkill('baoyu-editorial', 'web', 'wechat')).toBe('baoyu-editorial');
  });

  it('支持将开源 Skill 规则注入一键改写提示词，且目录包含 6 套可用技能', () => {
    expect(REWRITE_SKILL_CATALOG.length).toBeGreaterThanOrEqual(7);
    const githubSkill = getRewriteSkillInstructions('auto', 'github', 'wechat');
    expect(githubSkill.resolvedId).toBe('github-deep-dive');
    expect(githubSkill.instructions).toContain('真实架构与核心模块拆解');

    const prompt = buildQuickTransformPrompt(
      {
        platform: 'github',
        title: 'demo/tool',
        content: '项目介绍与目录结构',
        author: 'demo',
        sourceUrl: 'https://github.com/demo/tool',
      },
      { action: 'rewrite', target: 'wechat', level: 'medium', skill: 'auto' },
    );
    expect(prompt).toContain('开源项目深度解读');
    expect(prompt).toContain('面向人群');
  });
});
