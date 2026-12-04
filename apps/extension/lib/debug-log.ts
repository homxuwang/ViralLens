import { browser } from 'wxt/browser';

export type DebugLogLevel = 'info' | 'warn' | 'error';
export type DebugLogScope = 'llm' | 'wechat-api' | 'wechat-editor' | 'extract' | 'system';

export interface DebugLogEntry {
  id: string;
  time: string;
  level: DebugLogLevel;
  scope: DebugLogScope;
  summary: string;
  detail?: string;
}

const LOG_STORAGE_KEY = 'virallensDebugLogs';
const MAX_LOGS = 80;

export function redactSecrets(input: string): string {
  return input
    .replace(/([?&](?:access_token|key|api_key|token|secret)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED]')
    .replace(/("(?:secret|api_key|apiKey|access_token|token|key|wechatAppSecret|githubToken)"\s*:\s*")[^"]+"/gi, '$1[REDACTED]"')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]')
    .replace(/\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{12,}\b/g, 'ghp_[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, 'github_pat_[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, 'AIza[REDACTED]');
}

export function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    for (const key of ['access_token', 'key', 'api_key', 'token', 'secret']) {
      if (u.searchParams.has(key)) u.searchParams.set(key, 'REDACTED');
    }
    return u.href;
  } catch {
    return redactSecrets(rawUrl);
  }
}

export async function loadDebugLogs(): Promise<DebugLogEntry[]> {
  try {
    const data = await browser.storage.local.get(LOG_STORAGE_KEY);
    const items = data[LOG_STORAGE_KEY];
    return Array.isArray(items) ? (items as DebugLogEntry[]) : [];
  } catch {
    return [];
  }
}

export async function appendDebugLog(
  entry: Omit<DebugLogEntry, 'id' | 'time'>,
): Promise<DebugLogEntry> {
  const record: DebugLogEntry = {
    id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    time: new Date().toISOString(),
    level: entry.level,
    scope: entry.scope,
    summary: redactSecrets(entry.summary).slice(0, 260),
    detail: entry.detail ? redactSecrets(entry.detail).slice(0, 1200) : undefined,
  };
  try {
    const existing = await loadDebugLogs();
    const next = [record, ...existing].slice(0, MAX_LOGS);
    await browser.storage.local.set({ [LOG_STORAGE_KEY]: next });
  } catch {
    // Logging must never break primary extension workflows.
  }
  return record;
}

export async function clearDebugLogs(): Promise<void> {
  try {
    await browser.storage.local.remove(LOG_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function formatDebugLogsText(entries: DebugLogEntry[]): string {
  if (!entries.length) return '（暂无运行日志）';
  return entries
    .map(item => {
      const header = `[${item.time}] [${item.level.toUpperCase()}] [${item.scope}] ${item.summary}`;
      return item.detail ? `${header}\n  ${item.detail}` : header;
    })
    .join('\n\n');
}
