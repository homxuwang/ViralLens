import { describe, expect, it } from 'vitest';
import { classifyNotice } from './notice';

describe('插件内弹框通知分级', () => {
  it('正确识别错误并设为需手动关闭的弹窗', () => {
    const err = classifyNotice('接口返回 HTTP 401，请检查权限、模型、密钥或额度。');
    expect(err.tone).toBe('error');
    expect(err.sticky).toBe(true);
  });

  it('正确识别兜底提醒并保持可见', () => {
    const warn = classifyNotice('未检测到已打开的公众号图文编辑页；已将排版富文本复制到剪贴板，请按 Ctrl+V 粘贴。');
    expect(warn.tone).toBe('warning');
    expect(warn.sticky).toBe(true);
  });

  it('正确识别成功与处理中状态', () => {
    const ok = classifyNotice('已自动填充标题、排版正文到公众号编辑页（未自动发布）。');
    expect(ok.tone).toBe('success');
    expect(ok.sticky).toBe(false);

    const loading = classifyNotice('处理中…');
    expect(loading.tone).toBe('loading');
    expect(loading.sticky).toBe(true);
  });
});
