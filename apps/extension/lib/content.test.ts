// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { extractPage, parseMetric } from '../extractors';
import { mergeNotes, rankNotes } from './research';
import { toHtml } from './export';
import { withXPostSource } from './x-to-wechat';
it('解析中文计数且保留未知值', () => {
  expect(parseMetric('1.2万')).toBe(12000);
  expect(parseMetric('点赞')).toBeNull();
  expect(parseMetric('0')).toBe(0);
});
it('提取公众号正文且不采集导航', () => {
  document.body.innerHTML = '<nav>导航</nav><h1 id="activity-name">标题</h1><div id="js_content"><p>正文</p></div>';
  const result = extractPage(document, 'https://mp.weixin.qq.com/s/example');
  expect(result.notes[0]?.content).toBe('正文');
  expect(result.notes[0]?.metrics.likes).toBeNull();
});
it('增量合并保留已知指标，不跨账号比较', () => {
  const base = extractPage(document, 'https://mp.weixin.qq.com/s/example').notes[0]!;
  const notes = [{ ...base, id: 'a', author: '甲', metrics: { ...base.metrics, likes: 10 } }, { ...base, id: 'b', author: '乙', metrics: { ...base.metrics, likes: 100 } }];
  expect(mergeNotes(notes, [{ ...notes[0]!, metrics: { ...base.metrics } }])[0]?.metrics.likes).toBe(10);
  expect(rankNotes(notes).map(n => n.relativeScore)).toEqual([1, 1]);
});
it('导出 HTML 转义用户和模型返回的脚本', () => {
  const html = toHtml('# 标题\n\n<script>alert(1)</script>');
  expect(html).toContain('<h1>标题</h1>');
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
});

it('按当前 URL 匹配 X 主帖，忽略回复与嵌入引用', () => {
  document.body.innerHTML = `
    <article data-testid="tweet"><a href="/reply/status/9"><time></time></a><div data-testid="tweetText">回复</div></article>
    <article data-testid="tweet">
      <div data-testid="User-Name"><a href="/author">作者</a><a href="/author/status/42"><time datetime="2026-11-24T10:00:00Z"></time></a></div>
      <div role="link"><div data-testid="tweetText">引用内容</div></div>
      <div data-testid="tweetText">主帖正文</div>
    </article>`;
  const result = extractPage(document, 'https://x.com/author/status/42?s=20');
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]).toMatchObject({ id: 'x:42', platform: 'x', sourceUrl: 'https://x.com/author/status/42', content: '主帖正文', author: '作者' });
});

it('保留已采集的原帖链接以便署名和导出', () => {
  const url = 'https://x.com/author/status/42';
  const draft = withXPostSource('# 公众号文章', url);
  expect(draft).toContain(url);
  expect(toHtml(draft)).toContain(`href="${url}"`);
  expect(withXPostSource(draft, url)).toBe(draft);
});
it('博主卡片提取并去重，缺失互动保持未知', () => {
  document.body.innerHTML = '<div class="avatar-wrapper"><img src="https://example.com/avatar.jpg"></div><div class="user-name">作者</div><div class="user-desc">科技与效率分享</div><section class="note-item"><a href="/explore/a"><img src="https://example.com/a.png"></a><div class="title">笔记标题</div><span class="like-wrapper"><span class="count">1.2万</span></span><span class="video-icon"></span></section>';
  const result = extractPage(document, 'https://www.xiaohongshu.com/user/profile/a');
  expect(result.author).toBe('作者');
  expect(result.avatar).toBe('https://example.com/avatar.jpg');
  expect(result.bio).toBe('科技与效率分享');
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]?.noteType).toBe('video');
  expect(result.notes[0]?.metrics.likes).toBe(12000);
  expect(result.notes[0]?.metrics.collects).toBeNull();
});

