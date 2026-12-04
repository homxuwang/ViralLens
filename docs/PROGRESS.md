# 开发进度

## 2026-12-03 GitHub 公开仓库深度架构解析 + 内置开源写作技能包（Skills）+ 中转站网关报错优化

- **GitHub 公开仓库深度解析引擎（`apps/extension/lib/github-repo.ts`）**：融合 MIT 开源项目 [`gitdiagram`](https://github.com/ahmedkhaleel2004/gitdiagram)、[`codeflow`](https://github.com/braedonsaunders/codeflow)、[`repomix`](https://github.com/yamadashy/repomix) 与 [`deepwiki-open`](https://github.com/AsyncFuncAI/deepwiki-open) 的纯浏览器端架构分析方案：
  - **双入口支持**：既支持在浏览器打开任意 GitHub 仓库页自动深度增强解析，也可在「一键创作」顶部切到 **「GitHub 仓库地址」**（或在「深度工具 → 跨平台创作」展开仓库解析面板）直接粘贴公开仓库链接或 `owner/repo`，无需打开网页即可一键生成并推送公众号草稿箱。
  - **真实架构素材拉取**：通过公开 GitHub REST API 与 `raw.githubusercontent.com` 自动拉取元数据（Stars/Forks/协议/Topics/最新 Release）、代码语言占比、过滤噪音后的递归目录树（剔除 `node_modules`/锁文件/二进制）、核心清单文件（`package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` / `Dockerfile` 等）与完整 README，并把相对路径演示截图还原为高清原图自动缓存到浏览器本地。
  - **可选 GitHub Token（`apps/extension/lib/ai.ts`、`Workspace.tsx`、`debug-log.ts`）**：在「设置 → AI 模型」提供可折叠的个人只读 Token 选填项（匿名每小时 60 次免费可用，填写后提升至 5000 次/小时），同步接入配置导入导出、清空本地密钥与日志自动脱敏（`ghp_` / `github_pat_`）。
- **内置 6 套开源写作 / 改写技能包（`apps/extension/lib/rewrite-skills.ts`）**：整合多套 MIT / Apache-2.0 开源 Agent Skills 并在 `NOTICE` 完整署名，支持「自动匹配技能」或手动切换：
  - 「开源项目深度解读」（GitDiagram + DeepWiki 架构/特色/面向人群拆解）、「公众号实测口语风」（`Qson8/wechat-writing-skill`）、「小红书活人实测 + 违禁词自检」（`aislinn-yang/rednote-writing-skill` & `JuneYaooo/xhs-writer-skill`）、「X 高密度钩子串推」（`sergebulaev/x-skills`）、「结构化深度精读」（`JimLiu/baoyu-skills`）与「通用去 AI 味」。
- **中转站网关与 Cloudflare 报错直白化（`apps/extension/lib/ai.ts`）**：新增 `formatHttpErrorMessage`，将 Cloudflare `HTTP 520–526`（如 `523 源服务器不可达`）、`502/503/504`、`401/403`、`429`、`404` 分别翻译成直白的中文排查建议，并自动剥离原始 `<!DOCTYPE html>` 网页源码噪声。

## 2026-11-30 侧边栏 UI 整体精简重构 + 浏览器本地图片缓存防外链转存失败 + 开源排版 / 去 AI 味 / 识图配图排版

- **浏览器本地图片缓存与外链转存全面加固（`apps/extension/lib/image-cache.ts`、`apps/extension/lib/storage.ts`、`apps/extension/lib/wechat-api.ts`、`apps/extension/extractors/index.ts`）**：
  - **定位并根治小红书仅第 1 张图成功、其余 5 张外链转存失败**：小红书 `og:image` 首图多为 `https://`，而轮播图 DOM 节点多为明文 `http://sns-webpic-qc.xhscdn.com/...`，导致与 Chrome MV3 `optional_host_permissions: ['https://*/*']` 不匹配；同时微信 `media/uploadimg` 严格要求 JPG/PNG 且 `< 1 MB`。
  - **浏览器本地图片缓存（Dexie v2 `imageCache`）**：在采集/一键改写阶段即把原图自动缓存到浏览器 IndexedDB（最多保留最近 60 张），扩展直连优先升级常见图床 `http:// → https://` 并自动重试；若仍遇严格 Referer/登录态防盗链，自动通过 `scripting.executeScript` 从当前原网页标签页直接抓取并落盘缓存；后续推送公众号草稿箱、重复推送或识图排版时直接读取本地 Blob 经浏览器 `FormData` 发送，不再受外链防盗链或关闭原网页影响。
  - **严格适配微信 `media/uploadimg` 1 MB 上限与合并告警**：为正文插图启用渐进式 Canvas JPEG 压缩（严格压至 ≤ 950 KB 且转码 GIF/WebP/AVIF），同时把多张失败提示合并为 1 条带真实原因的清晰告警（不再刷屏重复 5 次），并在「设置 → AI 模型」顶部补充「导入 / 备份配置」快捷入口、在「备份与日志」展示已缓存图片数量与清空入口。
- **侧边栏 UI 整体重构与信息减负（`apps/extension/entrypoints/sidepanel/style.css`、`apps/extension/components/App.tsx`、`apps/extension/components/Workspace.tsx`、`apps/extension/lib/onboarding.ts`）**：
  - **顶部导航精简为四大分区**：将原先 6 格双排导航收敛为清爽的 4 格单排导航「一键创作 / 深度工具 / 我的稿件 / 设置」；「深度工具」内用轻量二级切换条收纳「博主研究 / 单篇分析 / 跨平台创作」。
  - **「设置」拆分为 4 个独立子标签页**：拆为「AI 模型 / 公众号 / 备份与日志 / 关于」，不再把 5 张长卡片和 80 条日志同时堆在一屏；把生图模型、连通性测试、公众号高级选项（默认封面 `media_id` / 自有反代）改为默认折叠的 `<details>` 面板，并保持新手引导锚点 `[data-tour="ai-config"]` 默认可见。
  - **「我的稿件」改为「列表 ↔ 编辑工作台」清晰切换**：列表视图专注搜索与点选打开；点开稿件后切换至编辑视图，并将原先竖排堆叠的按钮与勾选框整合为「发布与导出 / 排版与预览 / 去 AI 味」三标签工作台（切到「排版与预览」即自动渲染实时预览，封面首图缩略图直观预览，次要细节折叠收纳）。
  - **「一键创作」与「深度工具」层次重构**：统一视觉变量、紧凑来源条、清晰分段开关卡片（醒目标注「开启识图智能配图」及额度提示）、主次按钮分层，并同步更新 6 步新手引导文案。
- **多模态「开启识图智能配图」与图文精准对应排版（`apps/extension/lib/vision-images.ts`）**：
  - 在「当前页面」新增可持久保存的勾选项「开启识图智能配图（自动识图并把每张图放到最合适的文字位置）」，并醒目提示「开启识图的话排版效果会更好，但是可能消耗更多额度」。
  - 开启时先在浏览器本地将原帖图片（最多 6 张）按 `no-referrer` 拉取并压缩为 768px JPEG base64 缩略图（彻底解决小红书 `xhscdn.com` 防盗链导致海外模型读不到图的问题），并在 `apps/extension/lib/ai.ts` 为 OpenAI 兼容（含 `gpt-6.1-sol`）、Claude、Gemini 三端统一补齐带 `【图 1】`~`【图 N】` 编号的多模态识图协议。
  - 模型看懂每张图后直接在对应段落下方输出 `{{IMG_编号}}` 与可选 `{{COVER_编号}}`，程序自动还原为高分辨率原图并保留精确图文位置（`injectImagesIntoMarkdown` 检测到已定位插图时不再机械重插）；若所选模型不支持看图自动回退纯文字模式不中断流程。
  - 在「我的内容」审核区同步新增「AI 识图配图排版」按钮，支持对已有草稿一键重新识图并把原图放到对应段落。
- **嵌入开源中文去 AI 味引擎（`apps/extension/lib/humanizer.ts`）**：调研并基于 MIT 协议的 [`MrGeDiao/shuorenhua`](https://github.com/MrGeDiao/shuorenhua)（2.9k Stars）、[`op7418/Humanizer-zh`](https://github.com/op7418/Humanizer-zh) 与 [`pencil20388-eng/stop-slop-zh`](https://github.com/pencil20388-eng/stop-slop-zh) 二次开发并内置至 ViralLens：
  - 新增本地零 Token「AI 味体检打分」（`auditAiSmell`，覆盖草稿备注残留、起跑铺垫、假对比、黑话宣传腔、编号体、进行+动词翻译腔、破折号滥用、对话残留等 9 类中文模式，输出 0–100 自然度分与具体命中位置）。
  - 支持三种风格（「公众号口语化」「说人话」「写平实」），在「当前页面」默认开启生成后自动二次去 AI 味精修（仅在检出 AI 味时触发），并在「我的内容」审核区提供实时 AI 味体检卡与「一键去 AI 味精修」按钮；已在 `NOTICE` 补齐 MIT 开源署名。
- **根治「配图建议 / 封面文案」泄露进公众号正文**：定位根因为 `quickRewrite` 复用了 `prompts.rewrite`（显式要求输出话题标签/封面文案/配图建议），且旧版过滤正则未覆盖多种前缀/分隔线写法；现已改为独立 `quickTransform` 任务并严禁公众号正文输出内部备注，同时升级 `stripWechatEditorialNotes` 在生成后与推稿前双保险彻底剥离。
- **修复小红书首图提取、图床防盗链/CORS 与封面优先级**：升级 `XiaohongshuExtractor` 优先读取 `og:image` 与按 `data-swiper-slide-index` 排序的非重复轮播 slide（跳过 Swiper 克隆尾图的 `.swiper-slide-duplicate` 与头像/图标）；在 `authorizeWechatApi` 中点击推稿时一并申请原帖平台图床域名权限（如 `*.xhscdn.com`）并在 `fetchImageBlob` 强制 `referrerPolicy: 'no-referrer'`；正文首图自动放于开头导语后，且同一张原帖首图仅下载转码一次即可同时用作正文首图与公众号封面（`thumb_media_id`），在「我的内容」支持封面首图预览与开关控制。
- **复用 GitHub 开源排版引擎**：集成 Apache-2.0 协议的开源公众号排版核心库 [`caol64/wenyan-core`](https://github.com/caol64/wenyan-core)（`@wenyan-md/core`），新增 `apps/extension/lib/wechat-formatter.ts`，并在根目录 `NOTICE` 与 `docs/WECHAT_PUBLISHING.md` 补充开源署名与技术说明；在 `apps/extension/wxt.config.ts` 中通过轻量空桩屏蔽未使用的可选 `mermaid` 依赖以控制扩展体积。
- **10 套公众号主题 + 智能自动匹配**：完整内置文颜 8 套主题（物理猫·薄荷、青金商务、少数派杂志、橙心暖意、彩虹清新、玉米暖黄、紫韵优雅、经典默认）与 ViralLens 2 套经典主题（深绿质感、极简黑白），并默认启用「智能自动匹配（推荐）」，按文章题材特征自动挑选最搭主题并展示匹配理由；支持 GFM 表格、Mac 风格代码高亮、外链自动转文末脚注（防止公众号吞链）与 MathJax 数学公式转 SVG，同时保留微信 2026 `plugin_spec.html` 规范清洗与 XSS 防护。
- **AI 智能精排 + 实时排版预览**：在 `apps/extension/lib/prompts.ts` 新增 `wechatFormat` 提示词并在「我的内容」审核区新增「AI 智能精排（自动整理小标题 / 金句 / 短段）」按钮与可展开的「实时排版预览」卡片；同步修复 `apps/extension/lib/wechat-api.ts` 转存含 `&` 查询参数的外链图片（如 X 配图）时同步替换 HTML 转义后的 `&amp;` 地址，使官方草稿箱 API 与编辑页 JSAPI 双路线共享同一套开源排版效果。
- **本地自动化验证**：扩展与 Worker TypeScript 检查、`pnpm lint`、92 项 Vitest 单测（14 文件）与 `pnpm zip` 均通过；真实公众号草稿箱推送已实测打通，待用户复验识图图文对应、去 AI 味、配图清理与小红书首图封面效果。

## 2026-11-29 开源协议、作者署名、用户隐私授权与公众号跨 Tab 填充

- **开源协议与署名要求**：新增根目录 `LICENSE`（Apache License 2.0）与 `NOTICE`，明确规定任何二次开发或再分发必须保留原作者 `homxuwang` 署名及许可声明；在根目录、扩展与 Worker 的 `package.json` 及 `apps/extension/wxt.config.ts`（`homepage_url`）补齐 GitHub 开源地址与作者元数据。
- **隐私政策与扩展内用户授权**：新增 `PRIVACY.md`（适用于用户查阅与 Chrome Web Store 隐私政策链接）与 `apps/extension/lib/privacy.ts`；在扩展侧栏加入首次使用隐私授权拦截页（勾选同意后才启用页面读取与模型调用）、页脚开源/隐私/署名链接，以及「AI 设置」内的授权状态展示与一键撤回授权能力。
- **微信公众号跨 Tab 一键复刻并填充**：新增 `apps/extension/lib/wechat-publish.ts` 与 `apps/extension/lib/export.ts` 的 `toWechatHtml`（支持「深绿质感」「极简黑白」两套公众号内联样式）；在「当前页面」自动检测同窗口已打开的公众号图文编辑页，支持一键复刻后自动切到编辑页填充标题、摘要与富文本排版正文（兼容 ProseMirror 与 UEditor，绝不自动点击发布）；在「我的内容」审核编辑页支持二次重填与「复制公众号富文本」；若未打开编辑页或页面改版导致无法直填，自动复制富文本到剪贴板提示 `Ctrl+V` 兜底。
- **安装后新手分步高亮引导向导**：新增 `apps/extension/lib/onboarding.ts` 与 `apps/extension/components/OnboardingTour.tsx`，首次同意隐私授权后自动弹出 6 步聚光灯高亮向导（自动切换标签页并高亮每个功能框：AI 模型配置 → 页面识别 → 改写/总结与去 AI 味深度 → 公众号跨 Tab 填充 → 本地内容审核导出 → 顶部导航更多模块），支持「上一步 / 下一步 / 跳过 / 键盘左右键与 Esc」，并在顶部栏提供「新手引导」按钮随时重看。
- **最小 Token 连通性验证与测试对话**：在 `apps/extension/lib/ai.ts` 新增 `testModelConnection` 与 `formatConnectionSummary`，支持在「AI 设置」一键发送极短探测词（限 `max_tokens: 16`，兼容 `max_completion_tokens` 自动降级；SaaS 模式走 `/v1/account` 消耗 0 额度）或发送一句简短测试对话（限 128 输出 Token），并在页面直接回显耗时、模型真实回复与实际 Token 消耗统计。
- **GitHub 开源项目一键整理为公众号 / 小红书推荐文章**：新增 `githubRepoSlug` 页面识别与 `GitHubRepoExtractor`（自动提取仓库简介、Stars、Forks、协议、语言、标签、README 正文与演示图并自动过滤徽章图标）；在「当前页面」支持一键整理为去 AI 味的微信公众号/小红书/X 推荐文章并可直接填充到已打开的公众号编辑页；在「跨平台创作」新增「GitHub 开源项目 → 公众号推荐 / 小红书推荐」按钮（支持采集或粘贴 README）。
- **修复公众号编辑页误填草稿箱搜索框严重 Bug**：修正 `apps/extension/lib/wechat-publish.ts` 的页面与输入框识别逻辑——严格拦截草稿箱列表页（`action=list_card` / `appmsgpublish` / 首页）并排除含「搜索」占位符或位于 `.weui-desktop-search` 内的输入框；强制要求定位到真实正文富文本编辑器或明确的编辑页 URL，增强新版/旧版公众号编辑器定位与跨窗口 Tab 检测，并补充回归单测。
- **插件内弹框与顶部浮窗通知**：新增 `apps/extension/lib/notice.ts` 与 `apps/extension/components/NoticePopup.tsx`，所有操作结果与告警不再仅显示在侧边栏底部——错误和兜底提醒（如未检测到公众号编辑页已自动复制富文本）以居中醒目弹框呈现并需点击「知道了」关闭，成功与处理中状态以顶部浮窗即时提示（6 秒自动收起或手动关闭）。
- **修复打开公众号编辑页仍提示「未能连接到公众号编辑页」的跨 Tab 误命中 Bug**：定位根因为 `readWechatEditorContext` 未校验 `https://mp.weixin.qq.com` 域名，导致排在前面的 X / 小红书 / GitHub 等带 `contenteditable` 输入框的标签页被误判为公众号编辑页，随后 `content.ts` 因域名拦截未响应而触发断连提示；现已在探测与填充双端严格限定 `mp.weixin.qq.com` 域名、优先命中当前激活标签页、排除作者/标题元数据框、修正单行正文粘贴校验片段，并在 `content.ts` 始终返回结构化响应，同时增加 `browser.scripting.executeScript` 直注兜底与 `execCommand('insertHTML')` 富文本插入及真实错误诊断回显。
- **修复正文误填进标题框并升级「标题 + 作者 + 排版 + 插图 + 官方草稿箱 API」双路线懒人发布**：
  - 网页版编辑器直填（免开发者配置）：在 `apps/extension/lib/wechat-publish.ts` 改为遍历全部候选编辑区并结合占位锚点（`请在这里输入标题`、`请输入作者`、`从这里开始写正文`）与垂直位置几何评分严格分离标题、作者、摘要与正文，杜绝新版双 ProseMirror 编辑器下把全文灌入标题框；新增原帖/生成配图自动分布插图、自动剔除文末「封面文案 / 配图建议」内部备注，以及居中独立图片块排版（`apps/extension/lib/export.ts`）。
  - 微信公众号官方开发者接口（可选）：新增 `apps/extension/lib/wechat-api.ts`，在「AI 设置」提供 AppID、AppSecret、默认作者名、默认封面 `media_id` 与可选自有反代地址配置及只读 `draft/count` 连通性测试（`40164` 自动提取出口 IP 提示加入白名单）；一键推送草稿箱自动完成 `stable_token` 缓存、`media/uploadimg` 外链插图转存微信图床、`material/add_material` 封面上传（支持本地封面 / AI 封面 / 正文首图 / 默认素材 / 900×383 自动生成标题封面卡）与 `draft/add` 写入草稿箱（绝不调用自动发布或群发接口）。
- **接入微信官方 MP 编辑器前端 JS 拓展（`window.__MP_Editor_JSAPI__`）并对齐 2026 插件排版规范**：
  - 调研并落地微信开放文档最新规范（`mp_editor_jsapi.html` 与 `plugin_spec.html`），完整技术方案沉淀于 `docs/WECHAT_PUBLISHING.md`。
  - 在 `apps/extension/lib/wechat-publish.ts` 优先通过 Chrome MV3 `scripting.executeScript({ world: 'MAIN' })` 调用微信官方 `window.__MP_Editor_JSAPI__`（`mp_editor_get_isready` → `mp_editor_set_content` → 可选 `mp_editor_change_cover`），原生写入富文本正文并同步 ProseMirror 状态与 `正文字数`，免开发者权限即可供个人号/未认证号使用；旧版编辑器或异常时自动回退至分离 DOM/粘贴注入与富文本剪贴板。
  - 在 `apps/extension/lib/export.ts` 对齐微信 2026 编辑器插件开发规范：去除自定义 `font-family` 以兼容 iOS 17+ 微信默认字体栈，并为 `<pre>` 代码块开启移动端安全换行（`white-space:pre-wrap;word-break:break-word`）。
- **AI 设置界面口语化与按模式精简展示**：将晦涩的「BYOK 真实模式 / SaaS 真实模式」改为普通用户一眼易懂的「自填模型 Key（个人推荐 · 直连大模型）」与「连接云端服务（团队 / 托管账号）」，选中对应方式时仅展开所需输入框，并将可选生图模型折叠收纳；同步口语化新手引导、隐私说明与错误提示文案。
- **修复一键直推公众号草稿箱报 `This function must be called during a user gesture`**：在 `apps/extension/lib/wechat-api.ts` 与 `apps/extension/lib/ai.ts` 申请域名权限前先检查 `browser.permissions.contains`（已授权直接跳过 `permissions.request`），并在 `apps/extension/components/App.tsx` 点击按钮时先完成公众号域名授权再调用耗时的 LLM 生成，彻底避免异步耗时后点击手势过期导致报错。
- **配置一键导出 / 导入与批量域名授权**：在 `apps/extension/lib/ai.ts` 新增 `serializeSettingsBackup`、`parseSettingsBackup`（支持含密钥完整个人备份与去密钥安全备份）与 `authorizeAllConfigured`；在「AI 设置」顶部新增「配置备份与恢复（重装免重填）」卡片，支持一键导出 `virallens-settings.json`、重装后导入秒恢复大模型与公众号全部配置，并可一键批量授予全部已配置接口的域名权限。
- **插件内自动脱敏运行与排障日志**：新增 `apps/extension/lib/debug-log.ts`，持久化记录最近 80 条大模型请求、公众号接口与编辑页填充日志（自动打码 API Key、AppSecret、Bearer Token 与 URL 中的 `access_token`）；`ai.ts` 连接失败时自动检测域名权限是否未授予并透出真实浏览器错误与请求地址，同时兼容用户填错重复的 `/chat/completions` 后缀；在「AI 设置」提供日志列表、一键复制脱敏日志、导出 `.txt` 与清空日志。
- **修复微信草稿箱上传图片报 `40113: unsupported file type`**：在 `apps/extension/lib/wechat-api.ts` 新增 `normalizeImageForWechat`，按真实文件魔数校验 JPG/PNG/GIF，并自动在浏览器内把 X/小红书等站点的 WebP/AVIF/大图转码为标准 JPEG 后再上传微信图床与封面素材；封面上传失败时安全回退默认封面卡，避免阻断 `draft/add`。
- **本地自动化验证**：扩展与 Worker TypeScript 检查、`pnpm lint`、78 项 Vitest 单测（11 文件）与 `pnpm zip` 均通过；真实公众号草稿箱推送端到端实测待用户更新包后确认。

## 2026-11-28 统一一键总结 / 改写（去 AI 味）

- 按用户新需求，在「当前页面」提供不区分来源平台的**一键总结 / 改写**统一入口：
  - **来源解析**：保留 X（含长文 fallback）、小红书（优化单篇媒体图过滤）、微信公众号（保留多段落结构）的专用解析器，并新增普通网页通用正文提取（`activeTab` + `scripting` 按需注入，不增加宽泛站点权限）。
  - **输出形态**：一键选择处理方式（**改写 / 总结**）、目标平台（**微信公众号 / 小红书 / X**）、改写或总结深度（**轻度 / 中度 / 深度**）与可选补充要求。
  - **去 AI 味约束**：在 `apps/extension/lib/quick-rewrite.ts` 与 `apps/extension/lib/prompts.ts` 内置去 AI 味规则（禁用常见 AI 套话与机械排比、禁止小红书满屏 emoji 与 X 翻译腔、保留原文具体细节、严守事实不编造）。
  - **本地记录**：结果自动存入 IndexedDB 并标记目标平台/方式/深度，可编辑、复制与导出 HTML/Markdown/TXT。
- 本地自动化验证：扩展与 Worker TypeScript 检查、`pnpm lint`、43 项 Vitest 单测（5 文件）与 `pnpm zip` 通过；真实站点与真实模型生成效果仍待实测。

## 2026-11-26 验收复核与 MVP 体验缺口补齐

- 经用户确认：保留 X 热帖改写与本地一键图文改写，先补齐 MVP 体验级缺口再进行真实环境验收。
- **博主研究排序、日期筛选与模块一对齐**：在 `apps/extension/extractors/index.ts` 与 `apps/extension/lib/models.ts` 补齐博主头像提取与常见卡片选择器；在 `apps/extension/lib/research.ts` 新增 `parsePublishedTime`、`filterAndSortNotes` 与 `summarizeSamples`；在 `apps/extension/components/Workspace.tsx` 补齐博主资料卡（头像/昵称/简介/主页链接）、20–50 篇样本目标提示、缺失字段统计、按赞/藏/评/发布时间/相对分排序与日期区间筛选；在 `apps/extension/lib/prompts.ts` 对齐模块一 2.2 要求的全部 15 项分析报告维度。
- **Markdown → 公众号 HTML 导出增强**：在 `apps/extension/lib/export.ts` 升级 `toHtml`，支持 `#`~`####` 标题、无序/有序列表、多行引用、分隔线、代码块、加粗/斜体/行内代码、安全 `https?://` 链接与图片渲染，保持 XSS 转义与 `javascript:` 协议拦截。
- **公众号转小红书可点击选题**：新增 `apps/extension/lib/topics.ts` 解析多角度选题，优化 `apps/extension/lib/prompts.ts` 选题格式提示；在「跨平台创作」中生成选题后自动渲染可点击选题卡片，点击选中后直接带入「选中主题 → 小红书笔记」。
- **GitHub Actions 自动校验与打包**：新增 `.github/workflows/release-extension.yml` 与 `pnpm zip` 脚本，在推送/PR/手动触发时先执行类型检查、Lint 和单元测试，全部通过后自动构建并打包为 Chrome MV3 发布包 `virallens-0.1.0-chrome.zip` 上传至 Actions Artifact；推送 `v*` 标签时自动发布到 GitHub Release。
- **本地自动化验证**：扩展与 Worker TypeScript 检查、`pnpm lint`、39 项 Vitest 单测（5 文件）与 `pnpm zip` 均通过。
- **仍待真实环境验收**：真实登录态小红书/公众号/X 网页 DOM 采集、真实 BYOK 模型凭证调用（文本/视觉/图片）、Cloudflare Workers + D1 云端部署（`wrangler.toml` 的 `database_id` 仍为占位符）。

## 浏览器本地一键图文改写

- 「当前页面」添加 X 和小红书图文帖的一键改写。点击后核对当前帖子，采集可见正文，以配置好的 BYOK 模型生成通用中文图文稿，成功后自动存入 IndexedDB 并打开编辑页。兼容视觉模型可读取最多 4 张来源图片。
- 稿件保存原帖来源、文字和图片链接。修改后更新同一条记录，可复制或导出 Markdown、HTML、TXT 供后续发布。热点由用户选帖。
- 30 项 Vitest 测试、扩展类型检查、ESLint 和生产构建通过。隔离 Chromium 用测试页面与模拟 BYOK HTTP 响应验证了两平台一键改写、图片请求参数、本地持久化、原记录更新与导出。实际页面和真实模型响应仍待实测。

## 2026-11-24 X 热帖改写与功能复验

- 新增 X 帖子详情识别和可见正文采集。在「跨平台创作」中选择「X 热帖 → 公众号文章」，可用采集结果或手动粘贴的原文生成中文稿件。正文、作者和原帖链接可交给模型，采集到的链接随稿件保存并可在 HTML/Markdown 中打开。X 热帖由用户选定。
- 修复两处浏览器问题。首页可以从内容脚本读取缺少标签页 URL 权限的支持页面。博主增量采集只合并同一博主主页的样本，避免把前一次 X 帖子或另一位博主的笔记带入研究。
- `pnpm lint`、扩展与 Worker TypeScript 检查、25 项 Vitest 测试和 `pnpm build` 均通过。MV3 产物在 `apps/extension/.output/chrome-mv3`。构建有两条来自 Zod 的 Rollup 注释警告。
- 在独立 Chromium 中加载实际扩展并用测试页面、模拟模型响应走通 X 改写、博主研究、单篇分析、创作、脚本、图片、双向转换、保存、搜索、导出、删除和密钥删除，共截获 10 次模型请求。Worker 通过本地 SQLite 迁移和处理器检查，覆盖鉴权、X 改写分发、扣额、失败返还与零余额。
- 真实站点探测未通过正文提取。X 帖子请求返回网络响应错误，小红书样本跳转不可浏览页或超时，公众号样本加载超时。缺少实际模型凭证，本次未确认文本、视觉或图片的真实模型响应。D1 配置仍为占位，云端验收待部署。

| 核对项 | 当前开发缺口 |
| --- | --- |
| X | 当前为选帖改写。自动发现和排序热点未开发。 |
| 博主研究 | 已支持类型筛选、最低相对分、按赞/藏/评/发布时间排序及日期筛选。固定字段结构化报告校验与真实主页 DOM 实测尚缺。 |
| 单篇视频与图文 | 视频可用可见内容及用户粘贴的字幕。自动读取可见字幕和转录未开发。OCR 依赖 OpenAI 兼容视觉端点。 |
| 公众号转小红书 | 已支持多选题拆解与可点击选题卡片选中后生成。结构化稿件校验与真实公众号 DOM 实测尚缺。 |
| 小红书转公众号 | 已支持大纲/全文与常用 Markdown 转安全 HTML 导出。真实模型与粘贴公众号编辑器实测尚缺。 |
| BYOK | 已有文本连接测试。模型能力自动检测尚缺，视觉能力由用户配置；尚缺真实凭证实测。 |
| SaaS | 已有文本代理、配额和基础账户接口。SaaS 图片、视觉尚未实现，会员与订阅是基础表结构；D1 尚未部署。 |
| 发布 | 已有 MV3 构建目录。英文界面、隐私政策草稿和商店发布尚缺。 |

## 2026-11-12 持续实施（验收延后）

按用户最新要求：继续实现全部冻结功能，最终统一验收；中间保留必要自动检查。

- Phase 2：已加入小红书博主卡片/详情、公众号文章 DOM Adapter、缺失值标记、手动滚动后增量采集和去重。真实平台 DOM 测试待最终验收。
- Phase 3：已加入图文/视频分类统计、同账号同类型相对排名、筛选、赛道定位/可模仿性研究模型调用入口。
- Phase 4：已加入文本分析、原创标题正文、视频口播分镜、图片接口、视觉模型 OCR 入口。仅支持读取可见视频信息及用户提供字幕，不下载转录视频。
- Phase 5：已加入公众号 DOM 提取、双向转换、选题/大纲分步生成、用户可编辑文本、HTML/Markdown/TXT 导出及复制。
- BYOK：配置本地保存、修改删除、连接测试、域名授权；OpenAI/兼容、DeepSeek、Claude、Gemini 文本适配，独立 OpenAI 兼容图片接口。尚无真实凭证调用验证。
- 本地管理：Dexie 保存样本/研究/创作/图片记录、加载、搜索、删除和 JSON 备份导出。复杂知识库和研究项目系统未开发。
- SaaS：Worker/D1 迁移及令牌哈希认证、配额扣减/失败返还、调用记录和账户基础接口；未部署。登录注册 UI、真实支付、订阅购买和同步不在当前冻结交付范围。
- 限制：视觉仅 OpenAI 兼容；Claude/Gemini 当前仅文本。SaaS 图片/视觉服务未配置。报告为 Markdown，未实现固定字段结构化报告验证。远程图片记录可能过期。
- 最近检查：19 项测试通过；扩展 TypeScript、Worker TypeScript、ESLint 均通过；最新生产构建通过，产物约 454 kB。Rollup 对 Zod 依赖有两条注释注解处理警告，无构建错误。
- 依赖恢复：部署 CLI 的 workerd 下载超时，已改为固定版本按需执行；workspace 依赖已从缓存恢复安装，锁文件已更新。
- 代码：`extractors/`、`lib/models.ts`、`research.ts`、`storage.ts`、`ai.ts`、`prompts.ts`、`export.ts`、`components/Workspace.tsx`、`apps/worker/`。
- 下一步：统一执行真实浏览器/模型/部署验收；需要可访问的平台页面、用户在扩展中配置的有效模型密钥，以及可选 Cloudflare 账号和数据库配置。当前不能声称真实页面、模型调用或云端部署已通过。

## Phase 0：完成

- 已检查项目：工作目录为空，尚未初始化 Git。
- 开发环境：Node.js v22.16.0、pnpm 11.5.2、Git 2.29.2.windows.2。
- 已完成：确定阶段计划、验收条件和主要风险。
- 代码文件：尚无。
- 测试结果：Phase 0 无可执行代码；尚未运行类型检查、lint、测试或构建。
- 尚未完成：扩展、解析器、AI、内容库、云端和最终验收。
- 外部依赖：后续需要真实 AI 提供商配置；云端部署需要 Cloudflare 账号。
- 已知问题：尚无可运行产品；真实平台页面结构需在实现时验证。
- 下一阶段：初始化 pnpm/WXT/React/TypeScript 并交付可安装的 Side Panel 骨架。

## Phase 1：代码与构建完成，Chrome 交互验收待执行

- 实施日期：2026-11-12。
- 已完成：pnpm workspace、WXT/React/严格 TypeScript、MV3 后台、Side Panel 六项导航、平台受限内容脚本、页面 URL 分类和标题通信、手动刷新、加载/失败提示。
- 主要文件：`apps/extension/entrypoints/`、`components/App.tsx`、`lib/page-context.ts`、根目录配置与锁文件。
- 验证：`pnpm typecheck` 通过；`pnpm lint` 通过；`pnpm test` 8/8 通过；`pnpm build` 通过，产物约 235 kB。
- 已核对生成 manifest：MV3、service worker、side_panel、两个平台的 content script；仅 sidePanel 与 activeTab 权限。
- 已修复：plugin-react 6 与 Vite 7 不兼容，约束 plugin-react 5；pnpm 安装允许 esbuild 必要脚本。
- 未验证：真实 Chrome 加载、action 打开面板、真实平台脚本通信和窄屏视觉验收。步骤见 README，不能据构建成功宣称这些已通过。
- 尚未实现：笔记/文章正文提取、增量采集、研究统计、AI 分析与生成、双向转换、导出、本地库、BYOK、Worker/D1。页面均明确标记状态。
- 外部依赖：Phase 1 不需要模型密钥或 Cloudflare 账号。
- 下一阶段：先完成 Chrome 手动验收，再进入 Phase 2 平台 Adapter、真实页面提取、增量去重及必要本地保存。
