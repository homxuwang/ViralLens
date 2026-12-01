# 微信公众号懒人填充与草稿箱开发方案（2026 官方规范对齐）

本文汇总了 ViralLens 微信公众号发布能力依据的微信官方开放文档、浏览器扩展注入方案、HTML/深色模式规范与开发者服务端接口要点。

> 安全边界：无论走哪种路线，ViralLens 仅辅助生成并写入**草稿**，**绝不自动点击「发表/群发」或调用 `freepublish/submit`**，最终审核与发布始终由人工完成。

---

## 路线对比总览

| 维度 | 路线一：免开发者配置（优先官方 `window.__MP_Editor_JSAPI__` + 分离 DOM 兜底） | 路线二：微信公众号官方开发者 API（`draft/add`） |
| --- | --- | --- |
| 适用账号 | **全部公众号**（含个人订阅号、未认证账号） | 已开通草稿箱 API 权限的公众号 / 服务号 |
| 准备工作 | 无需 AppID/AppSecret/IP 白名单；只需打开「写新图文」编辑页 | 在「AI 设置」填写 `AppID` + `AppSecret`，并把出口 IP 加入白名单（或配置自有反代） |
| 正文写入机制 | 优先通过 Chrome MV3 `scripting.executeScript({ world: 'MAIN' })` 调用微信官方 **`window.__MP_Editor_JSAPI__`** (`mp_editor_set_content`)；旧版编辑器回退分离 DOM/粘贴 | 直接调用 `POST /cgi-bin/draft/add`（`article_type: "news"`） |
| 标题 / 作者 / 摘要 | 结合占位锚点（`请在这里输入标题`/`请输入作者`/`从这里开始写正文`）与位置严格分离填充，绝不把正文灌入标题 | 原生 JSON 字段精确写入（标题 ≤ 64 字、作者 ≤ 8 字、摘要 ≤ 120 字） |
| 插图处理 | 支持勾选「开启识图智能配图」（本地压缩 base64 传多模态模型按 `{{IMG_k}}` 精准图文对应）；未开启时自动将首图放于开头导语后并均匀分布插图 | 采集时先将原图缓存到浏览器本地 IndexedDB（自动把小红书等明文 `http://` 图床升级为 `https://`，遇防盗链自动从原网页标签页直接抓取缓存），推送时优先经浏览器发送本地缓存文件并渐进压缩至 ≤ 950 KB 标准 JPEG 后调用 `POST /cgi-bin/media/uploadimg` 转存为微信图床 `mmbiz.qpic.cn` 链接 |
| 封面处理 | 尝试调用微信官方 `mp_editor_change_cover` 自动设置原帖首图（或识图选定封面）为封面 | 优先复用识图选定封面 / 原帖首图（如小红书 `og:image` / 非重复首张轮播图）：按「本地封面 → AI 封面 / 原帖首图 → 正文首图 → 默认 `media_id` → 自动渲染 900×383 标题封面卡」上传永久素材 `material/add_material` |

---

## 一、微信官方 MP 编辑器前端 JS 拓展（`window.__MP_Editor_JSAPI__`）

- 官方文档：`https://developers.weixin.qq.com/doc/subscription/guide/product/mp_editor_jsapi.html`
- 关键实现细节（Chrome MV3）：
  - `window.__MP_Editor_JSAPI__` 挂载在页面主世界（`MAIN` world），普通内容脚本（`ISOLATED` world）无法直接读取。
  - ViralLens 通过 `browser.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args })` 在页面主世界安全调用官方接口：
    1. `mp_editor_get_isready`：确认 `{ isReady: true, isNew: true }`（新版 ProseMirror 编辑器已就绪）。
    2. `mp_editor_set_content`（`{ content: bodyHtml }`）：官方写入全文富文本，原生同步 ProseMirror 内部状态与底部 `正文字数`，彻底杜绝正文误入标题框。
    3. `mp_editor_change_cover`（`{ oriImgUrl }`）：官方设置封面原图链接（失败时静默降级不影响正文）。
  - 若当前页面为旧版 UEditor 或 `isNew === false`，自动无缝回退到 `ISOLATED` 分离 DOM/粘贴路径与富文本剪贴板兜底。

---

