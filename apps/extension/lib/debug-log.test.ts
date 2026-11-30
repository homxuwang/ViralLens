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
        remove: async (key: string) => {
          store.delete(key);
        },
      },
    },
  },
}));

import {
  appendDebugLog,
  clearDebugLogs,
  formatDebugLogsText,
  loadDebugLogs,
  redactSecrets,
  sanitizeUrlForLog,
} from './debug-log';

beforeEach(() => {
  store.clear();
});

describe('脱敏运行与排障日志', () => {
  it('自动脱敏 API Key、Bearer Token、Google Key 与 URL 中的 access_token', () => {
    const raw = 'Authorization: Bearer my-secret-token-12345, key=sk-abcdef1234567890, g=AIzaSyA1234567890abcdefg, {"secret":"wxsec999"}';
    const cleaned = redactSecrets(raw);
    expect(cleaned).not.toContain('my-secret-token-12345');
    expect(cleaned).not.toContain('sk-abcdef1234567890');
    expect(cleaned).not.toContain('AIzaSyA1234567890abcdefg');
    expect(cleaned).not.toContain('wxsec999');
    expect(cleaned).toContain('[REDACTED]');

    const safeUrl = sanitizeUrlForLog('https://api.weixin.qq.com/cgi-bin/draft/add?access_token=topsecret999&type=image');
    expect(safeUrl).not.toContain('topsecret999');
    expect(safeUrl).toContain('access_token=REDACTED');
    expect(safeUrl).toContain('type=image');
  });

  it('按最新优先持久化写入日志，支持格式化导出与清空', async () => {
    await appendDebugLog({ level: 'info', scope: 'llm', summary: 'POST https://api.deepseek.com/chat/completions → 200' });
    await appendDebugLog({
      level: 'error',
      scope: 'wechat-api',
      summary: 'POST https://api.weixin.qq.com/cgi-bin/draft/add?access_token=abc123 失败',
      detail: 'TypeError: Failed to fetch',
    });

    const logs = await loadDebugLogs();
    expect(logs).toHaveLength(2);
    expect(logs[0]?.level).toBe('error');
    expect(logs[0]?.summary).not.toContain('abc123');
    expect(logs[1]?.level).toBe('info');

    const text = formatDebugLogsText(logs);
    expect(text).toContain('[ERROR] [wechat-api]');
    expect(text).toContain('TypeError: Failed to fetch');

    await clearDebugLogs();
    expect(await loadDebugLogs()).toEqual([]);
  });
});
