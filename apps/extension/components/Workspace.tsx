import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { extractSchema, type NoteContent } from '../lib/models';
import { filterAndSortNotes, mergeNotes, rankNotes, summarizeSamples, type NoteSortKey } from '../lib/research';
import {
  authorize,
  authorizeAllConfigured,
  defaults,
  formatConnectionSummary,
  generate,
  generateImage,
  loadSettings,
  parseSettingsBackup,
  serializeSettingsBackup,
  storeSettings,
  testModelConnection,
  type ConnectionTestResult,
  type Settings,
} from '../lib/ai';
import { library, saveContent, type SavedContent } from '../lib/storage';
import { download, toHtml, type WechatTheme } from '../lib/export';
import type { Task } from '../lib/prompts';
import { withXPostSource } from '../lib/x-to-wechat';
import { classifyPage } from '../lib/page-context';
import { parseTopics, type TopicOption } from '../lib/topics';
import { formatQuickRecordLabel } from '../lib/quick-rewrite';
import {
  copyWechatRichText,
  fillWechatEditorTab,
  findWechatEditorTabs,
  prepareWechatDraft,
  stripWechatEditorialNotes,
  WECHAT_THEME_CATALOG,
  WECHAT_THEME_MAP,
} from '../lib/wechat-publish';
import { recommendWechatTheme } from '../lib/wechat-themes';
import {
  auditAiSmell,
  buildHumanizerPrompt,
  HUMANIZE_MODE_META,
  type HumanizeMode,
} from '../lib/humanizer';
import {
  applyVisionImagePlaceholders,
  buildVisionRelayoutPrompt,
  prepareVisionThumbnails,
} from '../lib/vision-images';
import {
  authorizeImageCdns,
  authorizeWechatApi,
  clearWechatTokenCache,
  hasWechatApiConfig,
  pushDraftToWechatApi,
  testWechatApiConnection,
  type WechatApiTestResult,
} from '../lib/wechat-api';
import {
  GITHUB_REPO_URL,
  LICENSE_URL,
  NOTICE_URL,
  PRIVACY_POLICY_URL,
  PROJECT_AUTHOR,
  PROJECT_LICENSE,
  type PrivacyConsent,
} from '../lib/privacy';
import type { NoticeTone } from '../lib/notice';
import { clearDebugLogs, formatDebugLogsText, loadDebugLogs, type DebugLogEntry } from '../lib/debug-log';
import { cacheImagesForUrls, clearImageCache, countCachedImages } from '../lib/image-cache';
import { authorizeGitHubApi, fetchGitHubRepoAnalysis } from '../lib/github-repo';

type SettingsTab = 'model' | 'wechat' | 'ops' | 'about';
type StudioTab = 'publish' | 'format' | 'humanize';

