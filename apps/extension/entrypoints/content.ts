import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { extractPage } from '../extractors';
import { fillWechatEditorInDocument, readWechatEditorContext, type WechatPublishPayload } from '../lib/wechat-publish';
export default defineContentScript({
  matches: ['https://www.xiaohongshu.com/*', 'https://mp.weixin.qq.com/*', 'https://x.com/*', 'https://www.x.com/*', 'https://twitter.com/*', 'https://www.twitter.com/*', 'https://github.com/*'],
  main() {
    browser.runtime.onMessage.addListener((message, sender, respond) => {
      if (sender.id !== browser.runtime.id) return;
      if (message?.type === 'EXTRACT_PAGE') {
        try { respond({ ok: true, data: extractPage(document, location.href) }); }
        catch (e) { respond({ ok: false, error: e instanceof Error ? e.message : '解析失败' }); }
      }
      if (message?.type === 'PAGE_CONTEXT') {
        respond({ url: location.href, title: document.title });
      }
      if (message?.type === 'WECHAT_EDITOR_CONTEXT') {
        respond(readWechatEditorContext(document, location.href));
      }
      if (message?.type === 'FILL_WECHAT_EDITOR') {
        if (location.origin !== 'https://mp.weixin.qq.com' || !message.payload) {
          respond({
            ok: false,
            filledTitle: false,
            filledAuthor: false,
            filledDigest: false,
            filledBody: false,
            method: 'none',
            warnings: [`当前标签页（${location.origin}）不是微信公众号编辑页，已跳过填充。`],
          });
          return;
        }
        try { respond(fillWechatEditorInDocument(document, message.payload as WechatPublishPayload, location.href)); }
        catch (e) { respond({ ok: false, filledTitle: false, filledAuthor: false, filledDigest: false, filledBody: false, method: 'none', warnings: [e instanceof Error ? e.message : '填充失败'] }); }
      }
    });
  },
});
