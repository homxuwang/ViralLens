import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { classifyPage, isKnownPlatformHost, isReadableWebUrl } from '../lib/page-context';
import { Workspace } from './Workspace';
import { OnboardingTour } from './OnboardingTour';
import { NoticePopup } from './NoticePopup';
import { classifyNotice, type NoticeItem, type NoticeTone } from '../lib/notice';
import {
  ACTION_LABELS,
  canQuickTransformUrl,
  LEVEL_DESCRIPTIONS,
  quickRewrite,
  TARGET_LABELS,
  type QuickAction,
  type RewriteLevel,
  type TargetPlatform,
} from '../lib/quick-rewrite';
import {
  acceptPrivacyConsent,
  GITHUB_REPO_URL,
  isConsentCurrent,
  LICENSE_URL,
  loadPrivacyConsent,
  NOTICE_URL,
  PRIVACY_POLICY_URL,
  PROJECT_AUTHOR,
  PROJECT_LICENSE,
  revokePrivacyConsent,
  type PrivacyConsent,
} from '../lib/privacy';
import { completeOnboarding, loadOnboarding, shouldShowOnboarding } from '../lib/onboarding';
import { library } from '../lib/storage';
import { loadSettings } from '../lib/ai';
import type { WechatTheme } from '../lib/export';
import {
  fillWechatEditorTab,
  findWechatEditorTabs,
  WECHAT_THEME_CATALOG,
  WECHAT_THEME_MAP,
  type WechatEditorTab,
} from '../lib/wechat-publish';
import { authorizeImageCdns, authorizeWechatApi, hasWechatApiConfig, pushDraftToWechatApi } from '../lib/wechat-api';
import { HUMANIZE_MODE_META, type HumanizeMode } from '../lib/humanizer';

const sections = ['当前页面', '博主研究', '单篇分析', '跨平台创作', '我的内容', 'AI 设置'];
const actions: QuickAction[] = ['rewrite', 'summarize'];
const targets: TargetPlatform[] = ['wechat', 'xiaohongshu', 'x'];
const levels: RewriteLevel[] = ['light', 'medium', 'deep'];
const humanizeModes: HumanizeMode[] = ['natural', 'colloquial', 'plain'];

