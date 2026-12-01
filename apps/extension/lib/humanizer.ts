// Embedded Chinese De-AI writing & audit engine for ViralLens.
// Secondary-developed from MIT-licensed open-source projects:
// - MrGeDiao/shuorenhua (https://github.com/MrGeDiao/shuorenhua, MIT)
// - op7418/Humanizer-zh (https://github.com/op7418/Humanizer-zh, MIT)
// - pencil20388-eng/stop-slop-zh (https://github.com/pencil20388-eng/stop-slop-zh, MIT)

export type HumanizeMode = 'natural' | 'plain' | 'colloquial';

export const HUMANIZE_MODE_META: Record<HumanizeMode, { label: string; hint: string }> = {
  natural: {
    label: '说人话（推荐 · 去套话保事实）',
    hint: '删掉空泛铺垫、假对比、客服腔和内部备注，保留原事实与语气',
  },
  plain: {
    label: '写平实（去宣传腔 / 黑话）',
    hint: '把夸张吹捧与大厂黑话换成实在大白话，不拔高不煽情',
  },
  colloquial: {
    label: '公众号口语化（像朋友聊）',
    hint: '去掉公文腔、播音腔和编号体，改成手机好读的自然讲述节奏',
  },
};

export interface AiSmellHit {
  ruleId: string;
  category: string;
  label: string;
  count: number;
  samples: string[];
  advice: string;
  penalty: number;
}

export interface AiSmellAudit {
  score: number; // 0-100, higher = more human-like
  level: 'natural' | 'mild' | 'heavy';
  levelLabel: string;
  totalHits: number;
  hits: AiSmellHit[];
}

interface SmellRule {
  id: string;
  category: string;
  label: string;
  pattern: RegExp;
  minCount?: number;
  penaltyPerHit: number;
  maxPenalty: number;
  advice: string;
}

