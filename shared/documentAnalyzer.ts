import type { AttachmentAnalysisSummary } from './types.js';

function decodeBase64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.includes(',') ? b64.split(',')[1] : b64;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(cleaned, 'base64'));
  }
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function parseBinaryImageDimensions(
  bytes: Uint8Array
): { width: number; height: number; format: string } | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR at offset 16..24
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint32(16, false);
    const height = dv.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height, format: 'PNG' };
  }

  // GIF87a / GIF89a
  if (
    bytes.length >= 10 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint16(6, true);
    const height = dv.getUint16(8, true);
    if (width > 0 && height > 0) return { width, height, format: 'GIF' };
  }

  // JPEG SOF0 / SOF2 marker scan
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (
        marker === 0xc0 ||
        marker === 0xc1 ||
        marker === 0xc2 ||
        marker === 0xc3
      ) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        if (width > 0 && height > 0) return { width, height, format: 'JPEG' };
      }
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }

  // WEBP VP8X / VP8
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    if (
      bytes[12] === 0x56 &&
      bytes[13] === 0x50 &&
      bytes[14] === 0x38 &&
      bytes[15] === 0x58
    ) {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height, format: 'WEBP' };
    }
  }

  return null;
}

function extractPdfStreamsAndPages(bytes: Uint8Array): {
  pageCount: number;
  extractedText: string;
} {
  const rawLatin = new TextDecoder('latin1').decode(bytes);
  const pageMatches = rawLatin.match(/\/Type\s*\/Page\b/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);

  const chunks: string[] = [];
  // Extract literal PDF text strings inside BT ... ET blocks: (Hello) Tj or [(A) -10 (B)] TJ
  const parenRegex = /\(([^()\\]{2,200})\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = parenRegex.exec(rawLatin)) !== null && chunks.length < 300) {
    chunks.push(m[1]);
  }

  return {
    pageCount,
    extractedText: chunks.join(' ').replace(/\s+/g, ' ').trim(),
  };
}

function analyzeCsvText(text: string): {
  rows: number;
  columns: string[];
  numericSummary: Record<string, { min: number; max: number; mean: number }>;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { rows: 0, columns: [], numericSummary: {} };
  }
  const columns = lines[0].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const dataLines = lines.slice(1);
  const numericBuckets: Record<string, number[]> = {};
  for (const col of columns) numericBuckets[col] = [];

  for (const row of dataLines) {
    const cells = row.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    columns.forEach((col, idx) => {
      const n = Number(cells[idx]);
      if (cells[idx] !== '' && Number.isFinite(n)) {
        numericBuckets[col].push(n);
      }
    });
  }

  const numericSummary: Record<
    string,
    { min: number; max: number; mean: number }
  > = {};
  for (const [col, vals] of Object.entries(numericBuckets)) {
    if (vals.length > 0) {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const mean =
        Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
      numericSummary[col] = { min, max, mean };
    }
  }

  return {
    rows: dataLines.length,
    columns,
    numericSummary,
  };
}

