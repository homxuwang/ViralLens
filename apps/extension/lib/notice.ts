export type NoticeTone = 'success' | 'warning' | 'error' | 'info' | 'loading';

export interface NoticeItem {
  id: number;
  tone: NoticeTone;
  title: string;
  message: string;
  sticky: boolean;
}

const ERROR_PATTERN = /失败|错误|HTTP \d|无法|找不到|没有当前|没有采集|请先|请输入|请填写|请打开|请在|未授予|超时|未返回|请确认|小于|暂不支持|不支持|已切换|空稿/;
const WARNING_PATTERN = /未检测到|未定位|未能|剪贴板|Ctrl\+V|到期|已撤回|已删除|已清空|不是公众号/;
const SUCCESS_PATTERN = /成功|已保存|已填充|已自动填充|已复制|已导入|已导出|已授权|已拆解|已选中|已打开|已加载|本次采集|模型已返回|视觉模型已返回|图片模型已返回/;

export function classifyNotice(message: string, forcedTone?: NoticeTone): Omit<NoticeItem, 'id'> {
  const clean = message.trim();
  if (forcedTone === 'loading' || clean === '处理中…' || /^正在/.test(clean)) {
    return { tone: 'loading', title: '处理中', message: clean, sticky: true };
  }
  const tone: NoticeTone = forcedTone
    ?? (ERROR_PATTERN.test(clean)
      ? 'error'
      : WARNING_PATTERN.test(clean)
        ? 'warning'
        : SUCCESS_PATTERN.test(clean)
          ? 'success'
          : 'info');

  const titles: Record<NoticeTone, string> = {
    success: '操作完成',
    warning: '操作提醒',
    error: '操作未完成',
    info: '提示',
    loading: '处理中',
  };

  return {
    tone,
    title: titles[tone],
    message: clean,
    sticky: tone === 'error' || tone === 'warning',
  };
}