const SMELL_RULES: SmellRule[] = [
  {
    id: 'editorial-meta-leak',
    category: '草稿残留',
    label: '正文夹带「配图建议 / 封面文案」等内部备注',
    pattern: /(?:配图建议|插图建议|封面文案|封面图建议|封面建议|配图与封面建议|配图说明|配图提示)\s*[:：]/g,
    penaltyPerHit: 22,
    maxPenalty: 35,
    advice: '删除给作者看的内部配图/封面备注，不要放进公众号正文',
  },
  {
    id: 'ai-throat-clearing',
    category: '铺垫废话',
    label: '典型 AI 起跑式铺垫或总结套话',
    pattern: /在当今[^，。,\n]{0,14}(?:时代|背景下)|随着[^，。,\n]{0,14}(?:不断发展|快速推进|日新月异)|不可否认的是?|值得注意的是|需要指出的是|不容忽视的是|综上所述|总而言之|归根结底|让我们深入(?:探讨|看看|了解)|以下是你需要知道的|希望这对你有所帮助|让我们拭目以待/g,
    penaltyPerHit: 8,
    maxPenalty: 24,
    advice: '删去空洞铺垫和总结套话，直接抛具体事实、观察或结论',
  },
  {
    id: 'false-contrast',
    category: '公式化句式',
    label: '高频「不是……而是…… / 不仅是……更是……」假对比',
    pattern: /(?:不仅|不仅仅|不止|不只是)[^。！？\n]{1,28}(?:更是|而且是|还是)|不是[^。！？\n]{1,22}而是|与其说[^。！？\n]{1,22}不如说/g,
    minCount: 2,
    penaltyPerHit: 6,
    maxPenalty: 18,
    advice: '删掉只为抬高语气的假对比，直接说明它是什么、能做什么',
  },
  {
    id: 'inflated-buzzwords',
    category: '宣传腔与黑话',
    label: '空泛拔高词 / 大厂黑话',
    pattern: /赋能|全链路|闭环|抓手|底层逻辑|范式转移|全新范式|无缝衔接|彻底颠覆|划时代|里程碑式|重磅推出|震撼来袭|吊打|天花板级别|彰显了|充分体现了|至关重要|开启了[^，。,\n]{0,10}新时代|标志着[^，。,\n]{0,12}到来/g,
    penaltyPerHit: 6,
    maxPenalty: 22,
    advice: '把空泛黑话和宣传腔换成具体动作、真实表现或平常说法',
  },
  {
    id: 'rigid-sequence',
    category: '编号体节奏',
    label: '教科书式「首先/其次/再次/最后」或机械编号',
    pattern: /(?:^|\n)\s*(?:首先|其次|再次|最后|第一点|第二点|第三点)[，,、：:]/g,
    minCount: 2,
    penaltyPerHit: 5,
    maxPenalty: 14,
    advice: '改为自然段落过渡，按事情本身的先后或因果讲清楚',
  },
  {
    id: 'verb-padding',
    category: '中文翻译腔',
    label: '冗长「进行 + 动词」表达',
    pattern: /进行(?:了)?(?:全面|深入|系统|有效|进一步)?(?:测试|分析|调整|优化|处理|评估|梳理|探讨|讨论|操作|对比|验证|部署|管理)/g,
    minCount: 2,
    penaltyPerHit: 4,
    maxPenalty: 12,
    advice: '把「对 X 进行测试/调整」直接改成「测试 X / 调整 X」',
  },
  {
    id: 'bold-colon-template',
    category: '模板化排版',
    label: '机械「**四字小标题**：解释」列表堆砌',
    pattern: /(?:^|\n)\s*(?:[-*+]|\d+\.)\s*\*\*[^*\n]{2,12}\*\*\s*[:：]/g,
    minCount: 4,
    penaltyPerHit: 3,
    maxPenalty: 14,
    advice: '避免全篇都是「加粗短语 + 冒号」罗列，适当合并为自然叙述段',
  },
  {
    id: 'emdash-overuse',
    category: '标点习惯',
    label: '破折号（——）高频滥用',
    pattern: /——/g,
    minCount: 4,
    penaltyPerHit: 2,
    maxPenalty: 10,
    advice: '减少制造悬念式的破折号，改用逗号、句号或直接说完',
  },
  {
    id: 'chatbot-residue',
    category: '对话残留',
    label: 'AI 客服腔或对话过程残留',
    pattern: /好问题[！!]|非常好的问题|作为(?:一个)?\s*AI|以下是我为你整理的|下面我来(?:为大家|给你)详细(?:介绍|汇报)|不要误会，我并不是在/g,
    penaltyPerHit: 12,
    maxPenalty: 24,
    advice: '删去 AI 对话口吻，直接以独立文章的方式开头和叙述',
  },
];

function stripCodeBlocksForAudit(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');
}

export function auditAiSmell(markdown: string): AiSmellAudit {
  const clean = stripCodeBlocksForAudit(markdown);
  if (!clean.trim()) {
    return { score: 100, level: 'natural', levelLabel: '自然顺畅', totalHits: 0, hits: [] };
  }

  const hits: AiSmellHit[] = [];
  let totalPenalty = 0;

  for (const rule of SMELL_RULES) {
    const matches = Array.from(clean.matchAll(rule.pattern)).map(m => m[0].trim());
    const minCount = rule.minCount ?? 1;
    if (matches.length < minCount) continue;

    const samples = [...new Set(matches)].slice(0, 4);
    const penalty = Math.min(rule.maxPenalty, matches.length * rule.penaltyPerHit);
    totalPenalty += penalty;
    hits.push({
      ruleId: rule.id,
      category: rule.category,
      label: rule.label,
      count: matches.length,
      samples,
      advice: rule.advice,
      penalty,
    });
  }

  const score = Math.max(15, Math.min(100, 100 - totalPenalty));
  const level: AiSmellAudit['level'] = score >= 85 ? 'natural' : score >= 65 ? 'mild' : 'heavy';
  const levelLabel = level === 'natural' ? '自然像真人' : level === 'mild' ? '有轻微 AI 味' : 'AI 味偏重（建议精修）';
  const totalHits = hits.reduce((sum, h) => sum + h.count, 0);

  return { score, level, levelLabel, totalHits, hits };
}