it('通用网页提取正文并过滤导航与脚本，保留段落结构', () => {
  document.title = '测试博客';
  document.body.innerHTML = '<header><nav>顶部导航</nav></header><article><h1>实战复盘</h1><p>第一段事实。</p><p>第二段细节。</p><script>alert(1)</script></article><footer>页脚</footer>';
  const result = extractPage(document, 'https://blog.example.com/review');
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]?.platform).toBe('web');
  expect(result.notes[0]?.title).toBe('实战复盘');
  expect(result.notes[0]?.content).toContain('第一段事实。\n\n第二段细节。');
  expect(result.notes[0]?.content).not.toContain('顶部导航');
  expect(result.notes[0]?.content).not.toContain('alert(1)');
});

it('提取 GitHub 开源项目元数据、README 正文并过滤徽章图标', () => {
  document.body.innerHTML = `
    <div class="BorderGrid">
      <div class="BorderGrid-cell"><p class="f4 my-3">AI 社媒研究与跨平台创作插件</p></div>
      <a href="/homxuwang/ViralLens/blob/main/LICENSE">Apache-2.0 license</a>
      <a href="/homxuwang/ViralLens/search?l=typescript"><span class="color-fg-default">TypeScript</span></a>
    </div>
    <span id="repo-stars-counter-star" title="1,250">1.3k</span>
    <span id="repo-network-counter" title="86">86</span>
    <a class="topic-tag">chrome-extension</a>
    <div id="readme">
      <article class="markdown-body">
        <h1>ViralLens</h1>
        <p><img src="https://img.shields.io/badge/license-Apache2-blue.svg" /></p>
        <p>本地优先的内容创作助手。</p>
        <pre><code>pnpm install &amp;&amp; pnpm build</code></pre>
        <p><img src="https://raw.githubusercontent.com/homxuwang/ViralLens/main/demo.png" /></p>
      </article>
    </div>
  `;
  const result = extractPage(document, 'https://github.com/homxuwang/ViralLens');
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]).toMatchObject({
    id: 'github:homxuwang/ViralLens',
    platform: 'github',
    sourceUrl: 'https://github.com/homxuwang/ViralLens',
    author: 'homxuwang',
    title: 'homxuwang/ViralLens',
  });
  expect(result.notes[0]?.metrics.likes).toBe(1250);
  expect(result.notes[0]?.metrics.collects).toBe(86);
  expect(result.notes[0]?.content).toContain('AI 社媒研究与跨平台创作插件');
  expect(result.notes[0]?.content).toContain('Apache-2.0 license');
  expect(result.notes[0]?.content).toContain('TypeScript');
  expect(result.notes[0]?.content).toContain('pnpm install && pnpm build');
  expect(result.notes[0]?.images).toEqual(['https://raw.githubusercontent.com/homxuwang/ViralLens/main/demo.png']);
});

it('小红书单篇笔记提取优先保留首图并自动将明文 http:// 轮播图升级为 https://', () => {
  document.head.innerHTML = '<meta property="og:image" content="https://sns-webpic-qc.xhscdn.com/cover_1" />';
  document.body.innerHTML = `
    <div id="noteContainer">
      <div class="swiper-slide swiper-slide-duplicate"><img src="http://sns-webpic-qc.xhscdn.com/slide_last" /></div>
      <div class="swiper-slide" data-swiper-slide-index="0"><img src="http://sns-webpic-qc.xhscdn.com/cover_1" /></div>
      <div class="swiper-slide" data-swiper-slide-index="1"><img src="http://sns-webpic-qc.xhscdn.com/slide_2" /></div>
      <div id="detail-title">实测分享</div>
      <div id="detail-desc">正文内容</div>
    </div>
  `;
  const result = extractPage(document, 'https://www.xiaohongshu.com/explore/note999');
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]?.images).toEqual([
    'https://sns-webpic-qc.xhscdn.com/cover_1',
    'https://sns-webpic-qc.xhscdn.com/slide_2',
  ]);
});