export function App() {
  const [section, setSection] = useState(0);
  const [page, setPage] = useState<{ url: string; title: string; connected: boolean }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState('');
  const [openedDraftId, setOpenedDraftId] = useState<string>();
  const [openedNotice, setOpenedNotice] = useState<string>();
  const [quickAction, setQuickAction] = useState<QuickAction>('rewrite');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('wechat');
  const [rewriteLevel, setRewriteLevel] = useState<RewriteLevel>('medium');
  const [autoHumanize, setAutoHumanize] = useState(true);
  const [humanizeMode, setHumanizeMode] = useState<HumanizeMode>('colloquial');
  const [useVisionLayout, setUseVisionLayout] = useState(false);
  const [wechatTheme, setWechatTheme] = useState<WechatTheme>('auto');
  const [wechatTabs, setWechatTabs] = useState<WechatEditorTab[]>([]);
  const [selectedWechatTabId, setSelectedWechatTabId] = useState<number>();
  const [scanningTabs, setScanningTabs] = useState(false);
  const [extraNote, setExtraNote] = useState('');
  const [consent, setConsent] = useState<PrivacyConsent | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [notice, setNotice] = useState<NoticeItem | null>(null);
  const [wechatApiReady, setWechatApiReady] = useState(false);
  const [wechatApiProxy, setWechatApiProxy] = useState('');

  const consentGranted = consent ? isConsentCurrent(consent) : false;

  const pushNotice = useCallback((message: string, tone?: NoticeTone) => {
    if (!message.trim()) {
      setNotice(null);
      return;
    }
    setNotice({ id: Date.now() + Math.random(), ...classifyNotice(message, tone) });
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  async function scanWechatTabs(interactive = false) {
    setScanningTabs(true);
    try {
      const found = await findWechatEditorTabs();
      setWechatTabs(found);
      setSelectedWechatTabId(prev => (prev && found.some(t => t.tabId === prev) ? prev : found[0]?.tabId));
      if (interactive) {
        if (found.length) {
          pushNotice(`已检测到 ${found.length} 个微信公众号图文编辑页，可直接一键填充。`, 'success');
        } else {
          pushNotice('未检测到已打开的公众号图文编辑页。请在另一标签页打开公众号「写新图文」编辑页（非草稿箱列表）并刷新后重试。', 'warning');
        }
      }
    } catch {
      setWechatTabs([]);
      setSelectedWechatTabId(undefined);
      if (interactive) pushNotice('检测公众号编辑页失败，请重试。', 'error');
    } finally {
      setScanningTabs(false);
    }
  }

  async function refresh(interactive = false) {
    setLoading(true); setError(''); setPage(undefined);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) throw new Error('找不到当前标签页。');
      try {
        const reply: unknown = await Promise.race([
          browser.tabs.sendMessage(tab.id, { type: 'PAGE_CONTEXT' }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('通信超时')), 3000)),
        ]);
        if (reply && typeof reply === 'object' && 'url' in reply && 'title' in reply && typeof reply.url === 'string' && typeof reply.title === 'string') {
          setPage({ url: reply.url, title: reply.title, connected: true });
          if (interactive) pushNotice(`已识别页面：${classifyPage(reply.url).label}`, 'success');
          return;
        }
      } catch {
        if (tab.url && classifyPage(tab.url).platform !== 'unknown') {
          const msg = '页面脚本未连接，请刷新网页后重试。';
          setError(msg);
          if (interactive) pushNotice(msg, 'warning');
        }
      }
      if (!tab.url) throw new Error('无法读取当前页面。请先点击浏览器工具栏 ViralLens 图标授权，或在支持的网页上刷新后重试。');
      setPage({ url: tab.url, title: tab.title ?? '', connected: false });
      if (interactive && !error) pushNotice('已刷新当前页面识别。', 'info');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '读取失败，请重试';
      setError(msg);
      if (interactive) pushNotice(msg, 'error');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    void loadPrivacyConsent()
      .then(setConsent)
      .catch(() => setConsent({ accepted: false, version: '', acceptedAt: null }));
  }, []);

  useEffect(() => {
    if (!consentGranted) return;
    void refresh();
    void scanWechatTabs();
    void loadSettings()
      .then(s => { setWechatApiReady(hasWechatApiConfig(s)); setWechatApiProxy(s.wechatApiProxy); })
      .catch(() => { setWechatApiReady(false); setWechatApiProxy(''); });
    void browser.storage.local.get('useVisionLayout')
      .then(stored => {
        if (typeof stored.useVisionLayout === 'boolean') setUseVisionLayout(stored.useVisionLayout);
      })
      .catch(() => undefined);
    void loadOnboarding()
      .then(state => {
        if (shouldShowOnboarding(state)) {
          setTourStep(0);
          setTourActive(true);
        }
      })
      .catch(() => undefined);
  }, [consentGranted]);

  useEffect(() => {
    if (!consentGranted || section !== 0) return;
    void loadSettings()
      .then(s => { setWechatApiReady(hasWechatApiConfig(s)); setWechatApiProxy(s.wechatApiProxy); })
      .catch(() => { setWechatApiReady(false); setWechatApiProxy(''); });
  }, [consentGranted, section]);

  async function handleAcceptConsent() {
    const next = await acceptPrivacyConsent();
    setConsent(next);
    setConsentChecked(false);
  }

  async function handleRevokeConsent() {
    const next = await revokePrivacyConsent();
    setConsent(next);
    setTourActive(false);
    setPage(undefined);
    setWechatTabs([]);
    setSection(0);
    pushNotice('已撤回隐私授权，扩展已停止页面读取与模型调用。', 'warning');
  }

  const handleTourNavigate = useCallback((nextSection: number) => {
    setSection(nextSection);
  }, []);

  const handleEnsureWechatTarget = useCallback(() => {
    setTargetPlatform('wechat');
  }, []);

  const handleFinishTour = useCallback(() => {
    setTourActive(false);
    void completeOnboarding().catch(() => undefined);
  }, []);

  function startTour() {
    setOpenedDraftId(undefined);
    setOpenedNotice(undefined);
    setNotice(null);
    setTourStep(0);
    setTourActive(true);
  }

  const rawUrl = page?.url ?? '';
  const context = classifyPage(rawUrl);
  const isGenericWeb = Boolean(page && context.platform === 'unknown' && isReadableWebUrl(rawUrl) && !isKnownPlatformHost(rawUrl));
  const canTransform = Boolean(page && canQuickTransformUrl(rawUrl));
  const readyToTransform = canTransform && (isGenericWeb || Boolean(page?.connected));
  const pageBadge = isGenericWeb ? '网页内容（通用解析）' : context.label;
  const levelMeta = LEVEL_DESCRIPTIONS[quickAction][rewriteLevel];
  const hasWechatEditor = targetPlatform === 'wechat' && selectedWechatTabId !== undefined;
  const hasWechatApi = targetPlatform === 'wechat' && wechatApiReady;

  async function transformCurrentPage(mode: 'save' | 'fill-editor' | 'push-api' = 'save') {
    if (!page || !readyToTransform || rewriting) return;
    setRewriting(true);
    setRewriteError('');
    setOpenedNotice(undefined);
    pushNotice(
      mode === 'push-api'
        ? (useVisionLayout ? '正在识图解析原帖、图文对应排版并推送到公众号草稿箱…' : '正在解析原帖、生成稿件并自动上传插图推送到公众号草稿箱…')
        : mode === 'fill-editor'
          ? (useVisionLayout ? '正在识图解析原帖、图文对应排版并填充到公众号编辑页…' : '正在解析原帖、生成稿件并填充到公众号编辑页…')
          : (useVisionLayout ? '正在识图解析当前页面并按图文对应排版生成…' : '正在解析当前页面并调用模型生成…'),
      'loading',
    );
    try {
      // Request optional host permission immediately during the active click user gesture (before slow LLM calls).
      // Also authorize image CDNs for the current source page (e.g., xhscdn.com for Xiaohongshu first image) so vision & cover upload never hit CORS!
      if (mode === 'push-api') {
        await authorizeWechatApi({ wechatApiProxy }, [page.url]);
      } else if (useVisionLayout) {
        await authorizeImageCdns([page.url]);
      }
      const id = await quickRewrite(page.url, {
        action: quickAction,
        target: targetPlatform,
        level: rewriteLevel,
        extraNote,
        autoHumanize,
        humanizeMode,
        useVisionLayout,
      });
      let popupMsg = '稿件已生成并保存到本地，可编辑、复制或填充发布。';
      let popupTone: NoticeTone = 'success';
      const saved = await library.records.get(id);
      const sourceImages = saved?.original?.images ?? [];
      const firstSourceImage = sourceImages[0] ?? '';
      if (saved && mode === 'fill-editor' && selectedWechatTabId !== undefined) {
        const settings = await loadSettings();
        const fillResult = await fillWechatEditorTab(selectedWechatTabId, saved.body, wechatTheme, {
          author: settings.wechatAuthor,
          images: sourceImages,
          coverUrl: firstSourceImage,
          stripAuxNotes: true,
        });
        if (fillResult.ok) {
          const parts = [
            fillResult.filledTitle && '标题',
            fillResult.filledAuthor && '作者',
            fillResult.filledDigest && '摘要',
            fillResult.filledBody && '排版正文',
            fillResult.filledCover && '封面',
          ].filter(Boolean).join('、');
          const extras = [
            fillResult.resolvedThemeLabel && `排版风格：${fillResult.resolvedThemeLabel}`,
            fillResult.method === 'jsapi' && '官方编辑器直写',
            fillResult.insertedImages > 0 && `已自动插入 ${fillResult.insertedImages} 张配图`,
          ].filter(Boolean).join('，');
          popupMsg = `已自动填充${parts || '内容'}到公众号编辑页（未自动发布${extras ? `，${extras}` : ''}），请审核后手动发布。${fillResult.warnings.join(' ')}`;
          popupTone = fillResult.filledBody ? 'success' : 'warning';
        } else {
          popupMsg = `稿件已保存到本地，但未能直接写入编辑器：${fillResult.warnings.join(' ')}`;
          popupTone = 'warning';
        }
      } else if (saved && mode === 'push-api') {
        const settings = await loadSettings();
        const res = await pushDraftToWechatApi(settings, saved.body, {
          theme: wechatTheme,
          extraImages: sourceImages,
          coverUrl: firstSourceImage,
          sourceUrl: saved.sourceUrl,
          stripAuxNotes: true,
        });
        const coverNameMap: Record<string, string> = {
          'local-file': '本地封面',
          'ai-or-url': '原帖首图',
          'article-image': '原帖首图',
          'default-media-id': '默认永久素材',
          'auto-card': '自动标题封面卡',
        };
        const warnText = res.warnings.length ? ` 注意：${res.warnings.join(' ')}` : '';
        const themeNote = res.resolvedThemeLabel ? `排版：${res.resolvedThemeLabel} · ` : '';
        const coverNote = `封面：${coverNameMap[res.coverSource] ?? res.coverSource} · `;
        popupMsg = `已自动生成并推送成品草稿到公众号「草稿箱」（${themeNote}${coverNote}转存插图 ${res.uploadedImages} 张，未自动发布），请前往草稿箱预览后发布。${warnText}`;
        popupTone = res.warnings.length ? 'warning' : 'success';
      }
      setOpenedDraftId(id);
      setOpenedNotice(popupMsg);
      setSection(4);
      pushNotice(popupMsg, popupTone);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '生成失败，请重试。';
      setRewriteError(msg);
      pushNotice(msg, 'error');
    } finally { setRewriting(false); }
  }

  return <main>
    <header>
      <span className="logo">V</span>
      <div><strong>ViralLens</strong><small>研究 · 理解 · 原创</small></div>
      <div className="header-right">
        {consentGranted && <button type="button" className="tour-trigger" disabled={rewriting} onClick={startTour}>新手引导</button>}
        <span className="badge">开源版 0.1</span>
      </div>
    </header>
    {consent === null ? <article><p className="muted">正在读取本地隐私授权状态…</p></article> : !consentGranted ? (
      <section><p className="eyebrow">隐私与开源声明</p><h1>用户隐私授权</h1>
        <article>
          <h2>使用前请确认数据与隐私说明</h2>
          <ul className="consent-list">
            <li><strong>本地优先</strong>：采集的样本、报告、稿件与模型密钥均仅保存在当前浏览器本地，无后台静默抓取或用户行为埋点。</li>
            <li><strong>主动触发才发送</strong>：仅在你点击采集/总结/改写/分析时，读取当前标签页可见内容，并直接发送到你自己配置的模型接口（或可选云端服务）。</li>
            <li><strong>仅辅助填充草稿</strong>：使用公众号填充功能时，仅在你主动点击后向已打开的公众号编辑页填入草稿内容，绝不自动点击发布或群发。</li>
            <li><strong>开源与署名</strong>：本项目基于 {PROJECT_LICENSE} 协议在 GitHub 开源，二次开发或再分发须保留原作者（{PROJECT_AUTHOR}）署名与 LICENSE/NOTICE 声明。</li>
          </ul>
          <p className="meta-links">
            <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">查看完整隐私政策</a> ·{' '}
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">GitHub 开源仓库</a> ·{' '}
            <a href={LICENSE_URL} target="_blank" rel="noreferrer">{PROJECT_LICENSE} 协议</a>
          </p>
          <label className="consent-check">
            <input type="checkbox" checked={consentChecked} onChange={e => setConsentChecked(e.target.checked)} />
            <span>我已阅读并同意《隐私政策与用户授权说明》，授权 ViralLens 在我主动操作时读取当前页可见内容、调用我配置的模型接口并辅助填充草稿。</span>
          </label>
          <button type="button" className="primary-btn" disabled={!consentChecked} onClick={() => void handleAcceptConsent()}>同意并开始使用</button>
        </article>
      </section>
    ) : <>
      <nav aria-label="主要功能" data-tour="main-nav">{sections.map((label, i) => <button key={label} disabled={rewriting} aria-current={section === i ? 'page' : undefined} onClick={() => { setOpenedDraftId(undefined); setOpenedNotice(undefined); setRewriteError(''); setSection(i); }}>{label}</button>)}</nav>
      <section><p className="eyebrow">创作者工作台</p><h1>{sections[section]}</h1>
        {section === 0 ? <>
          <article data-tour="page-card"><div className="row"><h2>当前浏览器页面</h2><button onClick={() => { setRewriteError(''); void refresh(true); void scanWechatTabs(false); }} disabled={loading || rewriting}>{loading ? '读取中…' : '刷新识别'}</button></div>
          {error && <p role="alert" className="error">{error}</p>}
          {page && <><span className="badge">{pageBadge}</span><h3>{page.title || '无页面标题'}</h3><p className="url">{page.url}</p><p className="muted">{page.connected ? '专用解析器已连接（X / 小红书 / 公众号 / GitHub）' : isGenericWeb ? '通用网页模式（点击下方按钮按需读取正文）' : '尚未连接页面脚本'}</p></>}
          {context.kind === 'creator' && <button type="button" onClick={() => setSection(1)}>进入「博主研究」批量采集</button>}
          </article>
          <article><h2>{context.kind === 'repo' ? 'GitHub 开源项目一键推荐（去 AI 味）' : '一键复刻 / 总结（去 AI 味）'}</h2>
          <p className="muted">{context.kind === 'repo'
            ? '已识别 GitHub 开源项目：将自动提取项目简介、Stars、开源协议、README 与演示截图，按目标平台整理为真实的开源推荐文章。'
            : '不区分来源平台，自动解析 X 帖子、小红书笔记、公众号文章、GitHub 开源项目或普通网页，按目标平台风格和改写深度一键生成并保存到本地。'}</p>
          <div data-tour="transform-controls">
            <div className="control-group"><span className="control-label">处理方式</span>
              <div className="segmented">{actions.map(item => <button key={item} type="button" disabled={rewriting} aria-pressed={quickAction === item} onClick={() => setQuickAction(item)}>{ACTION_LABELS[item]}</button>)}</div>
            </div>
            <div className="control-group"><span className="control-label">目标平台形式</span>
              <div className="segmented three">{targets.map(item => <button key={item} type="button" disabled={rewriting} aria-pressed={targetPlatform === item} onClick={() => { setTargetPlatform(item); if (item === 'wechat') void scanWechatTabs(); }}>{TARGET_LABELS[item]}</button>)}</div>
            </div>
            <div className="control-group"><span className="control-label">{quickAction === 'rewrite' ? '改写程度' : '总结深度'}</span>
              <div className="segmented three">{levels.map(item => <button key={item} type="button" disabled={rewriting} aria-pressed={rewriteLevel === item} onClick={() => setRewriteLevel(item)}>{LEVEL_DESCRIPTIONS[quickAction][item].label.replace('（推荐）', '')}</button>)}</div>
              <p className="muted">{levelMeta.hint}</p>
            </div>
            <div className="control-group">
              <label style={{ margin: '6px 0 4px' }}>
                <input
                  type="checkbox"
                  disabled={rewriting}
                  checked={useVisionLayout}
                  onChange={e => {
                    const next = e.target.checked;
                    setUseVisionLayout(next);
                    void browser.storage.local.set({ useVisionLayout: next }).catch(() => undefined);
                  }}
                />
                开启识图智能配图（自动识图并把每张图放到最合适的文字位置）
              </label>
              <p className="muted" style={{ margin: '0 0 6px' }}>
                提示：开启识图的话排版效果会更好，但是可能消耗更多额度。开启状态下会自动识图并识别每张原图内容，将其精准插到对应段落下方（如不支持看图会自动回退纯文字模式）。
              </p>
            </div>
            <div className="control-group">
              <label style={{ margin: '6px 0 4px' }}>
                <input type="checkbox" disabled={rewriting} checked={autoHumanize} onChange={e => setAutoHumanize(e.target.checked)} />
                自动跑一遍「说人话」去 AI 味精修（推荐 · 融合开源 shuorenhua / Humanizer-zh 规则）
              </label>
              {autoHumanize && (
                <>
                  <div className="segmented three">
                    {humanizeModes.map(m => (
                      <button key={m} type="button" disabled={rewriting} aria-pressed={humanizeMode === m} onClick={() => setHumanizeMode(m)}>
                        {HUMANIZE_MODE_META[m].label.split('（')[0]}
                      </button>
                    ))}
                  </div>
                  <p className="muted">{HUMANIZE_MODE_META[humanizeMode].hint}</p>
                </>
              )}
            </div>
          </div>
          {targetPlatform === 'wechat' && <div className="publish-box" data-tour="wechat-publish">
            <div className="row">
              <span className="control-label">公众号智能排版与联动（仅填草稿，不自动发布）</span>
              <button type="button" disabled={scanningTabs || rewriting} onClick={() => void scanWechatTabs(true)}>{scanningTabs ? '检测中…' : '检测编辑页'}</button>
            </div>
            <label style={{ margin: '6px 0' }}>公众号排版风格（已集成开源「文颜」引擎 · 自动支持表格/代码高亮/外链脚注）
              <select disabled={rewriting} value={wechatTheme} onChange={e => setWechatTheme(e.target.value as WechatTheme)}>
                {WECHAT_THEME_CATALOG.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <p className="muted" style={{ margin: '2px 0 8px' }}>{WECHAT_THEME_MAP[wechatTheme].tagline}；推送草稿箱时优先拿原帖首图（如小红书首图）当封面并插在正文开头。</p>
            {wechatTabs.length > 0 ? (
              wechatTabs.length === 1 ? (
                <p className="muted">已检测到公众号编辑页：{wechatTabs[0]!.currentDraftTitle || wechatTabs[0]!.pageTitle}</p>
              ) : (
                <label>选择要填充的公众号编辑页
                  <select value={selectedWechatTabId ?? ''} onChange={e => setSelectedWechatTabId(Number(e.target.value))}>
                    {wechatTabs.map(tab => <option key={tab.tabId} value={tab.tabId}>{tab.currentDraftTitle || tab.pageTitle} (Tab {tab.tabId})</option>)}
                  </select>
                </label>
              )
            ) : (
              <p className="muted">未检测到已打开的公众号图文编辑页。在同窗口另一标签页打开公众号编辑页后点「检测编辑页」，即可一键复刻并自动填充排版。</p>
            )}
          </div>}
          <label>补充要求（可选）<input type="text" disabled={rewriting} value={extraNote} onChange={e => setExtraNote(e.target.value)} placeholder={context.kind === 'repo' ? '如：侧重非程序员也能看懂、重点讲部署门槛、控制在 1000 字内' : '如：面向职场新人、语气更克制、控制在 600 字内'} /></label>
          {canTransform ? (
            <>
              {hasWechatApi && (
                <button type="button" className="primary-btn" onClick={() => void transformCurrentPage('push-api')} disabled={!readyToTransform || rewriting}>
                  {rewriting ? '正在生成并推送到公众号草稿箱…' : context.kind === 'repo' ? '一键整理开源推荐并直推公众号草稿箱（API）' : `一键${ACTION_LABELS[quickAction]}并直推公众号草稿箱（API）`}
                </button>
              )}
              {hasWechatEditor && (
                <button type="button" className={hasWechatApi ? 'secondary-btn' : 'primary-btn'} onClick={() => void transformCurrentPage('fill-editor')} disabled={!readyToTransform || rewriting}>
                  {rewriting ? '正在生成并填充到公众号…' : context.kind === 'repo' ? '一键整理开源推荐并填充到公众号编辑页' : `一键${ACTION_LABELS[quickAction]}并填充到公众号编辑页`}
                </button>
              )}
              <button type="button" className={hasWechatEditor || hasWechatApi ? 'secondary-btn' : 'primary-btn'} onClick={() => void transformCurrentPage('save')} disabled={!readyToTransform || rewriting}>
                {rewriting ? '正在解析并生成…' : context.kind === 'repo' ? `一键整理为${TARGET_LABELS[targetPlatform]}推荐并保存` : `一键${ACTION_LABELS[quickAction]}为${TARGET_LABELS[targetPlatform]}并保存`}
              </button>
            </>
          ) : (
            <p className="muted">{context.kind === 'creator' ? '当前为博主主页，请点击上方按钮进入「博主研究」。' : '请打开具体的 X 帖子、小红书笔记、公众号文章、GitHub 开源项目或任意文章网页后点击「刷新识别」。'}</p>
          )}
          {rewriteError && <p role="alert" className="error">{rewriteError}</p>}</article>
        </> : <Workspace section={section} openedDraftId={openedDraftId} openedNotice={openedNotice} consent={consent} onRevokeConsent={handleRevokeConsent} onNotify={pushNotice} />}
      </section>
      <OnboardingTour
        active={tourActive}
        stepIndex={tourStep}
        onStepChange={setTourStep}
        onNavigate={handleTourNavigate}
        onEnsureWechatTarget={handleEnsureWechatTarget}
        onFinish={handleFinishTour}
      />
    </>}
    <NoticePopup notice={notice} onClose={clearNotice} />
    <footer>
      <div>Local-first · 仅在主动操作时向配置服务发送素材</div>
      <div className="meta-links">
        作者 {PROJECT_AUTHOR} ·{' '}
        <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">GitHub 开源</a> ·{' '}
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">隐私政策</a> ·{' '}
        <a href={LICENSE_URL} target="_blank" rel="noreferrer">{PROJECT_LICENSE}</a> ·{' '}
        <a href={NOTICE_URL} target="_blank" rel="noreferrer">二次开发须保留作者署名</a>
      </div>
    </footer>
  </main>;
}
