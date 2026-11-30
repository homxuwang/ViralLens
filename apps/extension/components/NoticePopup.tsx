import { useEffect } from 'react';
import type { NoticeItem } from '../lib/notice';

export function NoticePopup({
  notice,
  onClose,
}: {
  notice: NoticeItem | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!notice || notice.sticky) return;
    const timer = window.setTimeout(onClose, 6000);
    return () => window.clearTimeout(timer);
  }, [notice, onClose]);

  useEffect(() => {
    if (!notice || notice.tone === 'loading') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notice, onClose]);

  if (!notice) return null;

  const isDialog = notice.tone === 'error' || notice.tone === 'warning';
  const icon = notice.tone === 'success'
    ? '✓'
    : notice.tone === 'error'
      ? '!'
      : notice.tone === 'warning'
        ? '!'
        : notice.tone === 'loading'
          ? '…'
          : 'i';

  if (isDialog) {
    return (
      <div className="notice-modal-backdrop" role="alertdialog" aria-modal="true" aria-label={notice.title}>
        <div className={`notice-modal notice-${notice.tone}`}>
          <div className="notice-head">
            <span className="notice-icon" aria-hidden="true">{icon}</span>
            <strong>{notice.title}</strong>
            <button type="button" className="notice-close" aria-label="关闭提示" onClick={onClose}>×</button>
          </div>
          <p className="notice-body">{notice.message}</p>
          <button type="button" className="primary-btn" onClick={onClose}>知道了</button>
        </div>
      </div>
    );
  }

  return (
    <div className="notice-toast-wrap" role="status" aria-live="polite">
      <div className={`notice-toast notice-${notice.tone}`}>
        <span className="notice-icon" aria-hidden="true">{icon}</span>
        <div className="notice-content">
          <strong>{notice.title}</strong>
          <p className="notice-body">{notice.message}</p>
        </div>
        {notice.tone !== 'loading' && (
          <button type="button" className="notice-close" aria-label="关闭提示" onClick={onClose}>×</button>
        )}
      </div>
    </div>
  );
}
