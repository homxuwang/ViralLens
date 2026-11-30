import { z } from 'zod';
import { browser } from 'wxt/browser';

export const ONBOARDING_VERSION = '2026-11-29';
const STORAGE_KEY = 'onboardingTour';

export interface OnboardingStep {
  id: string;
  section: number;
  selector: string;
  requireWechatTarget?: boolean;
  title: string;
  description: string;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: 'ai-config',
    section: 5,
    selector: '[data-tour="ai-config"]',
    title: '第 1 步：配置并测试你的 AI 模型（BYOK）',
    description: '先选择提供商（第三方中转站选 custom），填入 API 地址、API Key 和模型名。点击「保存并授权文本接口」后，可点「测试连通性（极少 Token）」或发送一句测试对话确认可用与实际 Token 消耗。密钥只保存在本机浏览器。',
  },
  {
    id: 'page-card',
    section: 0,
    selector: '[data-tour="page-card"]',
    title: '第 2 步：识别当前要复刻的热帖、网页或开源项目',
    description: '打开任意 X 帖子、小红书笔记、公众号文章、GitHub 开源项目或普通网页，点击「刷新识别」确认读取成功。如果网页是在安装插件前打开的，先按 F5 刷新原网页再识别。',
  },
  {
    id: 'transform-controls',
    section: 0,
    selector: '[data-tour="transform-controls"]',
    title: '第 3 步：选择方式、目标平台与改写程度',
    description: '不用区分来源平台：直接选「改写」或「总结」、目标平台（公众号 / 小红书 / X）和改写深度（轻 / 中 / 深）。内置去 AI 味约束，减少套话与机械排比。',
  },
  {
    id: 'wechat-publish',
    section: 0,
    selector: '[data-tour="wechat-publish"]',
    requireWechatTarget: true,
    title: '第 4 步：公众号跨 Tab 一键填充排版',
    description: '在同窗口另一标签页打开公众号「写新图文」编辑页，点「检测编辑页」并选择排版主题。点击一键填充后会自动写入标题、摘要与排版正文，绝不自动点击发布，留给你审核与配图。',
  },
  {
    id: 'local-library',
    section: 4,
    selector: '[data-tour="local-library"]',
    title: '第 5 步：审核编辑、重填与多格式导出',
    description: '所有生成结果都会自动存入本地「我的内容」。打开任意稿件可以自由编辑、核对原帖素材、重新填充到公众号、复制富文本或导出 Markdown / HTML / TXT。',
  },
  {
    id: 'main-nav',
    section: 0,
    selector: '[data-tour="main-nav"]',
    title: '第 6 步：更多专业创作模块',
    description: '顶部导航还可切换「博主研究」（小红书主页增量采集与 15 项赛道报告）、「单篇分析」（含视频口播分镜）和「跨平台创作」（公众号拆小红书可点击选题）。随时点右上角「引导」可重看本向导！',
  },
];

const onboardingSchema = z.object({
  completed: z.boolean().default(false),
  version: z.string().default(''),
});

export type OnboardingState = z.infer<typeof onboardingSchema>;

export function shouldShowOnboarding(state: OnboardingState): boolean {
  return !(state.completed && state.version === ONBOARDING_VERSION);
}

export async function loadOnboarding(): Promise<OnboardingState> {
  const data = await browser.storage.local.get(STORAGE_KEY);
  const parsed = onboardingSchema.safeParse(data[STORAGE_KEY]);
  return parsed.success ? parsed.data : { completed: false, version: '' };
}

export async function completeOnboarding(): Promise<OnboardingState> {
  const next: OnboardingState = { completed: true, version: ONBOARDING_VERSION };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function resetOnboarding(): Promise<OnboardingState> {
  const next: OnboardingState = { completed: false, version: '' };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}
