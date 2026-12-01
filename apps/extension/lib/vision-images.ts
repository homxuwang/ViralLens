import { appendDebugLog, sanitizeUrlForLog } from './debug-log';

export interface VisionImageEntry {
  index: number; // 1-based index matching 【图 1】 / {{IMG_1}}
  originalUrl: string;
  payloadUrl: string; // Prefer compact data:image/jpeg;base64,... so anti-hotlink CDNs (xhscdn/mmbiz) work with remote LLMs.
  inlined: boolean;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read failed')));
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

async function compressBlobForVision(blob: Blob, maxDim = 768): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    let width = 0;
    let height = 0;
    let source: CanvasImageSource | null = null;
    let cleanup: (() => void) | undefined;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      width = bitmap.width;
      height = bitmap.height;
      source = bitmap;
      cleanup = () => bitmap.close();
    } else if (typeof Image !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objUrl = URL.createObjectURL(blob);
      cleanup = () => URL.revokeObjectURL(objUrl);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode failed'));
        el.src = objUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      source = img;
    }

    try {
      if (!source || !width || !height) return null;
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const out = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
      if (out && out.size > 0) {
        return await blobToDataUrl(out);
      }
      return null;
    } finally {
      cleanup?.();
    }
  } catch {
    return null;
  }
}

export async function prepareVisionThumbnails(
  imageUrls: string[],
  maxCount = 6,
): Promise<VisionImageEntry[]> {
  const uniqueUrls = Array.from(new Set(imageUrls.map(u => u.trim()).filter(u => /^https?:\/\//i.test(u)))).slice(0, maxCount);
  if (!uniqueUrls.length) return [];

  const entries = await Promise.all(
    uniqueUrls.map(async (originalUrl, idx): Promise<VisionImageEntry> => {
      try {
        const res = await fetch(originalUrl, {
          referrerPolicy: 'no-referrer',
          credentials: 'omit',
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const compressed = await compressBlobForVision(blob, 768);
        if (compressed) {
          return { index: idx + 1, originalUrl, payloadUrl: compressed, inlined: true };
        }
        // Fallback: if blob is already a small JPEG/PNG without canvas support, inline directly.
        if (blob.size > 0 && blob.size <= 1_200_000 && /^image\/(?:jpeg|jpg|png|webp)$/i.test(blob.type)) {
          const direct = await blobToDataUrl(blob);
          return { index: idx + 1, originalUrl, payloadUrl: direct, inlined: true };
        }
      } catch (err) {
        void appendDebugLog({
          level: 'warn',
          scope: 'llm',
          summary: `识图预压缩图 ${idx + 1} 失败，改传原图地址`,
          detail: `${sanitizeUrlForLog(originalUrl)} | ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return { index: idx + 1, originalUrl, payloadUrl: originalUrl, inlined: false };
    }),
  );

  return entries;
}

export function buildVisionPlacementInstructions(imageCount: number): string {
  if (imageCount <= 0) return '';
  return [
    `【识图智能配图要求（共附带 ${imageCount} 张编号原图：图 1 ~ 图 ${imageCount}）】`,
    '1. 请先逐张看清每张图的内容（界面截图、操作步骤、数据图表、产品效果或封面图），结合图里的真实可见文字与画面写作，绝不脑补看不清的细节。',
    '2. 在文章中写到与某张图对应的步骤、功能、案例或结论时，紧跟在该段落正下方单独一行放置占位符 `{{IMG_编号}}`（例如 `{{IMG_1}}`、`{{IMG_2}}`），实现严格图文一一对应。',
    '3. 每张图最多使用 1 次；如果某张图是纯装饰、重复图或与正文无关，可以不用。',
    '4. 如果你判断某张图最适合作为公众号封面，可在全文最开头单独一行写 `{{COVER_编号}}`（如 `{{COVER_1}}`），不写则默认用图 1 作为封面。',
    '5. 严禁输出 `![...](...)` 虚构链接，也严禁输出「配图建议」「封面文案」等给作者看的内部备注；只用 `{{IMG_编号}}` 标记图片位置。',
  ].join('\n');
}

export function buildVisionRelayoutPrompt(draft: string, imageCount: number): string {
  // Strip existing image lines so the vision model can place every image cleanly in the optimal paragraph.
  const textOnlyDraft = draft.replace(/^\s*!\[[^\]]*\]\([^)\s]+\)\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return [
    '你是微信公众号图文编辑。下面是一篇已经写好的 Markdown 稿件，以及按顺序编号的原始素材图片（图 1 ~ 图 ' + imageCount + '）。',
    '你的任务是：**几乎不改动原有文字内容与事实**，根据你看懂的每张图片内容，把对应的 `{{IMG_编号}}` 占位符插到文章中最契合的段落正下方（单独占一行），并在最开头可选写一行 `{{COVER_编号}}` 指定最适合当公众号封面的图。',
    '规则：每张图最多出现 1 次；与文字无关的图可以省略；不要写任何解释、不要写「配图建议」或「封面文案」，直接输出插入占位符后的完整 Markdown 全文。',
    `当前稿件：\n${textOnlyDraft}`,
  ].join('\n\n');
}

export interface VisionPlaceholderResult {
  markdown: string;
  placedCount: number;
  coverUrl: string;
  usedIndices: number[];
}

export function applyVisionImagePlaceholders(
  markdown: string,
  imageUrls: string[],
): VisionPlaceholderResult {
  let coverUrl = '';
  let text = markdown.replace(/\r\n?/g, '\n');

  // 1. Parse optional {{COVER_k}} or {{COVER:k}} marker and remove it from visible body.
  text = text.replace(/^\s*\{\{\s*COVER[_:\s-]*(\d+)\s*\}\}\s*$/gim, (_, rawNum: string) => {
    const idx = Number(rawNum);
    if (!coverUrl && Number.isInteger(idx) && idx >= 1 && idx <= imageUrls.length) {
      coverUrl = imageUrls[idx - 1] ?? '';
    }
    return '';
  });
  text = text.replace(/\{\{\s*COVER[_:\s-]*(\d+)\s*\}\}/gi, (_, rawNum: string) => {
    const idx = Number(rawNum);
    if (!coverUrl && Number.isInteger(idx) && idx >= 1 && idx <= imageUrls.length) {
      coverUrl = imageUrls[idx - 1] ?? '';
    }
    return '';
  });

  // 2. Replace {{IMG_k}} / {{IMG:k}} / [[IMG_k]] with the original high-res Markdown image (each image at most once).
  const used = new Set<number>();
  const usedOrder: number[] = [];
  const replaceToken = (_match: string, rawNum: string) => {
    const idx = Number(rawNum);
    if (!Number.isInteger(idx) || idx < 1 || idx > imageUrls.length || used.has(idx)) {
      return '';
    }
    const url = imageUrls[idx - 1];
    if (!url) return '';
    used.add(idx);
    usedOrder.push(idx);
    return `\n\n![插图 ${idx}](${url})\n\n`;
  };

  text = text.replace(/\{\{\s*IMG[_:\s-]*(\d+)\s*\}\}/gi, replaceToken);
  text = text.replace(/\[\[\s*IMG[_:\s-]*(\d+)\s*\]\]/gi, replaceToken);
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return {
    markdown: text,
    placedCount: usedOrder.length,
    coverUrl: coverUrl || (usedOrder.length ? (imageUrls[usedOrder[0]! - 1] ?? '') : (imageUrls[0] ?? '')),
    usedIndices: usedOrder,
  };
}
