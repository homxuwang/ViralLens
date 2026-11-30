import { z } from 'zod';
import { browser } from 'wxt/browser';

export const PROJECT_AUTHOR = 'homxuwang';
export const PROJECT_LICENSE = 'Apache-2.0';
export const GITHUB_REPO_URL = 'https://github.com/homxuwang/ViralLens';
export const PRIVACY_POLICY_URL = `${GITHUB_REPO_URL}/blob/main/PRIVACY.md`;
export const LICENSE_URL = `${GITHUB_REPO_URL}/blob/main/LICENSE`;
export const NOTICE_URL = `${GITHUB_REPO_URL}/blob/main/NOTICE`;
export const PRIVACY_POLICY_VERSION = '2026-11-29';

const STORAGE_KEY = 'privacyConsent';

const consentSchema = z.object({
  accepted: z.boolean().default(false),
  version: z.string().default(''),
  acceptedAt: z.string().nullable().default(null),
});

export type PrivacyConsent = z.infer<typeof consentSchema>;

export function isConsentCurrent(consent: PrivacyConsent): boolean {
  return consent.accepted && consent.version === PRIVACY_POLICY_VERSION;
}

export async function loadPrivacyConsent(): Promise<PrivacyConsent> {
  const data = await browser.storage.local.get(STORAGE_KEY);
  const parsed = consentSchema.safeParse(data[STORAGE_KEY]);
  return parsed.success ? parsed.data : { accepted: false, version: '', acceptedAt: null };
}

export async function acceptPrivacyConsent(): Promise<PrivacyConsent> {
  const next: PrivacyConsent = {
    accepted: true,
    version: PRIVACY_POLICY_VERSION,
    acceptedAt: new Date().toISOString(),
  };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function revokePrivacyConsent(): Promise<PrivacyConsent> {
  const next: PrivacyConsent = { accepted: false, version: '', acceptedAt: null };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}
