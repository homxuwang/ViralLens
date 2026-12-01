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
  const [showWechatPreview, setShowWechatPreview] = useState(false);
  const [wechatPreview, setWechatPreview] = useState<{ html: string; title: string; themeLabel: string; reason: string } | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [testPrompt, setTestPrompt] = useState('你好，请用一句话确认你能正常回复');
  const [testResult, setTestResult] = useState<ConnectionTestResult>();
  const [wechatApiTest, setWechatApiTest] = useState<WechatApiTestResult>();
  const [exportIncludeSecrets, setExportIncludeSecrets] = useState(true);
  const [debugLogs, setDebugLogs] = useState<DebugLogEntry[]>([]);
  useEffect(() => { loadSettings().then(setSettings).catch(() => setRawStatus('设置读取失败')); }, []);
  useEffect(() => {
    if (section !== 5) return;
    void loadDebugLogs().then(setDebugLogs).catch(() => undefined);
  }, [section]);
  useEffect(() => {
    if (!showWechatPreview || !output.trim()) {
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
        coverUrl: image || (autoInsertImages ? availableImages[0] : ''),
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
  }, [showWechatPreview, output, wechatTheme, autoInsertImages, stripAuxNotes, footnoteLinks, macCodeBlock, image, openedRecord, notes, settings.wechatAuthor]);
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
        setRawStatus(openedNotice || '稿件已保存到本浏览器，可编辑、复制或导出。');
      }
    }).catch(() => { if (active) setRawStatus('内容库读取失败，请重试。'); });
    return () => { active = false; };
  }, [section, openedDraftId, openedNotice]);
  async function run(action: () => Promise<void>) { setBusy(true); setStatus('处理中…', 'loading'); try { await action(); } catch (e) { setStatus(e instanceof Error ? e.message : '操作失败', 'error'); } finally { setBusy(false); void loadDebugLogs().then(setDebugLogs).catch(() => undefined); } }
  async function collect() {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('没有当前网页');
    const response = await Promise.race([browser.tabs.sendMessage(tab.id, { type: 'EXTRACT_PAGE' }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('采集超时')), 10000))]).catch(() => { throw new Error('页面脚本未连接或超时，请刷新支持的网页后重试'); });
    if (!response?.ok) throw new Error(response?.error ?? '采集失败');
    const data = extractSchema.parse(response.data);
    if (!data.notes.length) throw new Error(data.warnings.join(' ') || '没有采集到内容');
    if (section === 1 && classifyPage(data.url).kind !== 'creator') throw new Error('请在小红书博主主页采集研究样本');
    if (data.notes[0]?.platform === 'x' && section !== 3) throw new Error('请在跨平台创作中采集 X 帖子');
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
    setStatus(`本次采集 ${data.notes.length} 篇，去重后合计 ${merged.length} 篇。${data.warnings.join(' ')}`);
  }
  async function ai(task: Task) {
    if (!source.trim()) throw new Error('请先采集或导入素材');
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
      setStatus(parsed.length ? `已拆解 ${parsed.length} 个选题，可点击下方选题卡片后生成小红书笔记` : '模型已返回选题，请核对事实后保存');
      return;
    }
    setStatus('模型已返回结果，请核对事实后保存');
  }
  const sampleStats = summarizeSamples(notes);
  const action = (label: string, fn: () => Promise<void>) => <button disabled={busy} onClick={() => void run(fn)}>{label}</button>;
  const field = (label: string, key: keyof Settings, secret = false) => <label>{label}<input type={secret ? 'password' : 'text'} value={String(settings[key])} onChange={e => setSettings({ ...settings, [key]: e.target.value })} /></label>;
  return <div>
    {section === 5 ? <><article>
      <h2>配置备份与恢复（重装免重填）</h2>
      <p className="muted">可一次性导出当前大模型与微信公众号全部配置为 JSON 文件；下次重新安装或升级插件时，直接导入即可秒恢复。</p>
      <label><input type="checkbox" checked={exportIncludeSecrets} onChange={e => setExportIncludeSecrets(e.target.checked)} />导出时包含密钥（API Key / 公众号 AppSecret，仅本人本地保管，切勿发给他人）</label>
      <button type="button" disabled={busy} onClick={() => {
        const json = serializeSettingsBackup(settings, exportIncludeSecrets);
        const filename = exportIncludeSecrets ? 'virallens-settings.json' : 'virallens-settings-no-secrets.json';
        download(json, filename, 'application/json');
        setStatus(
          exportIncludeSecrets
            ? `已导出完整配置文件（${filename}，含密钥，请妥善本地保管）。`
            : `已导出不含密钥的配置文件（${filename}）。`,
          'success',
        );
      }}>导出当前配置（JSON）</button>
      <label>导入配置文件（恢复模型与公众号配置）
        <input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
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
                  ? '配置文件已导入并保存（含模型与公众号密钥）！如为全新重装，请点一下「一键授权全部已配置接口」即可直接使用。'
                  : '配置文件已导入并保存（不含密钥，请补填 API Key / AppSecret 后保存授权）。',
                'success',
              );
            } finally {
              input.value = '';
            }
          });
        }} />
      </label>
      {action('一键授权全部已配置接口', async () => {
        const origins = await authorizeAllConfigured(settings);
        await storeSettings(settings);
        setStatus(`已一次性授权 ${origins.length} 个接口域名权限并保存配置，现在可直接使用了！`, 'success');
      })}
    </article>
    <article data-tour="ai-config">
      <h2>模型配置</h2><p className="muted">所有密钥仅保存在你的浏览器本地，不会上传给开发者。</p>
      <label>接入方式<select value={settings.mode} onChange={e => setSettings({ ...settings, mode: e.target.value as Settings['mode'] })}>
        <option value="byok">自填模型 Key（个人推荐 · 直连大模型）</option>
        <option value="saas">连接云端服务（团队 / 托管账号）</option>
      </select></label>
      <p className="muted">{settings.mode === 'byok'
        ? '自己填写大模型平台（如 DeepSeek、OpenAI、Gemini、Claude 等）的 API Key，插件直接连模型商，功能最全（支持文字、看图与生图）。'
        : '由团队管理员或服务方提供「云端服务地址 + 访问口令」，无需自己购买大模型 Key，按次使用（当前支持文字创作）。'}</p>
      {settings.mode === 'byok' ? <>
        <label>模型平台<select value={settings.provider} onChange={e => { const p = e.target.value as Settings['provider']; const endpoints = { openai: 'https://api.openai.com/v1', claude: 'https://api.anthropic.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', deepseek: 'https://api.deepseek.com', custom: '' }; setSettings({ ...settings, provider: p, endpoint: endpoints[p], model: '' }); }}>
          <option value="openai">OpenAI / 兼容接口</option>
          <option value="deepseek">DeepSeek</option>
          <option value="gemini">Google Gemini</option>
          <option value="claude">Anthropic Claude</option>
          <option value="custom">自定义兼容地址</option>
        </select></label>
        {field('API 地址（或自有中转地址）', 'endpoint')}{field('API Key', 'key', true)}{field('文本模型名称', 'model')}
        <label><input type="checkbox" checked={settings.vision} onChange={e => setSettings({ ...settings, vision: e.target.checked })} />当前模型支持看图（OpenAI 兼容视觉输入）</label>
        {action('保存并授权文本模型', async () => { await authorize(settings); await storeSettings(settings); setStatus('配置已保存，模型接口权限已授予'); })}
        <details>
          <summary>可选：配置图片生成模型（用于生成封面 / 配图）</summary>
          {field('图片 API 地址', 'imageEndpoint')}{field('图片 API Key', 'imageKey', true)}{field('图片模型名称', 'imageModel')}
          {action('保存并授权图片模型', async () => { await authorize(settings, true); await storeSettings(settings); setStatus('图片模型已授权并保存'); })}
        </details>
      </> : <>
        {field('云端服务地址（Worker URL）', 'workerUrl')}{field('访问口令（Token）', 'token', true)}
        {action('保存并授权云端服务', async () => { await authorize(settings); await storeSettings(settings); setStatus('云端服务配置已保存并授权'); })}
      </>}
      {action('清空全部本地密钥', async () => { const next = { ...settings, key: '', imageKey: '', token: '', wechatAppSecret: '' }; await storeSettings(next); await clearWechatTokenCache().catch(() => undefined); setSettings(next); setTestResult(undefined); setWechatApiTest(undefined); setStatus('本地密钥已清空'); })}
      <div className="publish-box">
        <span className="control-label">模型连通性与测试对话</span>
        <p className="muted">连通性测试仅发送极短探测词（限制最多 16 个输出 Token，云端服务模式消耗 0 额度）；也可发送一句短消息验证真实对话效果。</p>
        {action('测试连通性（极少 Token）', async () => {
          await authorize(settings);
          const res = await testModelConnection(settings);
          setTestResult(res);
          setStatus(`连通成功！${formatConnectionSummary(res)}`);
        })}
        <label>测试对话（限 128 输出 Token）
          <input type="text" value={testPrompt} onChange={e => setTestPrompt(e.target.value)} placeholder="输入一句简短测试消息，如：你好" />
        </label>
        {action('发送测试对话', async () => {
          if (!testPrompt.trim()) throw new Error('请输入一句简短测试消息');
          await authorize(settings);
          const res = await testModelConnection(settings, testPrompt);
          setTestResult(res);
          setStatus(`测试对话成功！${formatConnectionSummary(res)}`);
        })}
        {testResult && <div className="test-receipt">
          <small>模型：{testResult.model} · {formatConnectionSummary(testResult)}</small>
          <p><strong>模型回复：</strong>{testResult.reply}</p>
        </div>}
      </div>
    </article>
    <article>
      <h2>微信公众号开发者接口（可选 · 懒人直推草稿箱）</h2>
      <p className="muted">配置后可直接将标题、作者、摘要、带内联样式的正文、自动转存的插图与封面一键推送到微信公众号「草稿箱」（绝不自动群发）。AppSecret 仅保存在本地浏览器；未配置或个人号受限时仍可免配置使用「填充到公众号编辑页」。</p>
      {field('公众号 AppID（设置与开发 → 基本配置）', 'wechatAppId')}
      {field('公众号 AppSecret（仅存本地）', 'wechatAppSecret', true)}
      {field('默认作者名（≤ 8 字，网页填充与 API 推送共用）', 'wechatAuthor')}
      {field('默认封面永久素材 media_id（可选，留空自动用配图或生成封面卡）', 'wechatDefaultThumbMediaId')}
      {field('自有反代地址（可选，留空直连 https://api.weixin.qq.com）', 'wechatApiProxy')}
      {action('保存并授权公众号接口', async () => {
        await authorizeWechatApi(settings);
        await storeSettings(settings);
        await clearWechatTokenCache().catch(() => undefined);
        setStatus('公众号开发者配置已保存并授予域名权限');
      })}
      {action('测试公众号接口连通性', async () => {
        await authorizeWechatApi(settings);
        await storeSettings(settings);
        const res = await testWechatApiConnection(settings);
        setWechatApiTest(res);
        setStatus(`公众号草稿箱接口连通成功！耗时 ${res.latencyMs} ms · 当前草稿箱共有 ${res.draftCount} 篇草稿`);
      })}
      {wechatApiTest && <div className="test-receipt">
        <small>微信公众号接口已连通 · 耗时 {wechatApiTest.latencyMs} ms · 草稿箱现有 {wechatApiTest.draftCount} 篇</small>
      </div>}
    </article>
    <article>
      <div className="row">
        <h2>运行与排障日志（自动脱敏）</h2>
        <button type="button" disabled={busy} onClick={() => void loadDebugLogs().then(items => { setDebugLogs(items); setStatus(`已刷新日志（共 ${items.length} 条）`, 'info'); })}>刷新日志</button>
      </div>
      <p className="muted">记录最近 80 条大模型请求、公众号接口与编辑页填充详情（包含真实地址、耗时、域名授权状态与浏览器报错；所有 API Key、AppSecret 与 Token 均已自动打码脱敏，可安全复制用于排查）。</p>
      <button type="button" disabled={busy || !debugLogs.length} onClick={() => void run(async () => { await navigator.clipboard.writeText(formatDebugLogsText(debugLogs)); setStatus('已复制脱敏运行日志，可直接粘贴排查问题', 'success'); })}>一键复制脱敏日志</button>
      <button type="button" disabled={busy || !debugLogs.length} onClick={() => { download(formatDebugLogsText(debugLogs), 'virallens-debug-log.txt', 'text/plain'); setStatus('已导出脱敏日志文件', 'success'); }}>导出日志 (.txt)</button>
      <button type="button" disabled={busy || !debugLogs.length} onClick={() => void run(async () => { await clearDebugLogs(); setDebugLogs([]); setStatus('运行日志已清空', 'info'); })}>清空日志</button>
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
        <p className="muted">暂无日志。发起一次连通性测试、改写或公众号填充后会自动记录。</p>
      )}
    </article>
    <article>
      <h2>隐私授权与开源声明</h2>
      <p className="muted">当前状态：{consent?.accepted ? `已授权（版本 ${consent.version}${consent.acceptedAt ? `，时间 ${consent.acceptedAt}` : ''}）` : '未授权'}</p>
      <p className="muted">项目原作者：{PROJECT_AUTHOR} · 开源协议：{PROJECT_LICENSE}（二次开发与再分发必须保留原作者署名、LICENSE 与 NOTICE 声明）。</p>
      <p className="meta-links">
        <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">GitHub 开源仓库</a> ·{' '}
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">隐私政策</a> ·{' '}
        <a href={LICENSE_URL} target="_blank" rel="noreferrer">LICENSE</a> ·{' '}
        <a href={NOTICE_URL} target="_blank" rel="noreferrer">NOTICE 署名声明</a>
      </p>
      {onRevokeConsent && action('撤回隐私授权', async () => { await onRevokeConsent(); setStatus('已撤回隐私授权'); })}
    </article></> : section === 4 ? <article data-tour="local-library"><h2>本地内容</h2><input placeholder="搜索标题、正文或类型" value={query} onChange={e => setQuery(e.target.value)} />
      {action('加载 / 刷新内容库', async () => { setRecords(await library.records.orderBy('createdAt').reverse().toArray()); setStatus('本地记录已加载'); })}
      {action('导出全部记录', async () => { download(JSON.stringify(await library.records.toArray(), null, 2), 'virallens-backup.json', 'application/json'); setStatus('备份已导出，不包含密钥'); })}
      {records.filter(r => `${r.title} ${r.body} ${r.kind} ${formatQuickRecordLabel(r.meta)}`.toLowerCase().includes(query.toLowerCase())).map(r => <article key={r.id}><h3>{r.title}</h3><small>{r.kind === 'quick-rewrite' ? formatQuickRecordLabel(r.meta) : r.kind} · {r.createdAt}</small><button onClick={() => { setOpenedRecord(r); setOutput(r.body); setOutputSource(r.sourceUrl); setStatus('已打开记录，可编辑或导出'); }}>打开</button>{action('删除', async () => { await library.records.delete(r.id); setRecords(items => items.filter(x => x.id !== r.id)); if (openedRecord?.id === r.id) { setOpenedRecord(undefined); setOutput(''); setOutputSource(''); } setStatus('记录已删除'); })}</article>)}
      {!records.length && <p>暂无本地记录。</p>}
    </article> : <>
      <article><h2>素材来源</h2><p>只读取当前网页已加载内容。滚动网页后点击增量采集；不会自动翻页或请求隐藏接口。</p>
      {action('采集当前页 / 滚动后增量采集', collect)}<button disabled={busy} onClick={() => { setNotes([]); setCreatorPage(''); setCreatorProfile(undefined); setSource(''); setTopics([]); setSelectedTopicId(''); setStatus('采集样本已清空'); }}>清空样本</button>
      <label>粘贴有权使用的素材 / 链接 / 视频字幕<textarea rows={7} value={source} onChange={e => setSource(e.target.value)} /></label>
      <p className="muted">链接需要在浏览器中打开再采集。{section === 3 && '改写 X 热帖时，先打开帖子详情并展开全文，或直接粘贴原文。'}</p>
      <label>导入 TXT / Markdown（请确认使用权）<input type="file" accept=".txt,.md" onChange={e => { const file = e.target.files?.[0]; if (file) void run(async () => { if (file.size > 2_000_000) throw new Error('文件请小于 2 MB'); setSource(await file.text()); setStatus('文件已导入本地'); }); }} /></label>
      </article>
      {section !== 1 && notes.length > 0 && <article><h2>原始内容预览</h2>{notes.map(n => <div key={n.id}><h3>{n.title || '无标题'}</h3><small>{n.author ?? '作者未知'} · {n.noteType} · {n.publishedAt ?? '发布时间未知'}</small><p style={{ whiteSpace: 'pre-wrap' }}>{n.content || '正文未在当前页加载'}</p>{n.images.slice(0, 9).map(url => <img key={url} src={url} alt="原始素材预览" loading="lazy" style={{ width: '30%', margin: '1%' }} />)}{n.video && <video controls src={n.video} style={{ width: '100%' }} />}<p className="muted">视频分析仅依据可见文字、封面与提供字幕，未自动观看或转录视频。</p></div>)}</article>}
      {section === 1 && <article><h2>已加载样本：{sampleStats.total} 篇</h2>
      {creatorProfile && <div className="creator-card">{creatorProfile.avatar && <img className="avatar" src={creatorProfile.avatar} alt={creatorProfile.author ?? '博主头像'} />}<div><strong>{creatorProfile.author ?? '昵称未知'}</strong><p className="muted">{creatorProfile.bio ?? '简介未显示或未采集'}</p><a className="url" href={creatorProfile.url} target="_blank" rel="noreferrer">{creatorProfile.url}</a></div></div>}
      <p>图文 {sampleStats.image} · 视频 {sampleStats.video} · 未知 {sampleStats.unknown}（建议采集 20–50 篇，可继续滚动增量采集）</p>
      {sampleStats.total > 0 && <p className="muted">缺失字段统计：无点赞 {sampleStats.missingLikes} 篇 · 无收藏 {sampleStats.missingCollects} 篇 · 无评论 {sampleStats.missingComments} 篇 · 无发布时间 {sampleStats.missingPublishedAt} 篇</p>}
      <p className="muted">内部相对分：同账号同类型中位数归一化，点赞 40%、收藏 40%、评论 20%，缺失权重重新归一；中位数为零时不计算该指标。小样本结论有限，并非官方分数。</p>
      <div className="filters">
        <label>类型<select value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option><option value="image">图文</option><option value="video">视频</option></select></label>
        <label>排序<select value={sortBy} onChange={e => setSortBy(e.target.value as NoteSortKey)}><option value="relativeScore">综合相对分</option><option value="likes">点赞数</option><option value="collects">收藏数</option><option value="comments">评论数</option><option value="publishedAt">发布时间</option></select></label>
        <label>最低相对分<input type="number" min="0" step="0.5" value={minimum} onChange={e => setMinimum(Number(e.target.value))} /></label>
        <label>发布日期起<input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} /></label>
        <label>发布日期至<input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} /></label>
      </div>
      {filterAndSortNotes(rankNotes(notes), { noteType: type, minScore: minimum, sortBy, dateFrom, dateTo }).map(n => <div className="note" key={n.id}><a href={n.sourceUrl} target="_blank" rel="noreferrer">{n.title || '无标题'}</a><small>{n.noteType} · {n.publishedAt ?? '时间未知'} · 赞 {n.metrics.likes ?? '未知'} · 藏 {n.metrics.collects ?? '未知'} · 评 {n.metrics.comments ?? '未知'} · 相对分 {n.relativeScore?.toFixed(2) ?? '未知'} · 同组 {n.peerCount} 篇</small></div>)}
      {action('保存采集样本', async () => { await saveContent({ title: `${creatorProfile?.author ?? '博主'} 笔记样本 ${notes.length} 篇`, kind: 'notes', body: JSON.stringify({ creator: creatorProfile ?? null, summary: sampleStats, notes }), sourceUrl: creatorProfile?.url ?? notes[0]?.sourceUrl ?? '' }); setStatus('样本已保存'); })}</article>}
      <article><h2>分析与原创创作</h2><label>目标人群、定位、风格、篇幅、选中主题等<textarea rows={4} value={requirements} onChange={e => setRequirements(e.target.value)} /></label><p className="muted">点击下方按钮会将素材和要求发送给所配置的模型提供商。请确认你有权使用这些内容。</p>
      {section === 1 ? action('分析赛道、定位与可模仿性', () => ai('research')) : <>
      {action('单篇结构与优化分析', () => ai('analyze'))}{action('原创标题和正文', () => ai('rewrite'))}{action('视频口播与分镜', () => ai('script'))}
      {section === 3 && <>{action('GitHub 开源项目 → 公众号推荐', () => ai('githubWechat'))}{action('GitHub 开源项目 → 小红书推荐', () => ai('githubXhs'))}{action('X 热帖 → 公众号文章', () => ai('xToWechat'))}{action('小红书 → 公众号大纲', () => ai('outline'))}{action('小红书 → 公众号全文', () => ai('wechat'))}{action('公众号 → 不同角度选题', () => ai('topics'))}{action('选中主题 → 小红书笔记', () => ai('xhs'))}</>}
      {action('图片 OCR / 视觉分析', async () => { const urls = notes.flatMap(n => n.images).slice(0, 4); if (!urls.length) throw new Error('请先采集包含图片的笔记'); setOutput(await generate(settings, 'vision', source, urls)); setOpenedRecord(undefined); setOutputSource(notes[0]?.sourceUrl ?? ''); setStatus('视觉模型已返回结果'); })}</>}
      {section === 3 && topics.length > 0 && <div className="topics"><p className="muted">已拆解选题（点击选中后可直接点击「选中主题 → 小红书笔记」）：</p>
        {topics.map(t => <button key={t.id} type="button" className="topic-card" aria-pressed={selectedTopicId === t.id} onClick={() => { setSelectedTopicId(t.id); setStatus(`已选中选题：${t.title}`); }}><strong>{t.title}</strong>{t.summary && <small>{t.summary}</small>}</button>)}
      </div>}
      </article>
      <article><h2>原创封面 / 配图</h2><label>图片要求<textarea value={imagePrompt} onChange={e => setImagePrompt(e.target.value)} placeholder="主体、风格、比例和封面文案" /></label>{action('调用图片模型', async () => { if (!imagePrompt.trim()) throw new Error('请填写图片要求'); setImage(await generateImage(settings, imagePrompt)); setStatus('图片模型已返回图片'); })}
      {image && <><img className="generated" src={image} alt="模型生成的原创图片" />{action('保存图片记录', async () => { await saveContent({ title: imagePrompt.slice(0,60), kind: 'image', body: image, sourceUrl: '' }); setStatus('图片结果已保存；远程 URL 可能到期'); })}</>}</article>
    </>}
    {(output || openedRecord) && <article><h2>结果（可编辑）</h2><textarea aria-label="稿件正文" rows={18} value={output} onChange={e => setOutput(e.target.value)} />
      {openedRecord?.original && <details><summary>原帖素材</summary><a href={openedRecord.original.sourceUrl} target="_blank" rel="noreferrer">打开原帖</a><p>{openedRecord.original.title}</p><p style={{ whiteSpace: 'pre-wrap' }}>{openedRecord.original.content}</p>
        {openedRecord.original.images.map((url, index) => <p key={url}><a href={url} target="_blank" rel="noreferrer">原帖图片 {index + 1}</a></p>)}
      </details>}
      {action('保存结果', async () => {
        if (!output.trim()) throw new Error('请先填写稿件正文');
        if (openedRecord?.kind === 'quick-rewrite') {
          const title = output.split('\n').find(line => line.trim())?.replace(/^#+\s*/, '').trim() || openedRecord.title;
          const updated = { ...openedRecord, title, body: output };
          await library.records.put(updated);
          setOpenedRecord(updated);
          setRecords(items => items.map(item => item.id === updated.id ? updated : item));
        } else {
          await saveContent({ title: output.split('\n')[0]?.slice(0,80) || '创作结果', kind: section === 1 ? 'research' : 'creation', body: output, sourceUrl: outputSource });
        }
        setStatus('已保存到本地内容库');
      })}
      <button onClick={() => download(output, 'virallens.md', 'text/markdown')}>Markdown</button><button onClick={() => download(toHtml(output), 'virallens.html', 'text/html')}>HTML</button><button onClick={() => download(output, 'virallens.txt')}>TXT</button>{action('复制纯文本', async () => { await navigator.clipboard.writeText(output); setStatus('已复制纯文本'); })}
      {(() => {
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
        return <>
          {aiAudit && <div className="publish-box" style={{ background: '#fbfdfb' }}>
            <div className="row">
              <span className="control-label">AI 味体检与「说人话」精修（开源 shuorenhua / Humanizer-zh 规则）</span>
              <span className="badge" style={aiAudit.level === 'heavy' ? { background: '#fee2e2', color: '#b91c1c' } : aiAudit.level === 'mild' ? { background: '#fef3c7', color: '#b45309' } : undefined}>
                自然度 {aiAudit.score}/100 · {aiAudit.levelLabel}
              </span>
            </div>
            {aiAudit.hits.length > 0 ? (
              <ul className="consent-list" style={{ margin: '6px 0', fontSize: 12 }}>
                {aiAudit.hits.slice(0, 4).map(hit => (
                  <li key={hit.ruleId}>
                    <strong>{hit.category}</strong>：{hit.label}（{hit.count} 处，如 {hit.samples.slice(0, 2).map(s => `「${s}」`).join('、')}）
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ margin: '4px 0 8px' }}>未检出常见 AI 套话或内部配图备注，读起来比较自然。</p>
            )}
            <div className="segmented three" style={{ marginBottom: 6 }}>
              {(['colloquial', 'natural', 'plain'] as HumanizeMode[]).map(m => (
                <button key={m} type="button" disabled={busy} aria-pressed={humanizeMode === m} onClick={() => setHumanizeMode(m)}>
                  {HUMANIZE_MODE_META[m].label.split('（')[0]}
                </button>
              ))}
            </div>
            <p className="muted" style={{ margin: '0 0 6px' }}>{HUMANIZE_MODE_META[humanizeMode].hint}</p>
            {action('一键去 AI 味精修（保事实 · 删套话与配图备注）', async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              const currentAudit = auditAiSmell(output);
              const refined = await generate(settings, 'humanize', buildHumanizerPrompt(output, humanizeMode, currentAudit));
              const cleaned = stripAuxNotes ? (stripWechatEditorialNotes(refined).markdown || refined) : refined;
              const nextAudit = auditAiSmell(cleaned);
              setOutput(cleaned);
              setStatus(`已完成「${HUMANIZE_MODE_META[humanizeMode].label.split('（')[0]}」去 AI 味精修：自然度 ${currentAudit.score} → ${nextAudit.score}/100（未改动原事实）。`, 'success');
            })}
          </div>}
          <div className="publish-box">
            <div className="row">
              <span className="control-label">公众号智能排版与发布（开源「文颜」引擎）</span>
              <button type="button" onClick={() => setShowWechatPreview(v => !v)}>
                {showWechatPreview ? '收起排版预览' : '实时排版预览'}
              </button>
            </div>
            <label style={{ margin: '6px 0' }}>排版风格
              <select aria-label="公众号排版主题" value={wechatTheme} onChange={e => setWechatTheme(e.target.value as WechatTheme)}>
                {WECHAT_THEME_CATALOG.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <p className="muted" style={{ margin: '2px 0 8px' }}>
              {autoRec ? `智能匹配：${autoRec.reason}` : WECHAT_THEME_MAP[wechatTheme].tagline}
            </p>
            <label><input type="checkbox" checked={footnoteLinks} onChange={e => setFootnoteLinks(e.target.checked)} />外链自动转文末脚注（防止公众号吞掉外部链接）</label>
            <label><input type="checkbox" checked={macCodeBlock} onChange={e => setMacCodeBlock(e.target.checked)} />代码块启用 Mac 样式与语法高亮</label>
            <label><input type="checkbox" checked={useFirstImageAsCover} onChange={e => setUseFirstImageAsCover(e.target.checked)} />优先把原帖首图（如小红书首图）设为公众号封面（当前已捕获 {availableImages.length} 张原图）</label>
            <label><input type="checkbox" checked={autoInsertImages} onChange={e => setAutoInsertImages(e.target.checked)} />自动把原帖配图插进正文（首图放正文开头，共可用 {availableImages.length} 张）</label>
            <label><input type="checkbox" checked={stripAuxNotes} onChange={e => setStripAuxNotes(e.target.checked)} />自动清理「配图建议 / 封面文案 / 话题标签」等内部备注</label>
            {!coverFile && resolvedCoverUrl && (
              <div style={{ margin: '6px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src={resolvedCoverUrl} referrerPolicy="no-referrer" alt="拟用作公众号封面的原帖首图" style={{ width: 72, height: 48, objectFit: 'cover', borderRadius: 6, border: '1px solid #d5e2db', flex: 'none' }} />
                <span className="muted">当前将使用这张{image ? 'AI 生成图' : '原帖首图'}作为公众号封面（可下方上传本地图覆盖）。</span>
              </div>
            )}
            <label>自定义封面图（可选，上传本地图会优先覆盖上方默认封面）
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => setCoverFile(e.target.files?.[0] ?? null)} />
            </label>
            {coverFile && <p className="muted">已选本地封面：{coverFile.name}</p>}
            {action('AI 智能精排（自动整理小标题 / 金句 / 短段）', async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              const formatted = await generate(settings, 'wechatFormat', output);
              const cleaned = stripAuxNotes ? (stripWechatEditorialNotes(formatted).markdown || formatted) : formatted;
              setOutput(cleaned);
              setShowWechatPreview(true);
              setStatus('AI 已完成公众号结构精排（未改动原事实），可在下方预览效果并推送草稿。', 'success');
            })}
            {availableImages.length > 0 && action(`AI 识图配图排版（看懂 ${availableImages.length} 张原图并放到对应段落）`, async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              if (settings.mode !== 'byok') {
                throw new Error('识图配图排版需在「AI 设置」使用支持看图的自填模型（如 gpt-6.1-sol、GPT-4o、Gemini、Claude）。');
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
              setShowWechatPreview(true);
              setStatus(
                resolved.placedCount > 0
                  ? `已完成识图图文对应排版：已自动把 ${resolved.placedCount} 张原图精准放到对应文字下方，可在下方预览效果。`
                  : '识图完成，但模型认为现有原图与段落匹配度不高，未强行插图（可手动调整）。',
                resolved.placedCount > 0 ? 'success' : 'warning',
              );
            })}
            {availableImages.length > 0 && (
              <p className="muted" style={{ margin: '4px 0 6px' }}>
                提示：开启识图的话排版效果会更好，但是可能消耗更多额度。
              </p>
            )}
            {showWechatPreview && (
              <div className="wechat-preview-box">
                <div className="row" style={{ marginBottom: 8 }}>
                  <span className="badge">实时效果预览 · {wechatPreview?.themeLabel ?? WECHAT_THEME_MAP[wechatTheme].label}</span>
                </div>
                {wechatPreview ? (
                  <>
                    <h3 style={{ margin: '0 0 10px', fontSize: 18, lineHeight: 1.4 }}>{wechatPreview.title}</h3>
                    <div className="wechat-preview-body" dangerouslySetInnerHTML={{ __html: wechatPreview.html }} />
                  </>
                ) : (
                  <p className="muted">正在渲染公众号排版效果…</p>
                )}
              </div>
            )}
            {action('填充到公众号编辑页（免开发者配置）', async () => {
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
            })}
            {action('一键推送到公众号草稿箱（官方 API）', async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              if (!hasWechatApiConfig(settings)) {
                throw new Error('请先到顶部「AI 设置 → 微信公众号开发者接口」填写 AppID 与 AppSecret；或直接点击上方免配置的「填充到公众号编辑页」。');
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
            })}
            {action('复制公众号富文本', async () => {
              if (!output.trim()) throw new Error('请先填写稿件正文');
              const copied = await copyWechatRichText(output, wechatTheme, draftOptions);
              setStatus(`已按「${copied.resolvedThemeLabel ?? '智能排版'}」复制公众号富文本（含样式、代码高亮与插图），切到公众号编辑器正文区按 Ctrl+V 即可粘贴。`, 'success');
            })}
          </div>
        </>;
      })()}
    </article>}
    <p role="status" className="status">{status}</p>
  </div>;
}
