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
  quickRewriteGitHubRepo,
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
import { authorizeGitHubApi, parseGitHubRepoInput } from '../lib/github-repo';
import {
  REWRITE_SKILL_CATALOG,
  REWRITE_SKILL_MAP,
  resolveRewriteSkill,
  type RewriteSkillId,
} from '../lib/rewrite-skills';

const actions: QuickAction[] = ['rewrite', 'summarize'];
const targets: TargetPlatform[] = ['wechat', 'xiaohongshu', 'x'];
const levels: RewriteLevel[] = ['light', 'medium', 'deep'];
const humanizeModes: HumanizeMode[] = ['natural', 'colloquial', 'plain'];

export function App() {
  const [section, setSection] = useState(0);
  const [sourceMode, setSourceMode] = useState<'page' | 'github'>('page');
  const [githubInput, setGithubInput] = useState('');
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
  const [rewriteSkill, setRewriteSkill] = useState<RewriteSkillId>('auto');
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
  const parsedGithub = parseGitHubRepoInput(githubInput);
  const isGithubSource = sourceMode === 'github' || context.kind === 'repo';
  const isGenericWeb = Boolean(page && context.platform === 'unknown' && isReadableWebUrl(rawUrl) && !isKnownPlatformHost(rawUrl));
  const canTransform = sourceMode === 'github' ? Boolean(parsedGithub) : Boolean(page && canQuickTransformUrl(rawUrl));
  const readyToTransform = sourceMode === 'github'
    ? Boolean(parsedGithub)
    : canTransform && (isGenericWeb || Boolean(page?.connected));
  const pageBadge = isGenericWeb ? '网页内容（通用解析）' : context.label;
  const levelMeta = LEVEL_DESCRIPTIONS[quickAction][rewriteLevel];
  const resolvedSkillId = resolveRewriteSkill(
    rewriteSkill,
    isGithubSource ? 'github' : context.platform,
    targetPlatform,
  );
  const hasWechatEditor = targetPlatform === 'wechat' && selectedWechatTabId !== undefined;
  const hasWechatApi = targetPlatform === 'wechat' && wechatApiReady;

  async function transformCurrentPage(mode: 'save' | 'fill-editor' | 'push-api' = 'save') {
    if (!readyToTransform || rewriting) return;
    if (sourceMode === 'page' && !page) return;
    if (sourceMode === 'github' && !parsedGithub) return;
    setRewriting(true);
    setRewriteError('');
    setOpenedNotice(undefined);
    pushNotice(
      sourceMode === 'github'
        ? mode === 'push-api'
          ? `正在深度分析 ${parsedGithub!.slug} 的目录架构与 README，并推送公众号草稿箱…`
          : `正在深度分析 ${parsedGithub!.slug} 的目录树、配置与 README 并生成图文…`
        : mode === 'push-api'
          ? (useVisionLayout ? '正在识图解析原帖、图文对应排版并推送到公众号草稿箱…' : '正在解析原帖、生成稿件并自动上传插图推送到公众号草稿箱…')
          : mode === 'fill-editor'
            ? (useVisionLayout ? '正在识图解析原帖、图文对应排版并填充到公众号编辑页…' : '正在解析原帖、生成稿件并填充到公众号编辑页…')
            : (useVisionLayout ? '正在识图解析当前页面并按图文对应排版生成…' : '正在解析当前页面并调用模型生成…'),
      'loading',
    );
    try {
      const targetSourceUrl = sourceMode === 'github' ? parsedGithub!.repoUrl : page!.url;
      // Request optional host permissions immediately during the active click user gesture (before slow LLM calls).
      if (isGithubSource) {
        await authorizeGitHubApi();
      }
      if (mode === 'push-api') {
        await authorizeWechatApi({ wechatApiProxy }, [targetSourceUrl]);
      } else if (useVisionLayout) {
        await authorizeImageCdns([targetSourceUrl]);
      }
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      const id = sourceMode === 'github'
        ? await quickRewriteGitHubRepo(parsedGithub!.repoUrl, {
            action: quickAction,
            target: targetPlatform,
            level: rewriteLevel,
            skill: rewriteSkill,
            extraNote,
            autoHumanize,
            humanizeMode,
            useVisionLayout,
            cacheImages: true,
          })
        : await quickRewrite(page!.url, {
            action: quickAction,
            target: targetPlatform,
            level: rewriteLevel,
            skill: rewriteSkill,
            extraNote,
            autoHumanize,
            humanizeMode,
            useVisionLayout,
            cacheImages: true,
            enrichGitHub: true,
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
          tabId: sourceMode === 'page' ? activeTab?.id : undefined,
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

  const isDeepTools = section === 1 || section === 2 || section === 3;
  const navigateTo = (next: number) => {
    setOpenedDraftId(undefined);
    setOpenedNotice(undefined);
    setRewriteError('');
    setSection(next);
  };

  return <main>
    <header className="app-header">
      <span className="logo">V</span>
      <div>
        <span className="brand-title">ViralLens</span>
        <span className="brand-sub">社媒研究 · 去 AI 味创作</span>
      </div>
      <div className="header-right">
        {consentGranted && <button type="button" className="tour-trigger" disabled={rewriting} onClick={startTour}>新手引导</button>}
        <span className="badge badge-neutral">开源版</span>
      </div>
    </header>
    {consent === null ? <article><p className="muted">正在读取本地隐私授权状态…</p></article> : !consentGranted ? (
      <section>
        <p className="eyebrow">隐私与开源声明</p>
        <h1>用户隐私授权</h1>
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
          <button type="button" className="primary-btn" style={{ marginTop: 10 }} disabled={!consentChecked} onClick={() => void handleAcceptConsent()}>同意并开始使用</button>
        </article>
      </section>
    ) : <>
      <nav aria-label="主要功能" className="primary-nav" data-tour="main-nav">
        <button type="button" disabled={rewriting} aria-current={section === 0 ? 'page' : undefined} onClick={() => navigateTo(0)}>一键创作</button>
        <button type="button" disabled={rewriting} aria-current={isDeepTools ? 'page' : undefined} onClick={() => navigateTo(isDeepTools ? section : 1)}>深度工具</button>
        <button type="button" disabled={rewriting} aria-current={section === 4 ? 'page' : undefined} onClick={() => navigateTo(4)}>我的稿件</button>
        <button type="button" disabled={rewriting} aria-current={section === 5 ? 'page' : undefined} onClick={() => navigateTo(5)}>设置</button>
      </nav>
      {isDeepTools && (
        <div className="sub-tabs" role="tablist" aria-label="深度工具切换">
          <button type="button" disabled={rewriting} aria-current={section === 1 ? 'page' : undefined} onClick={() => navigateTo(1)}>博主研究</button>
          <button type="button" disabled={rewriting} aria-current={section === 2 ? 'page' : undefined} onClick={() => navigateTo(2)}>单篇分析</button>
          <button type="button" disabled={rewriting} aria-current={section === 3 ? 'page' : undefined} onClick={() => navigateTo(3)}>跨平台创作</button>
        </div>
      )}
      <section>
        {section === 0 ? <>
          <article className="card-compact" data-tour="page-card">
            <div className="segmented" style={{ marginBottom: 10 }}>
              <button type="button" disabled={rewriting} aria-pressed={sourceMode === 'page'} onClick={() => setSourceMode('page')}>
                当前网页
              </button>
              <button type="button" disabled={rewriting} aria-pressed={sourceMode === 'github'} onClick={() => setSourceMode('github')}>
                GitHub 仓库地址
              </button>
            </div>
            {sourceMode === 'page' ? (
              <>
                <div className="row" style={{ marginBottom: 6 }}>
                  <span className="badge">{page ? (context.kind === 'repo' ? 'GitHub 仓库 · 深度架构解析' : pageBadge) : '等待识别页面'}</span>
                  <button type="button" className="btn-sm" onClick={() => { setRewriteError(''); void refresh(true); void scanWechatTabs(false); }} disabled={loading || rewriting}>
                    {loading ? '读取中…' : '刷新识别'}
                  </button>
                </div>
                {error && <p role="alert" className="error">{error}</p>}
                {page && <>
                  <h3 className="clamp-2">{page.title || '无页面标题'}</h3>
                  <p className="url" title={page.url}>{page.url}</p>
                </>}
                {context.kind === 'creator' && (
                  <button type="button" className="secondary-btn" style={{ marginTop: 8 }} onClick={() => navigateTo(1)}>
                    进入「博主研究」批量采集
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="row" style={{ marginBottom: 4 }}>
                  <span className="control-label" style={{ margin: 0 }}>粘贴公开仓库地址或 owner/repo</span>
                  {parsedGithub && <span className="badge">✓ {parsedGithub.slug}</span>}
                </div>
                <input
                  type="text"
                  disabled={rewriting}
                  value={githubInput}
                  onChange={e => { setGithubInput(e.target.value); setRewriteError(''); }}
                  placeholder="如 https://github.com/homxuwang/ViralLens 或 owner/repo"
                />
                <p className="hint">无需打开网页：自动抓取目录树、语言占比、核心配置与 README，深度拆解特色、架构与面向人群。</p>
              </>
            )}
          </article>

          <article>
            <div className="card-head">
              <h2>{isGithubSource ? 'GitHub 开源项目深度推荐' : '一键复刻 / 总结'}</h2>
              <span className="badge badge-neutral">{TARGET_LABELS[targetPlatform]}</span>
            </div>

            <div data-tour="transform-controls">
              <div className="control-group">
                <span className="control-label">处理方式</span>
                <div className="segmented">
                  {actions.map(item => (
                    <button key={item} type="button" disabled={rewriting} aria-pressed={quickAction === item} onClick={() => setQuickAction(item)}>
                      {ACTION_LABELS[item]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-group">
                <span className="control-label">目标平台</span>
                <div className="segmented three">
                  {targets.map(item => (
                    <button key={item} type="button" disabled={rewriting} aria-pressed={targetPlatform === item} onClick={() => { setTargetPlatform(item); if (item === 'wechat') void scanWechatTabs(); }}>
                      {TARGET_LABELS[item]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-group">
                <span className="control-label">{quickAction === 'rewrite' ? '改写程度' : '总结深度'}</span>
                <div className="segmented three">
                  {levels.map(item => (
                    <button key={item} type="button" disabled={rewriting} aria-pressed={rewriteLevel === item} onClick={() => setRewriteLevel(item)}>
                      {LEVEL_DESCRIPTIONS[quickAction][item].label.replace('（推荐）', '')}
                    </button>
                  ))}
                </div>
                <p className="hint">{levelMeta.hint}</p>
              </div>

              <div className="control-group">
                <span className="control-label">写作技能（内置开源 Skill）</span>
                <select
                  aria-label="写作技能"
                  disabled={rewriting}
                  value={rewriteSkill}
                  onChange={e => setRewriteSkill(e.target.value as RewriteSkillId)}
                >
                  {REWRITE_SKILL_CATALOG.map(item => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
                <p className="hint">
                  {rewriteSkill === 'auto'
                    ? `当前自动匹配：${REWRITE_SKILL_MAP[resolvedSkillId].label}`
                    : REWRITE_SKILL_MAP[rewriteSkill].tagline}
                </p>
              </div>

              <label className="toggle-row">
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
                <div className="toggle-body">
                  <div className="toggle-title">
                    <span>开启识图智能配图</span>
                    <span className="badge badge-warn">排版更好 · 耗额稍高</span>
                  </div>
                  <p className="hint">开启识图的话排版效果会更好，但是可能消耗更多额度。开启状态下会自动识图并把图片放到合适的位置。</p>
                </div>
              </label>

              <div className="toggle-row" style={{ flexDirection: 'column', gap: 6 }}>
                <label className="check-inline" style={{ margin: 0 }}>
                  <input type="checkbox" disabled={rewriting} checked={autoHumanize} onChange={e => setAutoHumanize(e.target.checked)} />
                  <span><strong>自动去 AI 味精修</strong> <span className="muted">（说人话规则）</span></span>
                </label>
                {autoHumanize && (
                  <div style={{ width: '100%' }}>
                    <div className="segmented three">
                      {humanizeModes.map(m => (
                        <button key={m} type="button" disabled={rewriting} aria-pressed={humanizeMode === m} onClick={() => setHumanizeMode(m)}>
                          {HUMANIZE_MODE_META[m].label.split('（')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {targetPlatform === 'wechat' && (
              <div className="publish-bar" data-tour="wechat-publish">
                <div className="row" style={{ marginBottom: 6 }}>
                  <span className="control-label" style={{ margin: 0 }}>公众号排版风格</span>
                  <div className="row-wrap">
                    <span className={`badge ${wechatTabs.length ? '' : 'badge-neutral'}`}>
                      {wechatTabs.length ? `已连编辑页 (${wechatTabs.length})` : '未开编辑页'}
                    </span>
                    <button type="button" className="btn-sm" disabled={scanningTabs || rewriting} onClick={() => void scanWechatTabs(true)}>
                      {scanningTabs ? '检测中…' : '检测'}
                    </button>
                  </div>
                </div>
                <select aria-label="公众号排版风格" disabled={rewriting} value={wechatTheme} onChange={e => setWechatTheme(e.target.value as WechatTheme)}>
                  {WECHAT_THEME_CATALOG.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
                <p className="hint">{WECHAT_THEME_MAP[wechatTheme].tagline}</p>
                {wechatTabs.length > 1 && (
                  <label style={{ marginTop: 8, marginBottom: 0 }}>选择目标编辑页
                    <select value={selectedWechatTabId ?? ''} onChange={e => setSelectedWechatTabId(Number(e.target.value))}>
                      {wechatTabs.map(tab => <option key={tab.tabId} value={tab.tabId}>{tab.currentDraftTitle || tab.pageTitle} (Tab {tab.tabId})</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}

            <details className="fold">
              <summary>补充要求（可选{extraNote.trim() ? ' · 已填写' : ''}）</summary>
              <input
                type="text"
                disabled={rewriting}
                value={extraNote}
                onChange={e => setExtraNote(e.target.value)}
                placeholder={isGithubSource ? '如：非程序员也能看懂、重点讲架构差异、控制在 1200 字内' : '如：面向职场新人、语气更克制、控制在 600 字内'}
              />
            </details>

            {canTransform ? (
              <div className="cta-stack">
                {hasWechatApi && (
                  <button type="button" className="primary-btn" onClick={() => void transformCurrentPage('push-api')} disabled={!readyToTransform || rewriting}>
                    {rewriting ? '正在分析并推入草稿箱…' : isGithubSource ? '深度解析仓库并直推公众号草稿箱' : `一键${ACTION_LABELS[quickAction]}并直推公众号草稿箱`}
                  </button>
                )}
                {hasWechatApi && hasWechatEditor ? (
                  <div className="cta-row">
                    <button type="button" className="secondary-btn" onClick={() => void transformCurrentPage('fill-editor')} disabled={!readyToTransform || rewriting}>
                      填充到编辑页
                    </button>
                    <button type="button" className="secondary-btn" onClick={() => void transformCurrentPage('save')} disabled={!readyToTransform || rewriting}>
                      仅生成并保存
                    </button>
                  </div>
                ) : (
                  <>
                    {hasWechatEditor && (
                      <button type="button" className="primary-btn" onClick={() => void transformCurrentPage('fill-editor')} disabled={!readyToTransform || rewriting}>
                        {rewriting ? '正在生成并填充…' : isGithubSource ? '深度解析仓库并填充到公众号编辑页' : `一键${ACTION_LABELS[quickAction]}并填充到公众号编辑页`}
                      </button>
                    )}
                    <button type="button" className={hasWechatEditor || hasWechatApi ? 'secondary-btn' : 'primary-btn'} onClick={() => void transformCurrentPage('save')} disabled={!readyToTransform || rewriting}>
                      {rewriting ? '正在解析并生成…' : isGithubSource ? `深度解析仓库为${TARGET_LABELS[targetPlatform]}并保存` : `一键${ACTION_LABELS[quickAction]}为${TARGET_LABELS[targetPlatform]}并保存`}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <p className="muted" style={{ marginTop: 10 }}>
                {sourceMode === 'github'
                  ? '请在上方输入有效的 GitHub 公开仓库地址（如 https://github.com/owner/repo 或 owner/repo）。'
                  : context.kind === 'creator'
                    ? '当前为博主主页，请点击上方按钮进入「博主研究」。'
                    : '请打开具体的 X 帖子、小红书笔记、公众号文章、GitHub 开源项目或任意文章网页后点击「刷新识别」，或切到上方「GitHub 仓库地址」直接输入链接。'}
              </p>
            )}
            {rewriteError && <p role="alert" className="error">{rewriteError}</p>}
          </article>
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