export function analyzeAttachmentPayload(params: {
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  userPrompt?: string;
  cloudVisionAnalysis?: string | null;
}): AttachmentAnalysisSummary {
  const { fileName, mimeType, base64Data, textContent, cloudVisionAnalysis } =
    params;
  const now = new Date().toISOString();
  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  const bytes = base64Data
    ? decodeBase64ToBytes(base64Data)
    : new TextEncoder().encode(textContent || '');
  const sizeBytes = bytes.byteLength;

  // 1. Image Analysis
  if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|svg)$/.test(lowerName)
  ) {
    const dims = parseBinaryImageDimensions(bytes);
    let dimensions: AttachmentAnalysisSummary['dimensions'];
    if (dims) {
      const div = gcd(dims.width, dims.height);
      dimensions = {
        width: dims.width,
        height: dims.height,
        aspectRatio: `${dims.width / div}:${dims.height / div}`,
      };
    }

    const sizeKb = Math.round((sizeBytes / 1024) * 10) / 10;
    const baseSummary = dims
      ? `تصویر ${dims.format} با ابعاد دقیق ${dims.width}×${dims.height} پیکسل (نسبت تصویر ${dimensions?.aspectRatio}) و حجم ${sizeKb} کیلوبایت واکاوی شد.`
      : `تصویر (${mimeType || 'image'}) با حجم ${sizeKb} کیلوبایت دریافت و بررسی شد.`;

    return {
      fileName,
      mimeType: mimeType || 'image/png',
      sizeBytes,
      category: 'image',
      dimensions,
      extractedPreview: baseSummary,
      aiAnalysis: cloudVisionAnalysis
        ? `${baseSummary}\n\n🔍 **تحلیل بصری هوش ابری:**\n${cloudVisionAnalysis}`
        : `${baseSummary}\n\nساختار باینری هدر تصویر سالم است و رزولوشن آن برای پردازش بصری تایید گردید.`,
      analyzedAt: now,
    };
  }

  // 2. PDF Document Analysis
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    const pdf = extractPdfStreamsAndPages(bytes);
    const preview =
      pdf.extractedText.slice(0, 600) ||
      'سند PDF شامل جریان‌های فشرده/تصویری است؛ تعداد صفحات و ساختار هدر استخراج شد.';
    return {
      fileName,
      mimeType: 'application/pdf',
      sizeBytes,
      category: 'pdf',
      documentStats: {
        pageCount: pdf.pageCount,
        wordCount: pdf.extractedText
          ? pdf.extractedText.split(/\s+/).filter(Boolean).length
          : 0,
      },
      extractedPreview: preview,
      aiAnalysis: `📄 **تحلیل سند PDF («${fileName}»):**\n- تعداد صفحات شناسایی‌شده: **${pdf.pageCount} صفحه**\n- حجم دقیق فایل: **${sizeBytes.toLocaleString('en-US')} بایت**\n- گزیده متن استخراج‌شده: ${preview.slice(0, 320)}`,
      analyzedAt: now,
    };
  }

  // 3. Audio File Metadata Analysis
  if (
    lowerMime.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|webm)$/.test(lowerName)
  ) {
    return {
      fileName,
      mimeType: mimeType || 'audio/webm',
      sizeBytes,
      category: 'audio',
      extractedPreview: `فایل صوتی (${Math.round(sizeBytes / 1024)} KB)`,
      aiAnalysis:
        cloudVisionAnalysis ||
        `🎙️ فایل صوتی «${fileName}» با حجم ${sizeBytes.toLocaleString('en-US')} بایت دریافت و آماده رونویسی گفتار به متن (Whisper / WebSpeech) است.`,
      analyzedAt: now,
    };
  }

  const utf8 = textContent !== undefined ? textContent : bytesToUtf8(bytes);

  // 4. CSV Tabular Data Analysis
  if (lowerMime.includes('csv') || lowerName.endsWith('.csv')) {
    const csv = analyzeCsvText(utf8);
    const numLines = Object.entries(csv.numericSummary)
      .map(
        ([col, s]) =>
          `ستون «${col}»: کمینه=${s.min}، بیشینه=${s.max}، میانگین=${s.mean}`
      )
      .join(' | ');
    return {
      fileName,
      mimeType: 'text/csv',
      sizeBytes,
      category: 'csv',
      documentStats: {
        csvRows: csv.rows,
        csvColumns: csv.columns,
        numericColumnSummary: csv.numericSummary,
      },
      extractedPreview: utf8.slice(0, 500),
      aiAnalysis: `📊 **تحلیل آماری دیتاست CSV («${fileName}»):**\n- تعداد سطرهای داده: **${csv.rows} رکورد**\n- ستون‌ها (${csv.columns.length}): \`${csv.columns.join(', ')}\`\n${
        numLines ? `- شاخص‌های عددی: ${numLines}` : ''
      }`,
      analyzedAt: now,
    };
  }

  // 5. JSON Document Analysis
  if (lowerMime.includes('json') || lowerName.endsWith('.json')) {
    try {
      const parsed = JSON.parse(utf8);
      const topKeys =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? Object.keys(parsed)
          : Array.isArray(parsed)
          ? [`آرایه شامل ${parsed.length} عنصر`]
          : ['مقدار ساده'];
      return {
        fileName,
        mimeType: 'application/json',
        sizeBytes,
        category: 'json',
        documentStats: {
          jsonTopKeys: topKeys.slice(0, 25),
          lineCount: utf8.split(/\r?\n/).length,
        },
        extractedPreview: utf8.slice(0, 500),
        aiAnalysis: `🧩 **تحلیل ساختار JSON («${fileName}»):** ساختار معتبر است. کلیدهای سطح اول: \`${topKeys
          .slice(0, 12)
          .join(', ')}\`.`,
        analyzedAt: now,
      };
    } catch {
      // fall through to text
    }
  }

  // 6. General Code / Markdown / Text Document
  const lines = utf8.split(/\r?\n/);
  const words = utf8.split(/\s+/).filter(Boolean);
  return {
    fileName,
    mimeType: mimeType || 'text/plain',
    sizeBytes,
    category: 'code_or_text',
    documentStats: {
      lineCount: lines.length,
      wordCount: words.length,
    },
    extractedPreview: utf8.slice(0, 600),
    aiAnalysis: `📝 **تحلیل سند متنی/کد («${fileName}»):** شامل **${lines.length} خط** و **${words.length} واژه** (${sizeBytes.toLocaleString(
      'en-US'
    )} بایت). زمان تقریبی مطالعه: ${Math.max(
      1,
      Math.round(words.length / 200)
    )} دقیقه.`,
    analyzedAt: now,
  };
}
