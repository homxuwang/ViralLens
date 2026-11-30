import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store.get(key) }),
        set: async (obj: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(obj)) store.set(k, v);
        },
      },
    },
  },
}));

import {
  completeOnboarding,
  loadOnboarding,
  ONBOARDING_STEPS,
  ONBOARDING_VERSION,
  resetOnboarding,
  shouldShowOnboarding,
} from './onboarding';

beforeEach(() => store.clear());

describe('新手分步指引向导', () => {
  it('默认需要展示，完成后记住状态，重置后重新展示', async () => {
    const initial = await loadOnboarding();
    expect(shouldShowOnboarding(initial)).toBe(true);

    const done = await completeOnboarding();
    expect(done).toEqual({ completed: true, version: ONBOARDING_VERSION });
    expect(shouldShowOnboarding(await loadOnboarding())).toBe(false);

    const reset = await resetOnboarding();
    expect(shouldShowOnboarding(reset)).toBe(true);
  });

  it('所有步骤都具备有效的页面索引、目标选择器与指引说明', () => {
    expect(ONBOARDING_STEPS).toHaveLength(6);
    for (const step of ONBOARDING_STEPS) {
      expect(step.section).toBeGreaterThanOrEqual(0);
      expect(step.section).toBeLessThanOrEqual(5);
      expect(step.selector).toMatch(/^\[data-tour=".+"\]$/);
      expect(step.title.length).toBeGreaterThan(4);
      expect(step.description.length).toBeGreaterThan(20);
    }
  });
});