// Distilled Chinese de-AI ruleset combining shuorenhua + Humanizer-zh (31 patterns) + stop-slop-zh.
export const HUMANIZER_ZH_RULES = [
  '【中文去 AI 味硬规则（融合开源 shuorenhua / Humanizer-zh / stop-slop-zh）】',
  '1. 事实与边界优先：严格保留原文全部事实、数字、人名、时间、限定词（可能/据称/仅/计划中）与真实归因，绝不编造案例、数据或亲身经历。',
  '2. 删掉起跑式铺垫与套话收尾：禁止「在当今……时代」「随着……的发展」「不可否认」「值得注意的是」「综上所述」「总而言之」「让我们拭目以待」「开启新时代」等空话；第一句直接抛具体观察、事实或问题。',
  '3. 砍掉假对比与机械排比：除非确实在纠正具体误解，否则禁用「不是……而是……」「不仅是……更是……」「与其说……不如说……」；不要全篇套用「首先/其次/最后」或「**四字词**：解释」的模板清单。',
  '4. 降调去黑话：把「赋能、闭环、抓手、底层逻辑、范式转移、无缝、颠覆、重磅、震撼、彰显、至关重要」等空洞词换成实在动作和日常大白话。',
  '5. 修正中文翻译腔：把「对 X 进行测试/调整/分析」改为「测试/调整/分析 X」；拆开多层「的」字长定语；克制使用破折号（——）制造悬念。',
  '6. 严禁输出内部创作备注：绝不在正文里写「配图建议」「插图建议」「封面文案」「封面建议」「话题标签」「免责声明」「改写说明」或任何给作者看的提示；完整保留文中已有的 Markdown 图片与代码块。',
].join('\n');

const MODE_GUIDANCE: Record<HumanizeMode, string> = {
  natural: '改写模式：说人话（日常去套话）。只修改空泛铺垫、套话、重复与生硬语序，本来写得通顺的句子尽量保留，保持原文章节结构与作者立场。',
  plain: '改写模式：写平实（去掉宣传腔）。把只表程度的夸张词、空口号和营销语气全部降调为克制平实的日常中文，保留全部数字、功能和可核查声明。',
  colloquial: '改写模式：公众号口语化。像懂行的朋友在公众号里认真聊一件事：用自然段落衔接替代冰冷编号体，长短句交替，偶尔可用自然口语过渡（如「说白了」「踩过坑就知道」「真正麻烦的是」），但绝不油腻、不编造经历。',
};

export function buildHumanizerPrompt(
  draft: string,
  mode: HumanizeMode = 'natural',
  audit?: AiSmellAudit,
): string {
  const report = audit ?? auditAiSmell(draft);
  const diagnosticLines = report.hits.length
    ? [
        '【本地体检已定位到以下 AI 味痕迹，请重点逐项消除】',
        ...report.hits.map(
          (hit, idx) => `${idx + 1}. ${hit.label}（出现 ${hit.count} 处，如：${hit.samples.map(s => `「${s}」`).join('、')}）→ ${hit.advice}`,
        ),
      ].join('\n')
    : '【提示】即使未命中常见黑名单，也请通读全文，删掉多余铺垫、生硬翻译腔与任何非正文的配图/封面备注。';

  return [
    '你是资深中文公众号文字编辑。请对下面草稿做去 AI 味精修，直接输出可直接发布到微信公众号的完整 Markdown 成稿，不要输出任何开场白、改动清单、自评分或解释。',
    MODE_GUIDANCE[mode],
    HUMANIZER_ZH_RULES,
    diagnosticLines,
    '保留规则：保留开头的 `# 主标题` 与 `摘要：...`（如有）、全部 `![...](...)` 图片、代码块和真实链接；不要添加任何「配图建议」「封面文案」或「话题标签」。',
    `待精修草稿：\n${draft}`,
  ].join('\n\n');
}