export function Workspace({
  section,
  openedDraftId,
  openedNotice,
  consent,
  onRevokeConsent,
  onNotify,
}: {
  section: number;
  openedDraftId?: string;
  openedNotice?: string;
  consent?: PrivacyConsent;
  onRevokeConsent?: () => Promise<void>;
  onNotify?: (message: string, tone?: NoticeTone) => void;
}) {
  const [settings, setSettings] = useState(defaults);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('model');
  const [studioTab, setStudioTab] = useState<StudioTab>('publish');
  const [notes, setNotes] = useState<NoteContent[]>([]);
  const [creatorPage, setCreatorPage] = useState('');
  const [creatorProfile, setCreatorProfile] = useState<{ url: string; author: string | null; avatar: string | null; bio: string | null }>();
  const [source, setSource] = useState('');
  const [requirements, setRequirements] = useState('风格：专业深度；目标用户：；账号定位：；品牌产品：；篇幅：1500–2500字；笔记数量：1–3篇');
  const [output, setOutput] = useState('');
  const [outputSource, setOutputSource] = useState('');
  const [openedRecord, setOpenedRecord] = useState<SavedContent>();
  const [image, setImage] = useState('');
  const [imagePrompt, setImagePrompt] = useState('');
  const [status, setRawStatus] = useState('');
  const setStatus = (message: string, tone?: NoticeTone) => {
    setRawStatus(message);
    onNotify?.(message, tone);
  };
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [records, setRecords] = useState<SavedContent[]>([]);
  const [type, setType] = useState('all');
  const [minimum, setMinimum] = useState(0);
  const [sortBy, setSortBy] = useState<NoteSortKey>('relativeScore');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [wechatTheme, setWechatTheme] = useState<WechatTheme>('auto');
  const [autoInsertImages, setAutoInsertImages] = useState(true);
  const [useFirstImageAsCover, setUseFirstImageAsCover] = useState(true);
  const [stripAuxNotes, setStripAuxNotes] = useState(true);
  const [footnoteLinks, setFootnoteLinks] = useState(true);
  const [macCodeBlock, setMacCodeBlock] = useState(true);
  const [humanizeMode, setHumanizeMode] = useState<HumanizeMode>('colloquial');
  const [wechatPreview, setWechatPreview] = useState<{ html: string; title: string; themeLabel: string; reason: string } | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [testPrompt, setTestPrompt] = useState('你好，请用一句话确认你能正常回复');
  const [testResult, setTestResult] = useState<ConnectionTestResult>();
  const [wechatApiTest, setWechatApiTest] = useState<WechatApiTestResult>();
  const [exportIncludeSecrets, setExportIncludeSecrets] = useState(true);
  const [debugLogs, setDebugLogs] = useState<DebugLogEntry[]>([]);
  const [cachedImageCount, setCachedImageCount] = useState(0);
  const [githubRepoUrl, setGithubRepoUrl] = useState('');

  useEffect(() => {
    loadSettings().then(setSettings).catch(() => setRawStatus('设置读取失败'));
  }, []);

  useEffect(() => {
    if (section !== 5) return;
    // Reset to AI Model tab so onboarding tour anchor [data-tour="ai-config"] is always visible.
    setSettingsTab('model');
    void loadDebugLogs().then(setDebugLogs).catch(() => undefined);
    void countCachedImages().then(setCachedImageCount).catch(() => undefined);
  }, [section]);

  useEffect(() => {
    if (studioTab !== 'format' || !output.trim()) {
      setWechatPreview(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const availableImages = Array.from(new Set([
        ...(image ? [image] : []),
        ...(openedRecord?.original?.images ?? []),
        ...notes.flatMap(n => n.images),
      ].filter(Boolean))).slice(0, 6);
      void prepareWechatDraft(output, wechatTheme, {
        author: settings.wechatAuthor,
        images: autoInsertImages ? availableImages : [],
        coverUrl: image || (useFirstImageAsCover ? (availableImages[0] ?? '') : ''),
        stripAuxNotes,
        footnoteLinks,
        macCodeBlock,
      }).then(payload => {
        if (cancelled) return;
        setWechatPreview({
          html: payload.bodyHtml,
          title: payload.title,
          themeLabel: payload.resolvedThemeLabel ?? WECHAT_THEME_MAP[wechatTheme].label,
          reason: payload.resolvedThemeReason ?? '',
        });
      }).catch(() => {
        if (!cancelled) setWechatPreview(null);
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [studioTab, output, wechatTheme, autoInsertImages, useFirstImageAsCover, stripAuxNotes, footnoteLinks, macCodeBlock, image, openedRecord, notes, settings.wechatAuthor]);

  useEffect(() => {
    if (section !== 4) return;
    let active = true;
    void library.records.orderBy('createdAt').reverse().toArray().then(items => {
      if (!active) return;
      setRecords(items);
      if (!openedDraftId) return;
      const draft = items.find(item => item.id === openedDraftId);
      if (draft) {
        setOpenedRecord(draft);
        setOutput(draft.body);
        setOutputSource(draft.sourceUrl);
        setStudioTab('publish');
        setRawStatus(openedNotice || '稿件已保存到本浏览器，可编辑、精修或推送。');
      }
    }).catch(() => { if (active) setRawStatus('内容库读取失败，请重试。'); });
    return () => { active = false; };
  }, [section, openedDraftId, openedNotice]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus('处理中…', 'loading');
    try {
      await action();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : '操作失败', 'error');
    } finally {
      setBusy(false);
      void loadDebugLogs().then(setDebugLogs).catch(() => undefined);
    }
  }

  async function collect() {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('没有当前网页');
    const response = await Promise.race([
      browser.tabs.sendMessage(tab.id, { type: 'EXTRACT_PAGE' }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('采集超时')), 10000)),
    ]).catch(() => { throw new Error('页面脚本未连接或超时，请刷新支持的网页后重试'); });
    if (!response?.ok) throw new Error(response?.error ?? '采集失败');
    const data = extractSchema.parse(response.data);
    if (!data.notes.length) throw new Error(data.warnings.join(' ') || '没有采集到内容');
    if (section === 1 && classifyPage(data.url).kind !== 'creator') throw new Error('请在小红书博主主页采集研究样本');
    if (data.notes[0]?.platform === 'x' && section !== 3) throw new Error('请在「跨平台创作」中采集 X 帖子');
    const url = new URL(data.url);
    const currentCreator = section === 1 ? `${url.origin}${url.pathname.replace(/\/$/, '')}` : '';
    const merged = currentCreator && currentCreator === creatorPage ? mergeNotes(notes, data.notes) : data.notes;
    setCreatorPage(currentCreator);
    const nextProfile = currentCreator ? { url: currentCreator, author: data.author, avatar: data.avatar, bio: data.bio } : undefined;
    setCreatorProfile(nextProfile);
    setNotes(merged);
    const post = merged[0];
    setSource(
      post?.platform === 'x'
        ? [post.content, post.author && `作者 ${post.author}`, `原帖 ${post.sourceUrl}`].filter(Boolean).join('\n\n')
        : post?.platform === 'github'
          ? post.content
          : nextProfile
            ? JSON.stringify({ creator: nextProfile, summary: summarizeSamples(merged), notes: merged }, null, 2)
            : JSON.stringify(merged, null, 2),
    );
    const collectedImages = merged.flatMap(n => n.images).slice(0, 9);
    if (collectedImages.length > 0) {
      void cacheImagesForUrls(collectedImages, { tabId: tab.id, sourceUrl: data.url, maxCount: 9 })
        .then(() => countCachedImages().then(setCachedImageCount))
        .catch(() => undefined);
    }
    setStatus(`本次采集 ${data.notes.length} 篇，去重后合计 ${merged.length} 篇。${data.warnings.join(' ')}`);
  }

  async function ai(task: Task) {
    if (!source.trim()) throw new Error('请先采集或粘贴素材');
    if (task === 'xToWechat' && /^(?:https?:\/\/\S+\s*)+$/.test(source.trim())) throw new Error('请打开 X 帖子详情后采集，或粘贴帖子正文。');
    const captured = notes[0];
    const sourceUrl = captured?.platform === 'x' && !source.includes(captured.sourceUrl) ? '' : captured?.sourceUrl ?? '';
    const chosenTopic = task === 'xhs' ? topics.find(t => t.id === selectedTopicId) : undefined;
    const promptInput = chosenTopic ? `选中主题：\n${chosenTopic.raw}\n\n${requirements}\n${source}` : `${requirements}\n${source}`;
    const text = await generate(settings, task, promptInput);
    setOpenedRecord(undefined);
    setOutput(task === 'xToWechat' ? withXPostSource(text, sourceUrl) : text);
    setOutputSource(sourceUrl);
    if (task === 'topics') {
      const parsed = parseTopics(text);
      setTopics(parsed);
      setSelectedTopicId(parsed[0]?.id ?? '');
      setStatus(parsed.length ? `已拆解 ${parsed.length} 个选题，点选下方卡片即可生成小红书笔记` : '模型已返回选题，请核对事实后保存');
      return;
    }
    setStatus('模型已返回结果，请在下方编辑或发布');
  }

  const sampleStats = summarizeSamples(notes);
  const modelReady = settings.mode === 'byok'
    ? Boolean(settings.endpoint.trim() && settings.key.trim() && settings.model.trim())
    : Boolean(settings.workerUrl.trim() && settings.token.trim());
  const wechatApiConfigured = hasWechatApiConfig(settings);

  const action = (label: string, fn: () => Promise<void>, className?: string) => (
    <button type="button" className={className} disabled={busy} onClick={() => void run(fn)}>{label}</button>
  );

  const field = (label: string, key: keyof Settings, secret = false, placeholder?: string) => (
    <label>
      {label}
      <input
        type={secret ? 'password' : 'text'}
        value={String(settings[key])}
        placeholder={placeholder}
        onChange={e => setSettings({ ...settings, [key]: e.target.value })}
      />
    </label>
  );

  const renderDraftStudio = (inLibrary: boolean) => {
    const availableImages = Array.from(new Set([
      ...(image ? [image] : []),
      ...(openedRecord?.original?.images ?? []),
      ...notes.flatMap(n => n.images),
    ].filter(Boolean))).slice(0, 6);
    const resolvedCoverUrl = image || (useFirstImageAsCover ? (availableImages[0] ?? '') : '');
    const draftOptions = {
      author: settings.wechatAuthor,
      images: autoInsertImages ? availableImages : [],
      coverUrl: resolvedCoverUrl,
      stripAuxNotes,
      footnoteLinks,
      macCodeBlock,
    };
    const autoRec = wechatTheme === 'auto' && output.trim() ? recommendWechatTheme(output) : null;
    const aiAudit = output.trim() ? auditAiSmell(output) : null;
    const coverSourceLabel: Record<string, string> = {
      'local-file': '本地选择封面',
      'ai-or-url': image ? 'AI 生成封面' : '原帖首图',
      'article-image': '原帖首图',
      'default-media-id': '默认永久素材',
      'auto-card': '自动生成标题封面卡',
    };

    const handleSave = async () => {
      if (!output.trim()) throw new Error('请先填写稿件正文');
      if (openedRecord?.kind === 'quick-rewrite') {
        const title = output.split('\n').find(line => line.trim())?.replace(/^#+\s*/, '').trim() || openedRecord.title;
        const updated = { ...openedRecord, title, body: output };
        await library.records.put(updated);
        setOpenedRecord(updated);
        setRecords(items => items.map(item => item.id === updated.id ? updated : item));
      } else {
        await saveContent({
          title: output.split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 80) || '创作结果',
          kind: section === 1 ? 'research' : 'creation',
          body: output,
          sourceUrl: outputSource,
        });
        if (inLibrary) {
          setRecords(await library.records.orderBy('createdAt').reverse().toArray());
        }
      }
      setStatus('已保存到本地稿件库', 'success');
    };

    const handlePushApi = async () => {
      if (!output.trim()) throw new Error('请先填写稿件正文');
      if (!wechatApiConfigured) {
        throw new Error('请先到顶部「设置 → 公众号」填写 AppID 与 AppSecret；或直接点击免配置的「填充到编辑页」。');
      }
      await authorizeWechatApi(settings, [outputSource, resolvedCoverUrl, ...availableImages]);
      const res = await pushDraftToWechatApi(settings, output, {
        theme: wechatTheme,
        extraImages: autoInsertImages ? availableImages : [],
        coverFile,
        coverUrl: resolvedCoverUrl,
        sourceUrl: outputSource,
        stripAuxNotes,
        footnoteLinks,
        macCodeBlock,
      });
      const warnText = res.warnings.length ? ` 注意：${res.warnings.join(' ')}` : '';
      const themeNote = res.resolvedThemeLabel ? ` · 排版：${res.resolvedThemeLabel}` : '';
      setStatus(
        `已推送成品草稿到微信公众号「草稿箱」（标题：${res.title}${themeNote} · 封面：${coverSourceLabel[res.coverSource] ?? res.coverSource} · 转存插图 ${res.uploadedImages} 张，未自动发布）。请刷新公众号草稿箱预览后发布。${warnText}`,
        res.warnings.length ? 'warning' : 'success',
      );
    };

    const handleFillEditor = async () => {
      if (!output.trim()) throw new Error('请先填写稿件正文');
      const tabs = await findWechatEditorTabs();
      if (!tabs.length) {
        const copied = await copyWechatRichText(output, wechatTheme, draftOptions);
        setStatus(`未检测到已打开的公众号图文编辑页；已按「${copied.resolvedThemeLabel ?? '智能排版'}」复制富文本到剪贴板，打开编辑页按 Ctrl+V 即可粘贴。`, 'warning');
        return;
      }
      const result = await fillWechatEditorTab(tabs[0]!.tabId, output, wechatTheme, draftOptions);
      if (result.ok) {
        const parts = [
          result.filledTitle && '标题',
          result.filledAuthor && '作者',
          result.filledDigest && '摘要',
          result.filledBody && '排版正文',
          result.filledCover && '封面',
        ].filter(Boolean).join('、');
        const extras = [
          result.resolvedThemeLabel && `风格：${result.resolvedThemeLabel}`,
          result.method === 'jsapi' && '官方编辑器直写',
          result.insertedImages > 0 && `已自动插入 ${result.insertedImages} 张配图`,
          result.strippedMetaNotes && '已剔除内部配图备注',
        ].filter(Boolean).join('，');
        const msg = `已填充${parts || '内容'}到公众号编辑页${extras ? `（${extras}）` : ''}，未自动发布。${result.warnings.join(' ')}`;
        setStatus(msg, result.filledBody ? 'success' : 'warning');
      } else {
        setStatus(result.warnings.join(' ') || '填充失败，请重试。', 'warning');
      }
    };

    const handleCopyRichText = async () => {
      if (!output.trim()) throw new Error('请先填写稿件正文');
      const copied = await copyWechatRichText(output, wechatTheme, draftOptions);
      setStatus(`已按「${copied.resolvedThemeLabel ?? '智能排版'}」复制公众号富文本（含样式、代码高亮与插图），切到公众号编辑器正文区按 Ctrl+V 即可粘贴。`, 'success');
    };

    return (
      <article>
        <div className="card-head">
          <div className="row-wrap">
            {inLibrary && (
              <button
                type="button"
                className="btn-sm"
                disabled={busy}
                onClick={() => {
                  setOpenedRecord(undefined);
                  setOutput('');
                  setOutputSource('');
                  setCoverFile(null);
                  setRawStatus('');
                }}
              >
                ← 返回列表
              </button>
            )}
            <h2>{inLibrary ? '稿件编辑' : '生成结果（可编辑）'}</h2>
          </div>
          <div className="row-wrap">
            {action('保存', handleSave, 'btn-sm')}
            {!inLibrary && (
              <button type="button" className="btn-sm" disabled={busy} onClick={() => { setOutput(''); setOpenedRecord(undefined); }}>
                清空
              </button>
            )}
          </div>
        </div>

        <textarea aria-label="稿件正文" rows={14} value={output} onChange={e => setOutput(e.target.value)} />

        {openedRecord?.original && (
          <details className="fold">
            <summary>查看原帖素材（{openedRecord.original.images.length} 张原图）</summary>
            <p style={{ margin: '0 0 4px' }}>
              <a href={openedRecord.original.sourceUrl} target="_blank" rel="noreferrer">打开原帖 ↗</a>
            </p>
            <p style={{ fontWeight: 600, margin: '4px 0' }}>{openedRecord.original.title}</p>
            <p className="muted" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>{openedRecord.original.content}</p>
            {openedRecord.original.images.length > 0 && (
              <div className="row-wrap" style={{ marginTop: 6 }}>
                {openedRecord.original.images.map((url, index) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="badge badge-neutral">原图 {index + 1}</a>
                ))}
              </div>
            )}
          </details>
        )}

        <div className="divider" />

        <div className="sub-tabs" role="tablist" aria-label="稿件工作台">
          <button type="button" aria-pressed={studioTab === 'publish'} onClick={() => setStudioTab('publish')}>发布与导出</button>
          <button type="button" aria-pressed={studioTab === 'format'} onClick={() => setStudioTab('format')}>排版与预览</button>
          <button type="button" aria-pressed={studioTab === 'humanize'} onClick={() => setStudioTab('humanize')}>
            去 AI 味{aiAudit ? ` (${aiAudit.score})` : ''}
          </button>
        </div>

        {studioTab === 'publish' && (
          <div>
            {(coverFile || resolvedCoverUrl) && (
              <div className="cover-preview-strip">
                {!coverFile && resolvedCoverUrl && (
                  <img src={resolvedCoverUrl} referrerPolicy="no-referrer" alt="公众号封面预览" />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>
                    {coverFile ? `本地封面：${coverFile.name}` : `默认封面：${image ? 'AI 生成图' : '原帖首图'}`}
                  </div>
                  <div className="hint" style={{ margin: 0 }}>
                    {autoInsertImages && availableImages.length > 0
                      ? `正文已自动关联 ${availableImages.length} 张配图`
                      : '仅设置封面，不在正文自动插图'}
                  </div>
                </div>
              </div>
            )}

            <div className="cta-stack">
              {wechatApiConfigured ? (
                <>
                  {action('一键推送到公众号草稿箱（官方 API）', handlePushApi, 'primary-btn')}
                  <div className="cta-row">
                    {action('填充到编辑页', handleFillEditor, 'secondary-btn')}
                    {action('复制富文本', handleCopyRichText, 'secondary-btn')}
                  </div>
                </>
              ) : (
                <>
                  {action('填充到公众号编辑页（免配置）', handleFillEditor, 'primary-btn')}
                  <div className="cta-row">
                    {action('推草稿箱 (API)', handlePushApi, 'secondary-btn')}
                    {action('复制富文本', handleCopyRichText, 'secondary-btn')}
                  </div>
                </>
              )}
            </div>

            <details className="fold">
              <summary>封面与插图选项（{availableImages.length} 张可用原图）</summary>
              <label className="check-inline">
                <input type="checkbox" checked={useFirstImageAsCover} onChange={e => setUseFirstImageAsCover(e.target.checked)} />
                <span>优先用原帖首图（如小红书首图）当公众号封面</span>
              </label>
              <label className="check-inline">
                <input type="checkbox" checked={autoInsertImages} onChange={e => setAutoInsertImages(e.target.checked)} />
                <span>正文自动插入原帖配图（共 {availableImages.length} 张）</span>
              </label>
              <label style={{ marginBottom: 0 }}>
                自定义封面图（可选，覆盖默认封面）
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => setCoverFile(e.target.files?.[0] ?? null)} />
              </label>
            </details>

            <div className="row-wrap" style={{ marginTop: 10 }}>
              <span className="muted" style={{ marginRight: 2 }}>导出：</span>
              <button type="button" className="btn-sm" onClick={() => download(output, 'virallens.md', 'text/markdown')}>Markdown</button>
              <button type="button" className="btn-sm" onClick={() => download(toHtml(output), 'virallens.html', 'text/html')}>HTML</button>
              <button type="button" className="btn-sm" onClick={() => download(output, 'virallens.txt')}>TXT</button>
              {action('复制纯文本', async () => { await navigator.clipboard.writeText(output); setStatus('已复制纯文本', 'success'); }, 'btn-sm')}
            </div>
          </div>
        )}

        {studioTab === 'format' && (
          <div>
            <label style={{ marginTop: 0 }}>
              排版风格（开源「文颜」引擎）
              <select aria-label="公众号排版主题" value={wechatTheme} onChange={e => setWechatTheme(e.target.value as WechatTheme)}>
                {WECHAT_THEME_CATALOG.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <p className="hint" style={{ marginBottom: 10 }}>
              {autoRec ? `智能匹配：${autoRec.reason}` : WECHAT_THEME_MAP[wechatTheme].tagline}
            </p>

            <div className={availableImages.length > 0 ? 'cta-row' : undefined}>
              {action('AI 智能精排', async () => {
                if (!output.trim()) throw new Error('请先填写稿件正文');
                const formatted = await generate(settings, 'wechatFormat', output);
                const cleaned = stripAuxNotes ? (stripWechatEditorialNotes(formatted).markdown || formatted) : formatted;
                setOutput(cleaned);
                setStatus('AI 已完成公众号结构精排（未改动原事实），下方已更新预览。', 'success');
              }, availableImages.length > 0 ? 'secondary-btn' : 'primary-btn')}

              {availableImages.length > 0 && action(`识图配图排版 (${availableImages.length}图)`, async () => {
                if (!output.trim()) throw new Error('请先填写稿件正文');
                if (settings.mode !== 'byok') {
                  throw new Error('识图配图排版需在「设置 → AI 模型」使用支持看图的自填模型（如 gpt-6.1-sol、GPT-4o、Gemini、Claude）。');
                }
                await authorizeImageCdns([outputSource, ...availableImages]);
                const prepared = await prepareVisionThumbnails(availableImages, 6);
                if (!prepared.length) throw new Error('没有找到可用的原帖配图');
                const prompt = buildVisionRelayoutPrompt(output, prepared.length);
                const relayout = await generate(
                  { ...settings, vision: true },
                  'visionLayout',
                  prompt,
                  prepared.map(p => p.payloadUrl),
                );
                const resolved = applyVisionImagePlaceholders(relayout, prepared.map(p => p.originalUrl));
                const cleaned = stripAuxNotes ? (stripWechatEditorialNotes(resolved.markdown).markdown || resolved.markdown) : resolved.markdown;
                setOutput(cleaned);
                setStatus(
                  resolved.placedCount > 0
                    ? `已完成识图图文对应排版：已自动把 ${resolved.placedCount} 张原图放到对应文字下方，下方已更新预览。`
                    : '识图完成，但模型认为现有原图与段落匹配度不高，未强行插图（可手动调整）。',
                  resolved.placedCount > 0 ? 'success' : 'warning',
                );
              }, 'primary-btn')}
            </div>

            {availableImages.length > 0 && (
              <p className="hint">提示：开启识图的话排版效果会更好，但是可能消耗更多额度。</p>
            )}

            <details className="fold">
              <summary>排版细节开关</summary>
              <label className="check-inline">
                <input type="checkbox" checked={footnoteLinks} onChange={e => setFootnoteLinks(e.target.checked)} />
                <span>外链自动转文末脚注（防止公众号吞掉链接）</span>
              </label>
              <label className="check-inline">
                <input type="checkbox" checked={macCodeBlock} onChange={e => setMacCodeBlock(e.target.checked)} />
                <span>代码块启用 Mac 样式与语法高亮</span>
              </label>
              <label className="check-inline">
                <input type="checkbox" checked={stripAuxNotes} onChange={e => setStripAuxNotes(e.target.checked)} />
                <span>自动清理「配图建议 / 封面文案 / 话题标签」等内部备注</span>
              </label>
            </details>

            <div className="wechat-preview-box">
              <div className="row" style={{ marginBottom: 8 }}>
                <span className="badge">实时效果预览 · {wechatPreview?.themeLabel ?? WECHAT_THEME_MAP[wechatTheme].label}</span>
              </div>
              {wechatPreview ? (
                <>
                  <h3 style={{ margin: '0 0 10px', fontSize: 17, lineHeight: 1.4 }}>{wechatPreview.title}</h3>
                  <div className="wechat-preview-body" dangerouslySetInnerHTML={{ __html: wechatPreview.html }} />
                </>
              ) : (
                <p className="muted">正在渲染公众号排版效果…</p>
              )}
            </div>
          </div>
        )}

        {studioTab === 'humanize' && (
          <div>
            {aiAudit ? (
              <>
                <div className="row" style={{ marginBottom: 8 }}>
                  <span className="control-label" style={{ margin: 0 }}>AI 味体检结果</span>
                  <span className={`badge ${aiAudit.level === 'heavy' ? 'badge-danger' : aiAudit.level === 'mild' ? 'badge-warn' : ''}`}>
                    自然度 {aiAudit.score}/100 · {aiAudit.levelLabel}
                  </span>
                </div>
                {aiAudit.hits.length > 0 ? (
                  <ul className="consent-list" style={{ margin: '6px 0 10px', fontSize: 12 }}>
                    {aiAudit.hits.slice(0, 4).map(hit => (
                      <li key={hit.ruleId}>
                        <strong>{hit.category}</strong>：{hit.label}（{hit.count} 处，如 {hit.samples.slice(0, 2).map(s => `「${s}」`).join('、')}）
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted" style={{ margin: '4px 0 10px' }}>未检出常见 AI 套话或内部配图备注，读起来比较自然。</p>
                )}
              </>
            ) : (
              <p className="muted">输入正文后自动检测 AI 味。</p>
            )}

            <div className="control-group">
              <span className="control-label">精修风格</span>
              <div className="segmented three">
                {(['colloquial', 'natural', 'plain'] as HumanizeMode[]).map(m => (
                  <button key={m} type="button" disabled={busy} aria-pressed={humanizeMode === m} onClick={() => setHumanizeMode(m)}>
                    {HUMANIZE_MODE_META[m].label.split('（')[0]}
                  </button>
                ))}
              </div>
              <p className="hint">{HUMANIZE_MODE_META[humanizeMode].hint}</p>
            </div>

            {action('一键去 AI 味精修（保事实 · 删套话与备注）', async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              const currentAudit = auditAiSmell(output);
              const refined = await generate(settings, 'humanize', buildHumanizerPrompt(output, humanizeMode, currentAudit));
              const cleaned = stripAuxNotes ? (stripWechatEditorialNotes(refined).markdown || refined) : refined;
              const nextAudit = auditAiSmell(cleaned);
              setOutput(cleaned);
              setStatus(`已完成「${HUMANIZE_MODE_META[humanizeMode].label.split('（')[0]}」去 AI 味精修：自然度 ${currentAudit.score} → ${nextAudit.score}/100（未改动原事实）。`, 'success');
            }, 'primary-btn')}
          </div>
        )}
      </article>
    );
  };

  return (
    <div>
      {section === 5 ? (
        <>
          <div className="sub-tabs" role="tablist" aria-label="设置分类">
            <button type="button" aria-pressed={settingsTab === 'model'} onClick={() => setSettingsTab('model')}>AI 模型</button>
            <button type="button" aria-pressed={settingsTab === 'wechat'} onClick={() => setSettingsTab('wechat')}>公众号</button>
            <button type="button" aria-pressed={settingsTab === 'ops'} onClick={() => setSettingsTab('ops')}>备份与日志</button>
            <button type="button" aria-pressed={settingsTab === 'about'} onClick={() => setSettingsTab('about')}>关于</button>
          </div>

          {settingsTab === 'model' && (
            <article data-tour="ai-config">
              <div className="card-head">
                <h2>模型配置</h2>
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={busy}
                    onClick={() => setSettingsTab('ops')}
                  >
                    导入 / 备份配置
                  </button>
                  <span className={`badge ${modelReady ? '' : 'badge-warn'}`}>{modelReady ? '已配置' : '待配置'}</span>
                </div>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>所有密钥仅保存在本浏览器，绝不上传给开发者。</p>

              <div className="control-group">
                <span className="control-label">接入方式</span>
                <div className="segmented">
                  <button type="button" aria-pressed={settings.mode === 'byok'} onClick={() => setSettings({ ...settings, mode: 'byok' })}>
                    自填模型 Key（推荐）
                  </button>
                  <button type="button" aria-pressed={settings.mode === 'saas'} onClick={() => setSettings({ ...settings, mode: 'saas' })}>
                    连接云端服务
                  </button>
                </div>
                <p className="hint">
                  {settings.mode === 'byok'
                    ? '直连大模型商或自建中转站，支持文字、识图排版与生图。'
                    : '填写团队管理员提供的云端地址和访问口令，无需自备 Key。'}
                </p>
              </div>

              {settings.mode === 'byok' ? (
                <>
                  <label>
                    模型平台
                    <select
                      value={settings.provider}
                      onChange={e => {
                        const p = e.target.value as Settings['provider'];
                        const endpoints = {
                          openai: 'https://api.openai.com/v1',
                          claude: 'https://api.anthropic.com/v1',
                          gemini: 'https://generativelanguage.googleapis.com/v1beta',
                          deepseek: 'https://api.deepseek.com',
                          custom: '',
                        };
                        setSettings({ ...settings, provider: p, endpoint: endpoints[p], model: '' });
                      }}
                    >
                      <option value="openai">OpenAI / 兼容接口</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="claude">Anthropic Claude</option>
                      <option value="custom">自定义兼容地址</option>
                    </select>
                  </label>
                  {field('API 地址（或中转地址）', 'endpoint', false, 'https://api.openai.com/v1')}
                  {field('API Key', 'key', true, 'sk-...')}
                  {field('文本模型名称', 'model', false, '如 gpt-6.1-sol / deepseek-chat / gemini-2.5-flash')}
                  <label className="check-inline">
                    <input type="checkbox" checked={settings.vision} onChange={e => setSettings({ ...settings, vision: e.target.checked })} />
                    <span>当前模型支持看图（OpenAI 兼容视觉输入）</span>
                  </label>

                  <div className="cta-stack">
                    {action('保存并授权文本模型', async () => {
                      await authorize(settings);
                      await storeSettings(settings);
                      setStatus('配置已保存，模型接口权限已授予', 'success');
                    }, 'primary-btn')}
                  </div>

                  <details className="fold">
                    <summary>可选：图片生成模型（生成封面 / 配图）</summary>
                    {field('图片 API 地址', 'imageEndpoint')}
                    {field('图片 API Key', 'imageKey', true)}
                    {field('图片模型名称', 'imageModel')}
                    {action('保存并授权图片模型', async () => {
                      await authorize(settings, true);
                      await storeSettings(settings);
                      setStatus('图片模型已授权并保存', 'success');
                    }, 'secondary-btn')}
                  </details>
                </>
              ) : (
                <>
                  {field('云端服务地址（Worker URL）', 'workerUrl')}
                  {field('访问口令（Token）', 'token', true)}
                  <div className="cta-stack">
                    {action('保存并授权云端服务', async () => {
                      await authorize(settings);
                      await storeSettings(settings);
                      setStatus('云端服务配置已保存并授权', 'success');
                    }, 'primary-btn')}
                  </div>
                </>
              )}

              <details className="fold">
                <summary>可选：GitHub 仓库解析 Token（提升至 5000 次/小时）</summary>
                <p className="hint" style={{ marginTop: 0 }}>
                  不填也能直接解析任意公开仓库（匿名每小时 60 次）；高频使用时可填只读 Personal Access Token（仅存本地，绝不上传）。
                </p>
                {field('GitHub Token（可选，ghp_ 或 github_pat_ 开头）', 'githubToken', true, 'ghp_...')}
                {action('保存并授权 GitHub 接口', async () => {
                  await authorizeGitHubApi();
                  await storeSettings(settings);
                  setStatus('GitHub 接口已授权，配置已保存本地', 'success');
                }, 'secondary-btn')}
              </details>

              <details className="fold" open={Boolean(testResult)}>
                <summary>连通性验证与短对话测试</summary>
                <p className="hint" style={{ marginTop: 0 }}>连通测试仅消耗极少 Token（限 16 输出 Token，云端模式 0 消耗）。</p>
                <div className="cta-stack" style={{ marginTop: 8 }}>
                  {action('快速测试连通性', async () => {
                    await authorize(settings);
                    const res = await testModelConnection(settings);
                    setTestResult(res);
                    setStatus(`连通成功！${formatConnectionSummary(res)}`, 'success');
                  }, 'secondary-btn')}
                </div>
                <label>
                  短对话测试（限 128 输出 Token）
                  <input type="text" value={testPrompt} onChange={e => setTestPrompt(e.target.value)} placeholder="输入一句简短测试消息" />
                </label>
                {action('发送测试对话', async () => {
                  if (!testPrompt.trim()) throw new Error('请输入一句简短测试消息');
                  await authorize(settings);
                  const res = await testModelConnection(settings, testPrompt);
                  setTestResult(res);
                  setStatus(`测试对话成功！${formatConnectionSummary(res)}`, 'success');
                }, 'secondary-btn')}
                {testResult && (
                  <div className="test-receipt">
                    <small>模型：{testResult.model} · {formatConnectionSummary(testResult)}</small>
                    <p><strong>回复：</strong>{testResult.reply}</p>
                  </div>
                )}
              </details>

              <div className="divider" />
              <div className="row">
                <span className="muted">清理全部本地保存的密钥</span>
                {action('清空本地密钥', async () => {
                  const next = { ...settings, key: '', imageKey: '', token: '', wechatAppSecret: '', githubToken: '' };
                  await storeSettings(next);
                  await clearWechatTokenCache().catch(() => undefined);
                  setSettings(next);
                  setTestResult(undefined);
                  setWechatApiTest(undefined);
                  setStatus('本地密钥已清空', 'info');
                }, 'btn-sm btn-danger')}
              </div>
            </article>
          )}

          {settingsTab === 'wechat' && (
            <article>
              <div className="card-head">
                <h2>公众号开发者接口</h2>
                <span className={`badge ${wechatApiConfigured ? '' : 'badge-neutral'}`}>
                  {wechatApiConfigured ? '已配置' : '可选'}
                </span>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>
                配置后可一键直推公众号「草稿箱」（绝不自动群发）。不配置也能直接用免配置的「填充到公众号编辑页」。
              </p>

              {field('公众号 AppID（设置与开发 → 基本配置）', 'wechatAppId')}
              {field('公众号 AppSecret（仅存本地）', 'wechatAppSecret', true)}
              {field('默认作者名（≤ 8 字）', 'wechatAuthor')}

              <details className="fold">
                <summary>高级选项（默认封面 / 自有反代）</summary>
                {field('默认封面永久素材 media_id（留空自动用原帖首图）', 'wechatDefaultThumbMediaId')}
                {field('自有反代地址（留空直连微信官方）', 'wechatApiProxy', false, 'https://api.weixin.qq.com')}
              </details>

              <div className="cta-row" style={{ marginTop: 12 }}>
                {action('保存并授权', async () => {
                  await authorizeWechatApi(settings);
                  await storeSettings(settings);
                  await clearWechatTokenCache().catch(() => undefined);
                  setStatus('公众号开发者配置已保存并授予域名权限', 'success');
                }, 'primary-btn')}
                {action('测试连通性', async () => {
                  await authorizeWechatApi(settings);
                  await storeSettings(settings);
                  const res = await testWechatApiConnection(settings);
                  setWechatApiTest(res);
                  setStatus(`公众号草稿箱接口连通成功！耗时 ${res.latencyMs} ms · 当前草稿箱共有 ${res.draftCount} 篇草稿`, 'success');
                }, 'secondary-btn')}
              </div>

              {wechatApiTest && (
                <div className="test-receipt">
                  <small>公众号接口已连通 · 耗时 {wechatApiTest.latencyMs} ms · 草稿箱现有 {wechatApiTest.draftCount} 篇</small>
                </div>
              )}
            </article>
          )}

          {settingsTab === 'ops' && (
            <>
              <article>
                <div className="card-head">
                  <h2>配置备份与恢复</h2>
                  <span className="badge badge-neutral">重装免重填</span>
                </div>
                <p className="muted" style={{ marginTop: 0 }}>导出当前大模型和公众号全部配置，换设备或重装时导入即可秒恢复。</p>
                <label className="check-inline">
                  <input type="checkbox" checked={exportIncludeSecrets} onChange={e => setExportIncludeSecrets(e.target.checked)} />
                  <span>导出时包含密钥（仅本人本地保管，切勿发给他人）</span>
                </label>
                <div className="cta-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={busy}
                    onClick={() => {
                      const json = serializeSettingsBackup(settings, exportIncludeSecrets);
                      const filename = exportIncludeSecrets ? 'virallens-settings.json' : 'virallens-settings-no-secrets.json';
                      download(json, filename, 'application/json');
                      setStatus(
                        exportIncludeSecrets
                          ? `已导出完整配置文件（${filename}，含密钥，请妥善本地保管）。`
                          : `已导出不含密钥的配置文件（${filename}）。`,
                        'success',
                      );
                    }}
                  >
                    导出配置 (JSON)
                  </button>
                  {action('一键授权全部接口', async () => {
                    const origins = await authorizeAllConfigured(settings);
                    await storeSettings(settings);
                    setStatus(`已一次性授权 ${origins.length} 个接口域名权限并保存配置！`, 'success');
                  }, 'secondary-btn')}
                </div>
                <label style={{ marginBottom: 0 }}>
                  导入配置文件恢复
                  <input
                    type="file"
                    accept=".json,application/json"
                    disabled={busy}
                    onChange={e => {
                      const input = e.target;
                      const file = input.files?.[0];
                      if (!file) return;
                      void run(async () => {
                        try {
                          const { settings: restored, includesSecrets } = parseSettingsBackup(await file.text());
                          await storeSettings(restored);
                          await clearWechatTokenCache().catch(() => undefined);
                          setSettings(restored);
                          setTestResult(undefined);
                          setWechatApiTest(undefined);
                          setStatus(
                            includesSecrets
                              ? '配置文件已导入并保存（含密钥）！如为重装，请点一下「一键授权全部接口」。'
                              : '配置文件已导入并保存（不含密钥，请补填 API Key / AppSecret）。',
                            'success',
                          );
                        } finally {
                          input.value = '';
                        }
                      });
                    }}
                  />
                </label>
                <div className="divider" />
                <div className="row">
                  <span className="muted">本地图片缓存（防外链转存失败）：已缓存 {cachedImageCount} 张</span>
                  {action('清空图片缓存', async () => {
                    await clearImageCache();
                    setCachedImageCount(0);
                    setStatus('本地浏览器图片缓存已清空', 'info');
                  }, 'btn-sm')}
                </div>
              </article>

              <article>
                <div className="card-head">
                  <h2>排障日志（自动脱敏）</h2>
                  <div className="row-wrap">
                    <span className="badge badge-neutral">{debugLogs.length} 条</span>
                    <button
                      type="button"
                      className="btn-sm"
                      disabled={busy}
                      onClick={() => void loadDebugLogs().then(items => { setDebugLogs(items); setStatus(`已刷新日志（共 ${items.length} 条）`, 'info'); })}
                    >
                      刷新
                    </button>
                  </div>
                </div>
                <p className="muted" style={{ marginTop: 0 }}>所有 API Key、AppSecret 与 Token 已自动打码脱敏，可放心复制用于排查报错。</p>
                <div className="action-grid" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={busy || !debugLogs.length}
                    onClick={() => void run(async () => {
                      await navigator.clipboard.writeText(formatDebugLogsText(debugLogs));
                      setStatus('已复制脱敏运行日志，可直接粘贴排查问题', 'success');
                    })}
                  >
                    一键复制日志
                  </button>
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={busy || !debugLogs.length}
                    onClick={() => {
                      download(formatDebugLogsText(debugLogs), 'virallens-debug-log.txt', 'text/plain');
                      setStatus('已导出脱敏日志文件', 'success');
                    }}
                  >
                    导出 .txt
                  </button>
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={busy || !debugLogs.length}
                    onClick={() => void run(async () => {
                      await clearDebugLogs();
                      setDebugLogs([]);
                      setStatus('运行日志已清空', 'info');
                    })}
                  >
                    清空
                  </button>
                </div>
                {debugLogs.length > 0 ? (
                  <div className="debug-log-list">
                    {debugLogs.map(item => (
                      <div key={item.id} className="debug-log-item">
                        <div className="debug-log-meta">
                          <span className={`debug-level debug-level-${item.level}`}>{item.level}</span>
                          <span>[{item.scope}]</span>
                          <span>{item.time.slice(11, 19)}</span>
                        </div>
                        <div>{item.summary}</div>
                        {item.detail && <div className="debug-log-detail">{item.detail}</div>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">暂无日志。发起一次测试、改写或推送后会自动记录。</p>
                )}
              </article>
            </>
          )}

          {settingsTab === 'about' && (
            <article>
              <div className="card-head">
                <h2>隐私授权与开源声明</h2>
                <span className="badge">{consent?.accepted ? `已授权 v${consent.version}` : '未授权'}</span>
              </div>
              <p className="muted">
                {consent?.accepted && consent.acceptedAt ? `授权时间：${consent.acceptedAt}` : '尚未完成隐私授权。'}
              </p>
              <p className="muted">
                项目原作者：{PROJECT_AUTHOR} · 开源协议：{PROJECT_LICENSE}（二次开发与再分发必须保留原作者署名、LICENSE 与 NOTICE 声明）。
              </p>
              <p className="meta-links">
                <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">GitHub 开源仓库</a> ·{' '}
                <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">隐私政策</a> ·{' '}
                <a href={LICENSE_URL} target="_blank" rel="noreferrer">LICENSE</a> ·{' '}
                <a href={NOTICE_URL} target="_blank" rel="noreferrer">NOTICE 署名声明</a>
              </p>
              {onRevokeConsent && (
                <div style={{ marginTop: 12 }}>
                  {action('撤回隐私授权', async () => { await onRevokeConsent(); setStatus('已撤回隐私授权'); }, 'btn-sm btn-danger')}
                </div>
              )}
            </article>
          )}
        </>
      ) : section === 4 ? (
        <div data-tour="local-library">
          {output || openedRecord ? (
            renderDraftStudio(true)
          ) : (
            <article>
              <div className="card-head">
                <h2>我的稿件（{records.length}）</h2>
                <div className="row-wrap">
                  {action('刷新', async () => {
                    setRecords(await library.records.orderBy('createdAt').reverse().toArray());
                    setStatus('本地稿件库已刷新', 'info');
                  }, 'btn-sm')}
                  {action('导出备份', async () => {
                    download(JSON.stringify(await library.records.toArray(), null, 2), 'virallens-backup.json', 'application/json');
                    setStatus('全部稿件已导出（不含密钥）', 'success');
                  }, 'btn-sm')}
                </div>
              </div>

              <input
                placeholder="搜索标题、正文或类型…"
                value={query}
                onChange={e => setQuery(e.target.value)}
                style={{ marginBottom: 8 }}
              />

              {records
                .filter(r => `${r.title} ${r.body} ${r.kind} ${formatQuickRecordLabel(r.meta)}`.toLowerCase().includes(query.toLowerCase()))
                .map(r => (
                  <div key={r.id} className="draft-item">
                    <div
                      className="draft-item-main"
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setOpenedRecord(r);
                        setOutput(r.body);
                        setOutputSource(r.sourceUrl);
                        setStudioTab('publish');
                        setRawStatus('已打开稿件，可直接精修、排版预览或推送。');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setOpenedRecord(r);
                          setOutput(r.body);
                          setOutputSource(r.sourceUrl);
                          setStudioTab('publish');
                        }
                      }}
                    >
                      <div className="draft-item-title">{r.title || '未命名稿件'}</div>
                      <div className="draft-item-meta">
                        {r.kind === 'quick-rewrite' ? formatQuickRecordLabel(r.meta) : r.kind} · {r.createdAt.slice(0, 16).replace('T', ' ')}
                      </div>
                    </div>
                    <div className="row-wrap" style={{ flex: 'none' }}>
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => {
                          setOpenedRecord(r);
                          setOutput(r.body);
                          setOutputSource(r.sourceUrl);
                          setStudioTab('publish');
                        }}
                      >
                        打开
                      </button>
                      {action('删除', async () => {
                        await library.records.delete(r.id);
                        setRecords(items => items.filter(x => x.id !== r.id));
                        setStatus('稿件已删除', 'info');
                      }, 'btn-sm')}
                    </div>
                  </div>
                ))}

              {!records.length && <p className="muted">还没有保存的稿件。回到「一键创作」生成后会自动存到这里。</p>}
            </article>
          )}
        </div>
      ) : (
        <>
          <article className="card-compact">
            <div className="card-head">
              <h2>素材采集</h2>
              {notes.length > 0 && <span className="badge">已采集 {notes.length} 篇</span>}
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              {section === 1
                ? '打开小红书博主主页后采集；下滑加载更多后再点一次可增量追加。'
                : '只读取当前已加载的可见内容，绝不自动翻页或后台抓取。'}
            </p>
            <div className="cta-row">
              {action('采集当前页 / 增量采集', collect, 'primary-btn')}
              <button
                type="button"
                className="secondary-btn"
                disabled={busy}
                onClick={() => {
                  setNotes([]);
                  setCreatorPage('');
                  setCreatorProfile(undefined);
                  setSource('');
                  setTopics([]);
                  setSelectedTopicId('');
                  setStatus('采集样本已清空', 'info');
                }}
              >
                清空样本
              </button>
            </div>

            {section === 3 && (
              <details className="fold">
                <summary>按地址深度解析 GitHub 公开仓库（无需打开网页）</summary>
                <label style={{ marginTop: 0 }}>
                  仓库地址或 owner/repo
                  <input
                    type="text"
                    value={githubRepoUrl}
                    onChange={e => setGithubRepoUrl(e.target.value)}
                    placeholder="如 https://github.com/homxuwang/ViralLens 或 owner/repo"
                  />
                </label>
                {action('抓取目录树、配置与 README', async () => {
                  if (!githubRepoUrl.trim()) throw new Error('请先输入 GitHub 公开仓库地址');
                  await authorizeGitHubApi();
                  const { note, summary } = await fetchGitHubRepoAnalysis(githubRepoUrl, {
                    githubToken: settings.githubToken,
                  });
                  setCreatorPage('');
                  setCreatorProfile(undefined);
                  setNotes([note]);
                  setSource(note.content);
                  if (note.images.length > 0) {
                    void cacheImagesForUrls(note.images, { sourceUrl: note.sourceUrl, maxCount: 9 })
                      .then(() => countCachedImages().then(setCachedImageCount))
                      .catch(() => undefined);
                  }
                  setStatus(
                    `已深度解析 ${summary.slug}（${summary.treeFileCount} 文件 · ${summary.manifestFilesRead.length} 份核心配置 · ${summary.images.length} 张演示图），可直接点下方按钮生成。`,
                    'success',
                  );
                }, 'secondary-btn')}
              </details>
            )}

            <details className="fold">
              <summary>手动粘贴素材 / 导入文件（可选{source.trim() ? ' · 已有素材' : ''}）</summary>
              <label style={{ marginTop: 0 }}>
                粘贴素材、帖子正文或字幕
                <textarea rows={5} value={source} onChange={e => setSource(e.target.value)} />
              </label>
              <label style={{ marginBottom: 0 }}>
                导入 TXT / Markdown（≤ 2 MB）
                <input
                  type="file"
                  accept=".txt,.md"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void run(async () => {
                        if (file.size > 2_000_000) throw new Error('文件请小于 2 MB');
                        setSource(await file.text());
                        setStatus('文件已导入本地', 'success');
                      });
                    }
                  }}
                />
              </label>
            </details>

            {section !== 1 && notes.length > 0 && (
              <details className="fold">
                <summary>查看已采集原内容（{notes.length} 篇）</summary>
                {notes.map(n => (
                  <div key={n.id} className="note">
                    <h3 style={{ margin: '0 0 2px' }}>{n.title || '无标题'}</h3>
                    <small>{n.author ?? '作者未知'} · {n.noteType} · {n.publishedAt ?? '时间未知'}</small>
                    <p className="muted" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>{n.content || '正文未在当前页加载'}</p>
                    {n.images.length > 0 && (
                      <div className="row-wrap">
                        {n.images.slice(0, 6).map(url => (
                          <img key={url} src={url} referrerPolicy="no-referrer" alt="原始素材预览" loading="lazy" style={{ width: '30%', borderRadius: 6 }} />
                        ))}
                      </div>
                    )}
                    {n.video && <video controls src={n.video} style={{ width: '100%', marginTop: 6 }} />}
                  </div>
                ))}
              </details>
            )}
          </article>

          {section === 1 && (
            <article>
              <div className="card-head">
                <h2>博主样本（{sampleStats.total} 篇）</h2>
                {notes.length > 0 && action('保存样本', async () => {
                  await saveContent({
                    title: `${creatorProfile?.author ?? '博主'} 笔记样本 ${notes.length} 篇`,
                    kind: 'notes',
                    body: JSON.stringify({ creator: creatorProfile ?? null, summary: sampleStats, notes }),
                    sourceUrl: creatorProfile?.url ?? notes[0]?.sourceUrl ?? '',
                  });
                  setStatus('样本已保存到「我的稿件」', 'success');
                }, 'btn-sm')}
              </div>

              {creatorProfile && (
                <div className="creator-card">
                  {creatorProfile.avatar && <img className="avatar" src={creatorProfile.avatar} alt={creatorProfile.author ?? '博主头像'} />}
                  <div style={{ minWidth: 0 }}>
                    <strong>{creatorProfile.author ?? '昵称未知'}</strong>
                    <p className="muted">{creatorProfile.bio ?? '简介未显示'}</p>
                    <a className="url" href={creatorProfile.url} target="_blank" rel="noreferrer">{creatorProfile.url}</a>
                  </div>
                </div>
              )}

              <div className="row-wrap" style={{ marginBottom: 6 }}>
                <span className="badge badge-neutral">图文 {sampleStats.image}</span>
                <span className="badge badge-neutral">视频 {sampleStats.video}</span>
                {sampleStats.unknown > 0 && <span className="badge badge-neutral">未知 {sampleStats.unknown}</span>}
              </div>

              <details className="fold">
                <summary>筛选、排序与分数说明</summary>
                <div className="filters">
                  <label>类型<select value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option><option value="image">图文</option><option value="video">视频</option></select></label>
                  <label>排序<select value={sortBy} onChange={e => setSortBy(e.target.value as NoteSortKey)}><option value="relativeScore">综合相对分</option><option value="likes">点赞数</option><option value="collects">收藏数</option><option value="comments">评论数</option><option value="publishedAt">发布时间</option></select></label>
                  <label>最低相对分<input type="number" min="0" step="0.5" value={minimum} onChange={e => setMinimum(Number(e.target.value))} /></label>
                  <label>发布日期起<input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} /></label>
                  <label>发布日期至<input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} /></label>
                </div>
                <p className="hint">内部相对分按同账号同类型中位数归一化（赞 40%、藏 40%、评 20%），仅供参考。</p>
                {sampleStats.total > 0 && (
                  <p className="hint">缺失字段：无赞 {sampleStats.missingLikes} · 无藏 {sampleStats.missingCollects} · 无评 {sampleStats.missingComments} · 无时间 {sampleStats.missingPublishedAt}</p>
                )}
              </details>

              {filterAndSortNotes(rankNotes(notes), { noteType: type, minScore: minimum, sortBy, dateFrom, dateTo }).map(n => (
                <div className="note" key={n.id}>
                  <a href={n.sourceUrl} target="_blank" rel="noreferrer">{n.title || '无标题'}</a>
                  <small>{n.noteType} · {n.publishedAt ?? '时间未知'} · 赞 {n.metrics.likes ?? '-'} · 藏 {n.metrics.collects ?? '-'} · 评 {n.metrics.comments ?? '-'} · 相对分 {n.relativeScore?.toFixed(2) ?? '-'}</small>
                </div>
              ))}
            </article>
          )}

          <article>
            <div className="card-head">
              <h2>{section === 1 ? '博主深度分析' : section === 2 ? '单篇拆解与创作' : '跨平台转换'}</h2>
            </div>

            {section === 1 ? (
              action('生成 15 项赛道、定位与可模仿性报告', () => ai('research'), 'primary-btn')
            ) : (
              <div className="action-grid">
                {section === 2 && (
                  <>
                    {action('单篇结构与优化分析', () => ai('analyze'))}
                    {action('原创标题和正文', () => ai('rewrite'))}
                    {action('视频口播与分镜', () => ai('script'))}
                  </>
                )}
                {section === 3 && (
                  <>
                    {action('GitHub → 公众号推荐', () => ai('githubWechat'))}
                    {action('GitHub → 小红书推荐', () => ai('githubXhs'))}
                    {action('X 热帖 → 公众号文章', () => ai('xToWechat'))}
                    {action('小红书 → 公众号全文', () => ai('wechat'))}
                    {action('小红书 → 公众号大纲', () => ai('outline'))}
                    {action('公众号 → 拆选题卡片', () => ai('topics'))}
                    {action('选中主题 → 小红书笔记', () => ai('xhs'))}
                  </>
                )}
                {action('图片 OCR / 视觉分析', async () => {
                  const urls = notes.flatMap(n => n.images).slice(0, 4);
                  if (!urls.length) throw new Error('请先采集包含图片的笔记');
                  setOutput(await generate(settings, 'vision', source, urls));
                  setOpenedRecord(undefined);
                  setOutputSource(notes[0]?.sourceUrl ?? '');
                  setStatus('视觉模型已返回分析结果', 'success');
                })}
              </div>
            )}

            {section === 3 && topics.length > 0 && (
              <div className="topics">
                <p className="hint" style={{ margin: 0 }}>点选下方选题卡片后，再点击「选中主题 → 小红书笔记」：</p>
                {topics.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className="topic-card"
                    aria-pressed={selectedTopicId === t.id}
                    onClick={() => { setSelectedTopicId(t.id); setStatus(`已选中选题：${t.title}`, 'info'); }}
                  >
                    <strong>{t.title}</strong>
                    {t.summary && <small>{t.summary}</small>}
                  </button>
                ))}
              </div>
            )}

            <details className="fold">
              <summary>自定义写作要求（风格 / 篇幅 / 目标人群）</summary>
              <textarea rows={3} value={requirements} onChange={e => setRequirements(e.target.value)} />
            </details>

            <details className="fold">
              <summary>原创封面 / 配图生成（调用生图模型）</summary>
              <label style={{ marginTop: 0 }}>
                图片描述
                <textarea rows={2} value={imagePrompt} onChange={e => setImagePrompt(e.target.value)} placeholder="主体、风格、比例和封面文案" />
              </label>
              {action('生成图片', async () => {
                if (!imagePrompt.trim()) throw new Error('请填写图片描述');
                setImage(await generateImage(settings, imagePrompt));
                setStatus('图片模型已返回图片', 'success');
              }, 'secondary-btn')}
              {image && (
                <>
                  <img className="generated" src={image} alt="模型生成的原创图片" />
                  <div style={{ marginTop: 8 }}>
                    {action('保存图片记录', async () => {
                      await saveContent({ title: imagePrompt.slice(0, 60), kind: 'image', body: image, sourceUrl: '' });
                      setStatus('图片结果已保存；远程 URL 可能到期', 'success');
                    }, 'btn-sm')}
                  </div>
                </>
              )}
            </details>
          </article>

          {(output || openedRecord) && renderDraftStudio(false)}
        </>
      )}

      <p role="status" className="status">{status}</p>
    </div>
  );
}
