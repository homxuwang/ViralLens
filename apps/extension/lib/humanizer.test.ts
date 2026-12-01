// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { auditAiSmell, buildHumanizerPrompt } from './humanizer';
import { injectImagesIntoMarkdown, stripWechatEditorialNotes } from './wechat-publish';
import { XiaohongshuExtractor } from '../extractors';

describe('中文去 AI 味引擎（shuorenhua / Humanizer-zh / stop-slop-zh 集成）', () => {
  it('精准检出 AI 套话、黑话、假对比与正文夹带的配图建议，并给自然人话高分', () => {
    const aiSlop = [
      '# 你的 Gemini API 赠金额度领了吗',
      '',
      '在当今 AI 时代，值得注意的是，这不仅是一次福利，更是效率的全新范式。',
      '不是简单的赠金，而是重磅赋能开发者闭环。综上所述，让我们拭目以待。',
      '',
      '配图建议：做一张简洁封面图，主文案写“你的 Gemini API 赠金额度，领了吗？”。背景可用抽象的云端或代码界面元素；不要放未经确认的 Google 产品界面截图。',
    ].join('\n');

    const bad = auditAiSmell(aiSlop);
    expect(bad.level).toBe('heavy');
    expect(bad.score).toBeLessThan(65);
    expect(bad.hits.some(h => h.ruleId === 'editorial-meta-leak')).toBe(true);
    expect(bad.hits.some(h => h.ruleId === 'ai-throat-clearing')).toBe(true);
    expect(bad.hits.some(h => h.ruleId === 'inflated-buzzwords')).toBe(true);

    const prompt = buildHumanizerPrompt(aiSlop, 'colloquial', bad);
    expect(prompt).toContain('正文夹带「配图建议 / 封面文案」等内部备注');
    expect(prompt).toContain('公众号口语化');

    const human = '上周试了下这个新接口，注册完直接送了 300 美元试用额度，够个人开发者跑好几个月测试了。具体怎么领、哪些地区容易被拒，我按实际踩过的坑整理成下面三步。';
    const good = auditAiSmell(human);
    expect(good.level).toBe('natural');
    expect(good.score).toBeGreaterThanOrEqual(90);
    expect(good.hits).toHaveLength(0);
  });

  it('彻底剥离各种写法的配图建议、封面文案与多余分隔线，绝不放进公众号正文', () => {
    const md = [
      '# 你的 Gemini API 赠金额度领了吗',
      '',
      '第一段实在的正文内容。',
      '',
      '---',
      '',
      '配图建议：做一张简洁封面图，主文案写“你的 Gemini API 赠金额度，领了吗？”。背景可用抽象的云端或代码界面元素；不要放未经确认的 Google 产品界面截图。',
      '',
      '> 封面文案：三分钟领完额度',
      '',
      '**话题标签**：#Gemini #开发者工具',
    ].join('\n');

    const cleaned = stripWechatEditorialNotes(md);
    expect(cleaned.stripped).toBe(true);
    expect(cleaned.markdown).toContain('第一段实在的正文内容。');
    expect(cleaned.markdown).not.toContain('配图建议');
    expect(cleaned.markdown).not.toContain('封面文案');
    expect(cleaned.markdown).not.toContain('话题标签');
    expect(cleaned.markdown).not.toMatch(/---\s*$/);
  });

  it('小红书笔记优先提取 og:image 与非重复轮播首图，并跳过 .swiper-slide-duplicate 与头像', () => {
    document.head.innerHTML = '<meta property="og:image" content="https://sns-webpic-qc.xhscdn.com/cover_first_img!nd_dft_wlteh_webp_3">';
    document.body.innerHTML = `
      <div class="note-container">
        <div class="author"><img class="avatar" src="https://sns-avatar-qc.xhscdn.com/avatar/user.jpg" /></div>
        <div id="detail-title">Gemini API 额度领取教程</div>
        <div id="detail-desc">实测可用</div>
        <div class="media-container">
          <div class="swiper-slide swiper-slide-duplicate" data-swiper-slide-index="2">
            <img src="https://sns-webpic-qc.xhscdn.com/slide_last_cloned!nd_dft_wlteh_webp_3" />
          </div>
          <div class="swiper-slide" data-swiper-slide-index="0">
            <img src="https://sns-webpic-qc.xhscdn.com/cover_first_img!nd_dft_wlteh_webp_3" />
          </div>
          <div class="swiper-slide" data-swiper-slide-index="1">
            <img src="https://sns-webpic-qc.xhscdn.com/slide_second_img!nd_dft_wlteh_webp_3" />
          </div>
        </div>
      </div>
    `;
    const extractor = new XiaohongshuExtractor();
    const res = extractor.extractCurrentPage(document, 'https://www.xiaohongshu.com/explore/abc123');
    expect(res.notes).toHaveLength(1);
    expect(res.notes[0]!.images[0]).toContain('cover_first_img');
    expect(res.notes[0]!.images[1]).toContain('slide_second_img');
    expect(res.notes[0]!.images.some(u => u.includes('slide_last_cloned'))).toBe(false);
    expect(res.notes[0]!.images.some(u => u.includes('sns-avatar'))).toBe(false);

    // Lead image should be placed right after the opening paragraph.
    const injected = injectImagesIntoMarkdown('开头导语段落。\n\n## 第一步\n\n步骤说明。\n\n## 第二步\n\n收尾。', res.notes[0]!.images);
    const blocks = injected.markdown.split('\n\n');
    expect(blocks[0]).toBe('开头导语段落。');
    expect(blocks[1]).toContain('cover_first_img');
  });
});
