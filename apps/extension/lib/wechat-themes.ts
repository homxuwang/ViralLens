import type { ResolvedWechatTheme, WechatTheme } from './export';

export interface WechatThemeMeta {
  id: WechatTheme;
  label: string;
  tagline: string;
  source: 'smart' | 'wenyan' | 'virallens';
  hlThemeId: string;
  coverGradient: [string, string];
}

export const WECHAT_THEME_CATALOG: WechatThemeMeta[] = [
  {
    id: 'auto',
    label: '智能自动匹配（推荐）',
    tagline: '根据文章题材自动挑选最搭的开源排版主题',
    source: 'smart',
    hlThemeId: 'solarized-light',
    coverGradient: ['#184237', '#2b6e5b'],
  },
  {
    id: 'phycat',
    label: '物理猫 · 薄荷（文颜）',
    tagline: '薄荷绿清晰层级，适合 AI / 开源 / 技术干货',
    source: 'wenyan',
    hlThemeId: 'github',
    coverGradient: ['#0b6b53', '#1ca883'],
  },
  {
    id: 'lapis',
    label: '青金商务（文颜）',
    tagline: '冷蓝极简克制，适合商业洞察 / 行业深度分析',
    source: 'wenyan',
    hlThemeId: 'github',
    coverGradient: ['#1b3f73', '#3569b5'],
  },
  {
    id: 'pie',
    label: '少数派杂志（文颜）',
    tagline: '现代杂志质感，适合工具评测 / 效率工作流',
    source: 'wenyan',
    hlThemeId: 'atom-one-dark',
    coverGradient: ['#8f231b', '#d9483b'],
  },
  {
    id: 'orangeheart',
    label: '橙心暖意（文颜）',
    tagline: '暖橙温润排版，适合人物故事 / 职场观点',
    source: 'wenyan',
    hlThemeId: 'solarized-light',
    coverGradient: ['#b84333', '#ef7060'],
  },
  {
    id: 'rainbow',
    label: '彩虹清新（文颜）',
    tagline: '轻快明亮配色，适合实用清单 / 攻略教程',
    source: 'wenyan',
    hlThemeId: 'github',
    coverGradient: ['#1d4ed8', '#0ea5e9'],
  },
  {
    id: 'maize',
    label: '玉米暖黄（文颜）',
    tagline: '柔和纸感暖黄，适合读书笔记 / 成长复盘',
    source: 'wenyan',
    hlThemeId: 'solarized-light',
    coverGradient: ['#8f5e06', '#d49a24'],
  },
  {
    id: 'purple',
    label: '紫韵优雅（文颜）',
    tagline: '淡雅紫调留白，适合设计审美 / 文化随笔',
    source: 'wenyan',
    hlThemeId: 'github',
    coverGradient: ['#4f3585', '#8767cc'],
  },
  {
    id: 'default',
    label: '经典默认（文颜）',
    tagline: '通用长文排版，耐看稳妥不挑题材',
    source: 'wenyan',
    hlThemeId: 'solarized-light',
    coverGradient: ['#166534', '#22c55e'],
  },
  {
    id: 'wechat-green',
    label: '深绿质感（经典）',
    tagline: 'ViralLens 经典深绿，克制清晰',
    source: 'virallens',
    hlThemeId: 'github',
    coverGradient: ['#184237', '#2b6e5b'],
  },
  {
    id: 'minimal',
    label: '极简黑白（经典）',
    tagline: '纯黑白极简风，突出文字本身',
    source: 'virallens',
    hlThemeId: 'github',
    coverGradient: ['#18181b', '#3f3f46'],
  },
];

export const WECHAT_THEME_MAP: Record<WechatTheme, WechatThemeMeta> = Object.fromEntries(
  WECHAT_THEME_CATALOG.map(item => [item.id, item]),
) as Record<WechatTheme, WechatThemeMeta>;

export interface ThemeRecommendation {
  theme: ResolvedWechatTheme;
  label: string;
  reason: string;
}

export function recommendWechatTheme(markdown: string): ThemeRecommendation {
  const text = markdown.trim();
  const hasCodeFence = /```[\s\S]*?```/.test(text);
  const techHits = (text.match(/github|开源|仓库|代码|api|sdk|模型|agent|llm|ai|插件|部署|终端|cli|python|typescript|docker|算法/gi) ?? []).length;
  const businessHits = (text.match(/商业|市场|财报|营收|增长|策略|复盘|行业|竞争|赛道|数据|趋势|组织|管理|架构/gi) ?? []).length;
  const reviewHits = (text.match(/评测|测评|上手|体验|效率|工具|工作流|workflow|对比|推荐|神器|产品|插件|app/gi) ?? []).length;
  const storyHits = (text.match(/故事|职场|人生|感悟|思考|焦虑|成长|采访|对话|观点|情绪|心态|亲历|朋友/gi) ?? []).length;
  const guideHits = (text.match(/清单|攻略|步骤|教程|指南|避坑|方法|技巧|入门|保姆级|一文看懂/gi) ?? []).length;
  const designHits = (text.match(/设计|审美|读书|书评|电影|艺术|文学|美学|建筑|摄影|字体|排版/gi) ?? []).length;

  let theme: ResolvedWechatTheme = 'wechat-green';
  let reason = '通用深度长文，选用耐读的深绿质感风格';

  if (hasCodeFence || techHits >= 3) {
    theme = 'phycat';
    reason = hasCodeFence
      ? '检测到代码块与技术内容，选用层次清晰的「物理猫 · 薄荷」'
      : '识别为 AI / 开源技术类文章，选用「物理猫 · 薄荷」';
  } else if (reviewHits >= 3) {
    theme = 'pie';
    reason = '识别为工具评测 / 效率体验类文章，选用「少数派杂志」';
  } else if (businessHits >= 3) {
    theme = 'lapis';
    reason = '识别为商业洞察 / 行业分析类文章，选用「青金商务」';
  } else if (guideHits >= 2) {
    theme = 'rainbow';
    reason = '识别为清单攻略 / 实用教程类文章，选用「彩虹清新」';
  } else if (designHits >= 2) {
    theme = 'purple';
    reason = '识别为设计审美 / 读书随笔类文章，选用「紫韵优雅」';
  } else if (storyHits >= 2) {
    theme = 'orangeheart';
    reason = '识别为职场观点 / 人物故事类文章，选用「橙心暖意」';
  }

  return {
    theme,
    label: WECHAT_THEME_MAP[theme].label,
    reason,
  };
}

export function resolveWechatTheme(
  theme: WechatTheme,
  markdown = '',
): { theme: ResolvedWechatTheme; reason: string } {
  if (theme === 'auto') {
    const rec = recommendWechatTheme(markdown);
    return { theme: rec.theme, reason: rec.reason };
  }
  return {
    theme,
    reason: WECHAT_THEME_MAP[theme]?.tagline ?? '',
  };
}