## 二、开源「文颜」排版引擎集成（`@wenyan-md/core`）与微信 2026 规范对齐

- 开源引擎：[`caol64/wenyan-core`](https://github.com/caol64/wenyan-core)（npm 包 `@wenyan-md/core`，Apache-2.0 协议，与 ViralLens 协议完全兼容），已在 `apps/extension/lib/wechat-formatter.ts` 完成集成：
  1. **10 套公众号主题 + 智能自动匹配**：完整内置文颜 8 套高颜值主题（物理猫·薄荷、青金商务、少数派杂志、橙心暖意、彩虹清新、玉米暖黄、紫韵优雅、经典默认）与 ViralLens 2 套经典主题（深绿质感、极简黑白），并支持默认「智能自动匹配（推荐）」按题材特征自动挑选最搭主题。
  2. **公众号专项增强**：支持完整 GFM 表格、Mac 风格代码块与 `highlight.js` 语法高亮、外链自动转文末脚注（防止公众号吞掉外部链接）、MathJax 数学公式转 SVG，并在「我的内容」审核区提供**实时排版预览**与**一键「AI 智能精排」**（仅优化小标题、金句引用、列表与短段结构，不改动原文事实）。
  3. **轻量化打包**：在 `wxt.config.ts` 中对未启用的可选 `mermaid` 依赖做了空桩替换，避免扩展体积膨胀。
- 官方规范文档：`https://developers.weixin.qq.com/doc/subscription/guide/product/plugin_spec.html`
- 官方校验工具：`https://github.com/wechatjs/verify-article-structure-spec`
- ViralLens 在 `apps/extension/lib/wechat-formatter.ts` 与 `apps/extension/lib/export.ts` 中对最终 HTML 执行二次清洗，严格对齐微信 2026 规范与安全边界：
  1. **不自定义正文 `font-family`**：自动剔除非代码元素的自定义 `font-family`，遵循微信默认字体栈，避免 iOS 17+ 端字号与字距不一致。
  2. **不使用固定像素宽度与 `!important`**：所有容器与图片自适应宽度（`max-width:100%;height:auto`），保障移动端不溢出、深色模式可正常反色。
  3. **代码块移动端不截断**：`<pre>` 显式设置 `white-space:pre-wrap;word-break:break-word;overflow-x:auto`，且普通段落绝不使用 `<pre>`。
  4. **XSS 安全清洗**：统一剥离 `<script>`、`<iframe>`、内联事件属性与 `javascript:` 非法链接。

---

## 三、微信公众号开发者服务端草稿箱 API（`apps/extension/lib/wechat-api.ts`）

- 官方文档：`https://developers.weixin.qq.com/doc/subscription/api/`
- 完整调用链路：
  1. **稳定版凭证**：`POST /cgi-bin/stable_token`（`grant_type: "client_credential"`, `force_refresh: false`），本地缓存并提前 5 分钟刷新，不会与其它服务互顶 token。
  2. **连通性自检（只读）**：`GET /cgi-bin/draft/count?access_token=...`，零副作用验证 AppID、AppSecret、IP 白名单与草稿箱接口权限。
  3. **正文插图转存**：`POST /cgi-bin/media/uploadimg?access_token=...`（`multipart/form-data` 字段 `media`），返回官方 `mmbiz.qpic.cn` 链接替换正文外链。
  4. **封面永久素材**：`POST /cgi-bin/material/add_material?access_token=...&type=image`，获取 `media_id` 填给 `thumb_media_id`（`article_type: "news"` 必填永久素材 ID）。
  5. **创建草稿**：`POST /cgi-bin/draft/add?access_token=...`，推送完成品草稿后在公众号后台「草稿箱」人工核对发布。
- **常见错误码排查**：
  - `40164` / `61004`：当前出口 IP 不在公众号后台「设置与开发 → 基本配置 → IP 白名单」中。ViralLens 会自动从报错中提取当前 IP；若本地宽带 IP 变动频繁，可在设置中填入自己的固定 IP HTTPS 反代地址。
  - `48001`：未认证或个人主体公众号可能没有草稿箱 API 权限，直接使用免配置的「填充到公众号编辑页」即可（同样享受官方 `window.__MP_Editor_JSAPI__`）。
