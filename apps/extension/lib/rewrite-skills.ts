import type { TargetPlatform } from './quick-rewrite';

export type RewriteSkillId =
  | 'auto'
  | 'default'
  | 'github-deep-dive'
  | 'wechat-indie-tech'
  | 'xhs-real-share'
  | 'x-hook-thread'
  | 'baoyu-editorial';

export type ResolvedRewriteSkillId = Exclude<RewriteSkillId, 'auto'>;

export interface RewriteSkillSpec {
  id: RewriteSkillId;
  label: string;
  tagline: string;
  sourceCredit?: string;
  instructions: string;
}

export const REWRITE_SKILL_CATALOG: RewriteSkillSpec[] = [
  {
    id: 'auto',
    label: '自动匹配技能（推荐）',
    tagline: 'GitHub 仓库自动用深度架构解读，其余按目标平台匹配最合适的开源写作 Skill',
    instructions: '',
  },
  {
    id: 'github-deep-dive',
    label: '开源项目深度解读（GitDiagram + DeepWiki）',
    tagline: '拆解核心特色、真实目录架构、面向人群与上手门槛，绝不瞎编代码细节',
    sourceCredit: 'ahmedkhaleel2004/gitdiagram & AsyncFuncAI/deepwiki-open (MIT)',
    instructions: [
      '【写作技能：开源项目深度解读（GitDiagram + DeepWiki 方法论）】',
      '1. 先说人话定性：开篇 2–3 句直接交代「它解决什么具体痛点 + 和常见方案最大的差异特色」，禁止假大空吹捧。',
      '2. 真实架构与核心模块拆解：严格依据提供的「目录树、语言占比与配置文件（package.json/pyproject.toml/Dockerfile 等）」讲清楚核心模块如何协作、技术栈选型为什么这么搭；未在素材出现的文件名/指标严禁编造。',
      '3. 面向人群与适用边界：明确写清「谁最适合用（典型场景）」以及「谁暂时不建议用 / 局限与前提（依赖、硬件、协议或学习成本）」。',
      '4. 上手与落地要点：提炼基于真实 README 的安装/运行关键步骤，指出最容易踩的坑。',
      '5. 文末保留真实 GitHub 仓库地址与开源协议信息，严禁输出「配图建议」「封面文案」等内部备注。',
    ].join('\n'),
  },
  {
    id: 'wechat-indie-tech',
    label: '公众号实测口语风（wechat-writing-skill）',
    tagline: '像懂行的朋友聊天：大白话、给具体细节与数字、轻度观点不居高临下',
    sourceCredit: 'Qson8/wechat-writing-skill (MIT)',
    instructions: [
      '【写作技能：公众号实测口语风（adapted from Qson8/wechat-writing-skill, MIT）】',
      '1. 大白话优先：能用一句平常话说清的绝不用术语堆砌，像跟一个做技术/效率的朋友当面聊实测体验。',
      '2. 开头钩子克制有效：用具体痛点、反常识对比或真实使用场景切入，严禁「今天给大家分享」「本文将介绍」「震惊！重磅！」等开场白。',
      '3. 实感与细节：多用原文里的具体数字、命令、界面现象或案例支撑观点，不空喊「颠覆认知 / 逆天 / 炸裂 / 遥遥领先」。',
      '4. 结尾给可执行落点：收尾克制自然，给读者一个立刻能试或值得思考的具体动作，不灌鸡汤、不做「总而言之」式教科书总结。',
    ].join('\n'),
  },
  {
    id: 'xhs-real-share',
    label: '小红书活人实测 + 违禁词自检（rednote-skill）',
    tagline: '守住真实判断与场景感、自然短段口语、自动避开平台敏感/极限词',
    sourceCredit: 'aislinn-yang/rednote-writing-skill (MIT) & JuneYaooo/xhs-writer-skill (Apache-2.0)',
    instructions: [
      '【写作技能：小红书活人实测（adapted from rednote-writing-skill & xhs-writer-skill）】',
      '1. 守判断不守原话：像真人在分享刚刚折腾完的真实体验或踩坑心得，有具体场景和主观判断，不做中立说明书搬运。',
      '2. 移动端呼吸感：每段 1–3 句、重点前置，全文最多点缀 0–3 个自然 emoji，严禁每行开头塞图标或机械列「1. 2. 3. 4. 5.」八股清单。',
      '3. 平台安全与违禁词自检：严禁出现极限/引流高风险词（如「全网第一」「绝对有效」「永久免费」「稳赚」「吊打」「必看」「私信领」），用客观实测口吻替代。',
      '4. 结尾留真实互动引子 + 3–5 个精准细分话题标签（#标签）。',
    ].join('\n'),
  },
  {
    id: 'x-hook-thread',
    label: 'X 高密度钩子串推（x-skills）',
    tagline: '首句抓眼球但不标题党、单条高密度短句、适合长内容拆编号串推',
    sourceCredit: 'sergebulaev/x-skills (MIT)',
    instructions: [
      '【写作技能：X 高密度钩子与串推（adapted from sergebulaev/x-skills, MIT）】',
      '1. 首句钩子（Scroll-stopper）：第一句直接抛出最硬核的事实、具体反差或痛点结果，不铺垫背景。',
      '2. 极简信息密度：删掉所有过渡废话和翻译腔，每条推文只讲 1 个核心点（1–3 句短句），善用具体数据、项目名与真实链接。',
      '3. 自适应单帖/串推：信息精炼输出 1 条单帖；信息丰富时拆成 3–6 条清晰编号串推（1/、2/……），最后一条给简洁总结与原链接，标签 0–2 个或不用。',
    ].join('\n'),
  },
  {
    id: 'baoyu-editorial',
    label: '结构化深度精读（baoyu-skills）',
    tagline: '提炼核心结论、清晰层次小标题、适当用对比表格或要点框提升可读性',
    sourceCredit: 'JimLiu/baoyu-skills (MIT)',
    instructions: [
      '【写作技能：结构化深度精读（adapted from JimLiu/baoyu-skills, MIT）】',
      '1. 结论先行：开篇先给 2–3 句高密度核心提要，让读者 15 秒判断值不值得深读。',
      '2. 结构清晰可扫读：用有信息量的小标题（##）串联逻辑，必要时用精简 Markdown 对比表或引用块突出关键差异与核心洞察。',
      '3. 严守事实与克制语气：信息来源完全基于原素材，不凭空扩写数据，行文干净利落、无 AI 套话。',
    ].join('\n'),
  },
  {
    id: 'default',
    label: '通用去 AI 味（默认基准）',
    tagline: '内置 shuorenhua / Humanizer-zh 规则，自然克制、忠实还原事实',
    sourceCredit: 'MrGeDiao/shuorenhua & op7418/Humanizer-zh (MIT)',
    instructions: '',
  },
];

export const REWRITE_SKILL_MAP: Record<RewriteSkillId, RewriteSkillSpec> = Object.fromEntries(
  REWRITE_SKILL_CATALOG.map(item => [item.id, item]),
) as Record<RewriteSkillId, RewriteSkillSpec>;

export function resolveRewriteSkill(
  skill: RewriteSkillId | undefined,
  sourcePlatform: string,
  target: TargetPlatform,
): ResolvedRewriteSkillId {
  if (skill && skill !== 'auto') return skill;
  if (sourcePlatform === 'github') return 'github-deep-dive';
  if (target === 'wechat') return 'wechat-indie-tech';
  if (target === 'xiaohongshu') return 'xhs-real-share';
  if (target === 'x') return 'x-hook-thread';
  return 'default';
}

export function getRewriteSkillInstructions(
  skill: RewriteSkillId | undefined,
  sourcePlatform: string,
  target: TargetPlatform,
): { resolvedId: ResolvedRewriteSkillId; label: string; instructions: string } {
  const resolvedId = resolveRewriteSkill(skill, sourcePlatform, target);
  const spec = REWRITE_SKILL_MAP[resolvedId];
  return {
    resolvedId,
    label: spec.label,
    instructions: spec.instructions,
  };
}
