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
    title: '第 1 步：配置并测试你的 AI 模型',
    description: '在「设置 → AI 模型」里默认选「自填模型 Key（推荐）」，填入 API 地址、API Key 和模型名。点「保存并授权文本模型」后，可展开「连通性验证与短对话测试」确认可用。密钥只存本机浏览器。',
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
    title: '第 3 步：选择方式、目标平台与精修开关',
    description: '选好「改写 / 总结」、目标平台和改写程度，可按需开启「识图智能配图」与「自动去 AI 味精修」。',
  },
  {
    id: 'wechat-publish',
    section: 0,
    selector: '[data-tour="wechat-publish"]',
    requireWechatTarget: true,
    title: '第 4 步：公众号排版与一键写入草稿',
    description: '选好排版风格后，既可在「设置 → 公众号」配好接口一键直推草稿箱，也可打开公众号「写新图文」页点「检测」免配置一键填充，绝不自动点击发布。',
  },
  {
    id: 'local-library',
    section: 4,
    selector: '[data-tour="local-library"]',
    title: '第 5 步：在「我的稿件」编辑、预览与发布',
    description: '所有生成结果都会自动存入本地「我的稿件」。打开任意稿件后，可在下方切换「发布与导出」「排版与预览」「去 AI 味」三个工作台，自由微调后再推送。',
  },
  {
    id: 'main-nav',
    section: 0,
    selector: '[data-tour="main-nav"]',
    title: '第 6 步：四大主分区清晰切换',
    description: '顶部精简为「一键创作」「深度工具（博主研究 / 单篇分析 / 跨平台创作）」「我的稿件」「设置」四个主分区。随时点右上角「引导」可重看本向导！',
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
