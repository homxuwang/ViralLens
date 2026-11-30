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
  acceptPrivacyConsent,
  GITHUB_REPO_URL,
  isConsentCurrent,
  LICENSE_URL,
  loadPrivacyConsent,
  PRIVACY_POLICY_URL,
  PRIVACY_POLICY_VERSION,
  PROJECT_AUTHOR,
  PROJECT_LICENSE,
  revokePrivacyConsent,
} from './privacy';

beforeEach(() => store.clear());

describe('隐私授权与开源元数据', () => {
  it('默认未授权，接受后持久化当前版本，撤回后立即失效', async () => {
    const initial = await loadPrivacyConsent();
    expect(isConsentCurrent(initial)).toBe(false);

    const accepted = await acceptPrivacyConsent();
    expect(accepted.accepted).toBe(true);
    expect(accepted.version).toBe(PRIVACY_POLICY_VERSION);
    expect(accepted.acceptedAt).toBeTruthy();
    expect(isConsentCurrent(await loadPrivacyConsent())).toBe(true);

    const revoked = await revokePrivacyConsent();
    expect(revoked.accepted).toBe(false);
    expect(isConsentCurrent(await loadPrivacyConsent())).toBe(false);
  });

  it('版本不匹配时要求重新授权', () => {
    expect(isConsentCurrent({ accepted: true, version: '2025-01-01', acceptedAt: '2025-01-01T00:00:00.000Z' })).toBe(false);
  });

  it('暴露正确的 GitHub 开源地址、隐私政策与 Apache-2.0 署名信息', () => {
    expect(GITHUB_REPO_URL).toBe('https://github.com/homxuwang/ViralLens');
    expect(PRIVACY_POLICY_URL).toBe('https://github.com/homxuwang/ViralLens/blob/main/PRIVACY.md');
    expect(LICENSE_URL).toBe('https://github.com/homxuwang/ViralLens/blob/main/LICENSE');
    expect(PROJECT_AUTHOR).toBe('homxuwang');
    expect(PROJECT_LICENSE).toBe('Apache-2.0');
  });
});
