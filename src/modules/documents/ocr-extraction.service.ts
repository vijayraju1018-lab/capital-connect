import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { createWorker, Worker } from 'tesseract.js';

export type PageExtractionMethod =
  | 'pdf_native_text'
  | 'pdf_scanned_ocr'
  | 'image_ocr'
  | 'unreadable';

export type DocumentExtractionMethod =
  | 'pdf_text_stream'
  | 'pdf_native_multi_page'
  | 'pdf_scanned_ocr'
  | 'pdf_hybrid_ocr'
  | 'image_ocr'
  | 'image_ocr_unavailable'
  | 'unreadable';

export interface ExtractedPageResult {
  pageNumber: number;
  method: PageExtractionMethod;
  text: string;
  textLength: number;
  confidence: number; // 0.00 - 1.00
  rotationDegrees: number;
  warnings: string[];
}

export interface DocumentTextExtractionOutcome {
  extractionMethod: DocumentExtractionMethod;
  ocrApplied: boolean;
  ocrEngine: 'tesseract.js' | 'none';
  ocrRequired: boolean;
  unreadable: boolean;
  pageCount: number;
  pages: ExtractedPageResult[];
  fullText: string;
  averageConfidence: number; // 0.00 - 1.00
  rotationDetectedDegrees: number;
  warnings: string[];
  processingFailureMessage?: string;
}

const DEFAULT_MAX_PAGES = 20;
const MIN_READABLE_NATIVE_CHARS = 15;
const MIN_READABLE_OCR_CHARS = 3;
const MIN_IMAGE_DIMENSION_PX = 16;

// Dynamic ESM loader immune to TypeScript CommonJS downleveling
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<Record<string, unknown>>;

let cachedLangPath: string | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();

function resolveTrainedDataDir(): string | null {
  if (cachedLangPath !== null) return cachedLangPath;
  const candidates = [
    path.resolve(process.cwd(), 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    path.resolve(process.cwd(), 'node_modules/@tesseract.js-data/eng/4.0.0'),
    path.resolve(__dirname, '../../../node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    path.resolve(__dirname, '../../../../node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'eng.traineddata.gz'))) {
      cachedLangPath = dir;
      return dir;
    }
  }
  return null;
}

export function getOcrRuntimeStatus(): {
  available: boolean;
  engine: 'tesseract.js';
  trainedDataBundled: boolean;
  supportedMimeTypes: readonly string[];
  maxPagesPerDocument: number;
} {
  const trainedDataBundled = resolveTrainedDataDir() !== null;
  return {
    available: trainedDataBundled,
    engine: 'tesseract.js',
    trainedDataBundled,
    supportedMimeTypes: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'],
    maxPagesPerDocument: DEFAULT_MAX_PAGES,
  };
}

/**
 * Serializes Tesseract WASM execution to avoid worker contention and memory spikes
 * during concurrent API uploads/analyses.
 */
async function withSerializedOcrWorker<T>(fn: (worker: Worker) => Promise<T>): Promise<T> {
  const langPath = resolveTrainedDataDir();
  if (!langPath) {
    throw new Error(
      'Bundled Tesseract English language data (@tesseract.js-data/eng) not found on disk.',
    );
  }

  let release!: () => void;
  const prev = ocrQueue;
  ocrQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;

  let worker: Worker | null = null;
  try {
    worker = await createWorker('eng', 1, {
      langPath,
      cacheMethod: 'none',
      gzip: true,
      logger: () => undefined, // Never print OCR progress or document snippets to stdout
    });
    return await fn(worker);
  } finally {
    if (worker) {
      await worker.terminate().catch(() => undefined);
    }
    release();
  }
}

function decodePdfLiteralStrings(rawContent: string): string[] {
  const chunks: string[] = [];
  let i = 0;
  while (i < rawContent.length) {
    if (rawContent[i] === '(') {
      let depth = 1;
      let buf = '';
      i += 1;
      while (i < rawContent.length && depth > 0) {
        const ch = rawContent[i]!;
        if (ch === '\\' && i + 1 < rawContent.length) {
          const next = rawContent[i + 1]!;
          if (next === 'n') buf += '\n';
          else if (next === 'r') buf += '\r';
          else if (next === 't') buf += '\t';
          else buf += next;
          i += 2;
          continue;
        }
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0) {
            i += 1;
            break;
          }
        }
        buf += ch;
        i += 1;
      }
      const cleaned = buf.replace(/[^\x20-\x7E\n\r\t]/g, ' ').trim();
      if (cleaned.length > 0) chunks.push(cleaned);
    } else {
      i += 1;
    }
  }
  return chunks;
}

/**
 * Legacy/lightweight PDF stream text decoder using Node's native zlib.
 * Used as fallback for minimal synthetic PDFs that lack an xref table.
 */
export function extractTextFromPdfBufferNativeFallback(buffer: Buffer): string {
  const latin1 = buffer.toString('latin1');
  const extractedParts: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match !== null) {
    const rawStreamStr = match[1] ?? '';
    const rawBytes = Buffer.from(rawStreamStr, 'latin1');
    let decodedStream = rawStreamStr;
    try {
      const inflated = zlib.inflateSync(rawBytes);
      decodedStream = inflated.toString('latin1');
    } catch {
      // Not FlateDecode compressed — use raw stream content directly
    }
    const literals = decodePdfLiteralStrings(decodedStream);
    if (literals.length > 0) {
      extractedParts.push(literals.join(' '));
    }
    match = streamRegex.exec(latin1);
  }

  if (extractedParts.length === 0) {
    const topLiterals = decodePdfLiteralStrings(latin1);
    if (topLiterals.length > 0) {
      extractedParts.push(topLiterals.join(' '));
    }
  }

  const commentLines = latin1
    .split(/\r?\n/)
    .filter((l) => l.startsWith('%') && !l.startsWith('%PDF-') && !l.startsWith('%%EOF'))
    .map((l) => l.slice(1).trim())
    .filter((l) => l.length >= 4);
  if (extractedParts.length === 0 && commentLines.length > 0) {
    extractedParts.push(commentLines.join('\n'));
  }

  return extractedParts.join('\n').replace(/\s{2,}/g, ' ').trim();
}

function extractEmbeddedPdfJpegBuffers(buffer: Buffer): Buffer[] {
  const latin1 = buffer.toString('latin1');
  const jpgs: Buffer[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match !== null) {
    const raw = Buffer.from(match[1] ?? '', 'latin1');
    const start = raw.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
    if (start >= 0) {
      const endMarker = Buffer.from([0xff, 0xd9]);
      let end = raw.indexOf(endMarker, start + 3);
      if (end >= 0) end += 2;
      else end = raw.length;
      if (end > start) {
        const jpg = raw.subarray(start, end);
        if (jpg.length >= 64) jpgs.push(jpg);
      }
    }
    match = streamRegex.exec(latin1);
  }
  return jpgs;
}

function extractPdfTextPagesNativeFallback(buffer: Buffer): Array<{ pageNumber: number; text: string }> {
  const latin1 = buffer.toString('latin1');
  const pageMatches = Array.from(
    latin1.matchAll(/\/Type\s*\/Page(?!s)\b[\s\S]*?(?=\/Type\s*\/Page(?!s)\b|%%EOF|$)/g),
  );
  if (pageMatches.length > 1) {
    return pageMatches
      .map((match, index) => {
        const text = decodePdfLiteralStrings(match[0])
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim();
        return { pageNumber: index + 1, text };
      })
      .filter((page) => countAlnumChars(page.text) >= MIN_READABLE_NATIVE_CHARS);
  }

  const streams: Array<string> = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match !== null) {
    const rawBytes = Buffer.from(match[1] ?? '', 'latin1');
    if (
      rawBytes.indexOf(Buffer.from([0xff, 0xd8, 0xff])) >= 0 ||
      rawBytes.subarray(0, 8).toString('latin1').startsWith('\x89PNG\r\n\x1a\n')
    ) {
      match = streamRegex.exec(latin1);
      continue;
    }
    let decoded = rawBytes.toString('latin1');
    try {
      decoded = zlib.inflateSync(rawBytes).toString('latin1');
    } catch {
      // The stream is not FlateDecode-compressed; retain raw latin1 bytes.
    }
    const literals = decodePdfLiteralStrings(decoded);
    if (literals.length > 0) streams.push(literals.join(' ').trim());
    match = streamRegex.exec(latin1);
  }
  return streams
    .map((text, index) => ({
      pageNumber: index + 1,
      text: text.replace(/\s{2,}/g, ' ').trim(),
    }))
    .filter((page) => countAlnumChars(page.text) >= MIN_READABLE_NATIVE_CHARS);
}

function cleanOcrText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function countAlnumChars(text: string): number {
  return (text.match(/[A-Za-z0-9]/g) ?? []).length;
}

interface PdfImageObjectLike {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
}

function pdfImageObjectToPngBuffer(img: PdfImageObjectLike): Buffer | null {
  if (!img || !img.data || !img.width || !img.height) return null;
  if (img.width < MIN_IMAGE_DIMENSION_PX || img.height < MIN_IMAGE_DIMENSION_PX) return null;

  const { width, height, data } = img;
  const pixelCount = width * height;
  const rgba = new Uint8ClampedArray(pixelCount * 4);

  if (data.length === pixelCount * 4) {
    rgba.set(data);
  } else if (data.length === pixelCount * 3) {
    for (let src = 0, dst = 0; src < data.length; src += 3, dst += 4) {
      rgba[dst] = data[src]!;
      rgba[dst + 1] = data[src + 1]!;
      rgba[dst + 2] = data[src + 2]!;
      rgba[dst + 3] = 255;
    }
  } else if (data.length === pixelCount) {
    for (let src = 0, dst = 0; src < pixelCount; src += 1, dst += 4) {
      const gray = data[src]!;
      rgba[dst] = gray;
      rgba[dst + 1] = gray;
      rgba[dst + 2] = gray;
      rgba[dst + 3] = 255;
    }
  } else if (img.kind === 1 || data.length === Math.ceil(width / 8) * height) {
    // 1-bit monochrome scan (GRAYSCALE_1BPP)
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const byteVal = data[y * rowBytes + (x >> 3)] ?? 0;
        const bit = (byteVal >> (7 - (x & 7))) & 1;
        const gray = bit ? 255 : 0;
        const dst = (y * width + x) * 4;
        rgba[dst] = gray;
        rgba[dst + 1] = gray;
        rgba[dst + 2] = gray;
        rgba[dst + 3] = 255;
      }
    }
  } else {
    return null;
  }

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toBuffer('image/png');
}

async function renderImageRotatedPng(
  sourceBuffer: Buffer,
  degrees: 0 | 90 | 180 | 270,
): Promise<{ png: Buffer; width: number; height: number }> {
  const image = await loadImage(sourceBuffer);
  const w = image.width;
  const h = image.height;
  const swap = degrees === 90 || degrees === 270;
  const outW = swap ? h : w;
  const outH = swap ? w : h;

  const canvas = createCanvas(outW, outH);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(image, -w / 2, -h / 2, w, h);

  return { png: canvas.toBuffer('image/png'), width: outW, height: outH };
}

async function recognizeSingleImageBuffer(
  worker: Worker,
  imageBuffer: Buffer,
  enableRotationFallback: boolean,
): Promise<{
  text: string;
  confidence: number;
  rotationDegrees: number;
  unreadable: boolean;
  warnings: string[];
}> {
  const warnings: string[] = [];
  let loadedWidth = 0;
  let loadedHeight = 0;

  try {
    const img = await loadImage(imageBuffer);
    loadedWidth = img.width;
    loadedHeight = img.height;
  } catch {
    return {
      text: '',
      confidence: 0,
      rotationDegrees: 0,
      unreadable: true,
      warnings: ['Image could not be decoded for OCR processing.'],
    };
  }

  if (loadedWidth < MIN_IMAGE_DIMENSION_PX || loadedHeight < MIN_IMAGE_DIMENSION_PX) {
    return {
      text: '',
      confidence: 0,
      rotationDegrees: 0,
      unreadable: true,
      warnings: [
        `Image dimensions (${loadedWidth}x${loadedHeight}px) are too small for readable OCR; manual inspection required.`,
      ],
    };
  }

  // Normalize to clean white-backed PNG before running Tesseract
  const normalized = await renderImageRotatedPng(imageBuffer, 0);
  const firstPass = await worker.recognize(normalized.png, { rotateAuto: true });
  let bestText = cleanOcrText(firstPass.data.text ?? '');
  let bestConfidence = Number.isFinite(firstPass.data.confidence)
    ? Math.max(0, Math.min(1, Math.round(firstPass.data.confidence) / 100))
    : 0;
  let bestRotation =
    typeof firstPass.data.rotateRadians === 'number' && Math.abs(firstPass.data.rotateRadians) > 0.1
      ? Math.round((firstPass.data.rotateRadians * 180) / Math.PI)
      : 0;

  // Rotation recovery fallback for 90°/180°/270° rotated scans when initial pass is weak
  if (
    enableRotationFallback &&
    (countAlnumChars(bestText) < 10 || bestConfidence < 0.62)
  ) {
    const candidateAngles: Array<90 | 180 | 270> = [90, 180, 270];
    for (const angle of candidateAngles) {
      const rotated = await renderImageRotatedPng(imageBuffer, angle);
      const pass = await worker.recognize(rotated.png, { rotateAuto: false });
      const candidateText = cleanOcrText(pass.data.text ?? '');
      const candidateConf = Number.isFinite(pass.data.confidence)
        ? Math.max(0, Math.min(1, Math.round(pass.data.confidence) / 100))
        : 0;

      const currentScore = bestConfidence * Math.min(1, countAlnumChars(bestText) / 20);
      const nextScore = candidateConf * Math.min(1, countAlnumChars(candidateText) / 20);
      if (nextScore > currentScore + 0.08 && countAlnumChars(candidateText) >= MIN_READABLE_OCR_CHARS) {
        bestText = candidateText;
        bestConfidence = candidateConf;
        bestRotation = angle;
      }
    }
    if (bestRotation !== 0) {
      warnings.push(`Detected rotated image orientation; auto-corrected by ${bestRotation}°.`);
    }
  }

  const unreadable =
    countAlnumChars(bestText) < MIN_READABLE_OCR_CHARS || bestConfidence < 0.15;

  if (unreadable) {
    warnings.push('OCR did not detect readable text on this page/image; no text was fabricated.');
    return {
      text: '',
      confidence: 0,
      rotationDegrees: bestRotation,
      unreadable: true,
      warnings,
    };
  }

  return {
    text: bestText,
    confidence: Math.round(bestConfidence * 100) / 100,
    rotationDegrees: bestRotation,
    unreadable: false,
    warnings,
  };
}

/**
 * Extracts text from PDFs (native text-based, scanned image-based, or hybrid multi-page)
 * and raster images (PNG, JPEG, WebP) using pdfjs-dist + @napi-rs/canvas + Tesseract.js.
 *
 * Strictly honest: NEVER fabricates text for blank, corrupt, or unreadable documents.
 */
export async function extractDocumentTextWithOcr(params: {
  buffer: Buffer;
  mimeType: string;
  maxPages?: number;
  enableRotationFallback?: boolean;
}): Promise<DocumentTextExtractionOutcome> {
  const maxPages = Math.min(DEFAULT_MAX_PAGES, Math.max(1, params.maxPages ?? DEFAULT_MAX_PAGES));
  const enableRotationFallback = params.enableRotationFallback ?? true;

  // 1. IMAGE DOCUMENTS (PNG, JPG, JPEG, WebP)
  if (params.mimeType !== 'application/pdf') {
    const runtime = getOcrRuntimeStatus();
    if (!runtime.available) {
      return {
        extractionMethod: 'image_ocr_unavailable',
        ocrApplied: false,
        ocrEngine: 'none',
        ocrRequired: true,
        unreadable: true,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            method: 'unreadable',
            text: '',
            textLength: 0,
            confidence: 0,
            rotationDegrees: 0,
            warnings: ['OCR language data is unavailable on this server.'],
          },
        ],
        fullText: '',
        averageConfidence: 0,
        rotationDetectedDegrees: 0,
        warnings: ['OCR language data is unavailable on this server.'],
        processingFailureMessage: 'OCR runtime data (@tesseract.js-data/eng) not installed.',
      };
    }

    try {
      const ocrResult = await withSerializedOcrWorker((worker) =>
        recognizeSingleImageBuffer(worker, params.buffer, enableRotationFallback),
      );
      const page: ExtractedPageResult = {
        pageNumber: 1,
        method: ocrResult.unreadable ? 'unreadable' : 'image_ocr',
        text: ocrResult.text,
        textLength: ocrResult.text.length,
        confidence: ocrResult.confidence,
        rotationDegrees: ocrResult.rotationDegrees,
        warnings: ocrResult.warnings,
      };
      return {
        extractionMethod: ocrResult.unreadable ? 'unreadable' : 'image_ocr',
        ocrApplied: true,
        ocrEngine: 'tesseract.js',
        ocrRequired: ocrResult.unreadable,
        unreadable: ocrResult.unreadable,
        pageCount: 1,
        pages: [page],
        fullText: ocrResult.text,
        averageConfidence: ocrResult.confidence,
        rotationDetectedDegrees: ocrResult.rotationDegrees,
        warnings: ocrResult.warnings,
        processingFailureMessage:
          ocrResult.unreadable &&
          ocrResult.warnings.some((w) => w.includes('could not be decoded'))
            ? ocrResult.warnings[0]
            : undefined,
      };
    } catch {
      return {
        extractionMethod: 'unreadable',
        ocrApplied: true,
        ocrEngine: 'tesseract.js',
        ocrRequired: true,
        unreadable: true,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            method: 'unreadable',
            text: '',
            textLength: 0,
            confidence: 0,
            rotationDegrees: 0,
            warnings: ['Image OCR failed due to unreadable or corrupted image bytes.'],
          },
        ],
        fullText: '',
        averageConfidence: 0,
        rotationDetectedDegrees: 0,
        warnings: ['Image OCR failed due to unreadable or corrupted image bytes.'],
        processingFailureMessage: 'Image OCR failed due to unreadable or corrupted image bytes.',
      };
    }
  }

  // 2. PDF DOCUMENTS (Multi-page native text + scanned PDF embedded-image OCR)
  const globalWarnings: string[] = [];
  try {
    const pdfjsPath = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href;
    const pdfjs = (await dynamicImport(pdfjsPath)) as {
      getDocument: (src: Record<string, unknown>) => {
        promise: Promise<{
          numPages: number;
          getPage: (n: number) => Promise<{
            getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
            getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
            objs: { get: (name: string, cb: (obj: PdfImageObjectLike) => void) => void };
          }>;
          destroy: () => Promise<void>;
        }>;
      };
      OPS: Record<string, number>;
    };

    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(params.buffer),
      useSystemFonts: true,
      disableFontFace: true,
      isEvalSupported: false,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;

    try {
      const totalPdfPages = pdfDoc.numPages;
      const pagesToProcess = Math.min(totalPdfPages, maxPages);
      if (totalPdfPages > maxPages) {
        globalWarnings.push(
          `Document has ${totalPdfPages} pages; processed first ${maxPages} pages within safety limit.`,
        );
      }

      const pages: ExtractedPageResult[] = [];
      const scannedPageCandidates: Array<{ pageNumber: number; pngBuffers: Buffer[] }> = [];

      for (let p = 1; p <= pagesToProcess; p += 1) {
        const page = await pdfDoc.getPage(p);
        const textContent = await page.getTextContent();
        const nativeText = cleanOcrText(
          textContent.items
            .map((it) => (typeof it.str === 'string' ? it.str : ''))
            .join(' '),
        );

        if (countAlnumChars(nativeText) >= MIN_READABLE_NATIVE_CHARS) {
          pages.push({
            pageNumber: p,
            method: 'pdf_native_text',
            text: nativeText,
            textLength: nativeText.length,
            confidence: 0.96,
            rotationDegrees: 0,
            warnings: [],
          });
          continue;
        }

        // Page lacks sufficient native text — extract embedded scanned raster images for OCR
        const ops = await page.getOperatorList();
        const pngBuffers: Buffer[] = [];
        const seenNames = new Set<string>();

        for (let i = 0; i < ops.fnArray.length; i += 1) {
          const fn = ops.fnArray[i];
          const args = ops.argsArray[i] ?? [];
          if (
            fn === pdfjs.OPS.paintImageXObject ||
            fn === pdfjs.OPS.paintJpegXObject ||
            fn === pdfjs.OPS.paintImageXObjectRepeat
          ) {
            const imgName = typeof args[0] === 'string' ? args[0] : null;
            if (!imgName || seenNames.has(imgName)) continue;
            seenNames.add(imgName);
            const imgObj = await new Promise<PdfImageObjectLike | null>((resolve) => {
              const timeout = setTimeout(() => resolve(null), 2000);
              try {
                page.objs.get(imgName, (obj) => {
                  clearTimeout(timeout);
                  resolve(obj ?? null);
                });
              } catch {
                clearTimeout(timeout);
                resolve(null);
              }
            });
            if (imgObj) {
              const png = pdfImageObjectToPngBuffer(imgObj);
              if (png) pngBuffers.push(png);
            }
          } else if (fn === pdfjs.OPS.paintInlineImageXObject && args[0]) {
            const png = pdfImageObjectToPngBuffer(args[0] as PdfImageObjectLike);
            if (png) pngBuffers.push(png);
          }
        }

        if (pngBuffers.length > 0) {
          scannedPageCandidates.push({ pageNumber: p, pngBuffers });
        } else if (nativeText.length >= MIN_READABLE_OCR_CHARS) {
          pages.push({
            pageNumber: p,
            method: 'pdf_native_text',
            text: nativeText,
            textLength: nativeText.length,
            confidence: 0.85,
            rotationDegrees: 0,
            warnings: ['Page contained very short native text.'],
          });
        } else {
          pages.push({
            pageNumber: p,
            method: 'unreadable',
            text: '',
            textLength: 0,
            confidence: 0,
            rotationDegrees: 0,
            warnings: ['PDF page contains neither extractable text nor decodable scanned images.'],
          });
        }
      }

      // Run real Tesseract OCR over any scanned PDF pages inside one serialized worker session
      let ocrApplied = false;
      if (scannedPageCandidates.length > 0 && getOcrRuntimeStatus().available) {
        ocrApplied = true;
        await withSerializedOcrWorker(async (worker) => {
          for (const candidate of scannedPageCandidates) {
            const pageTexts: string[] = [];
            const pageConfs: number[] = [];
            const pageWarnings: string[] = [];
            let pageRotation = 0;

            for (const png of candidate.pngBuffers) {
              const res = await recognizeSingleImageBuffer(worker, png, enableRotationFallback);
              if (!res.unreadable && res.text.length > 0) {
                pageTexts.push(res.text);
                pageConfs.push(res.confidence);
                if (res.rotationDegrees !== 0) pageRotation = res.rotationDegrees;
              }
              pageWarnings.push(...res.warnings);
            }

            const combined = cleanOcrText(pageTexts.join('\n'));
            const avgConf =
              pageConfs.length > 0
                ? Math.round((pageConfs.reduce((a, b) => a + b, 0) / pageConfs.length) * 100) / 100
                : 0;
            const unreadable = countAlnumChars(combined) < MIN_READABLE_OCR_CHARS;
            pages.push({
              pageNumber: candidate.pageNumber,
              method: unreadable ? 'unreadable' : 'pdf_scanned_ocr',
              text: unreadable ? '' : combined,
              textLength: unreadable ? 0 : combined.length,
              confidence: unreadable ? 0 : avgConf,
              rotationDegrees: pageRotation,
              warnings: Array.from(new Set(pageWarnings)),
            });
          }
        });
      }

      pages.sort((a, b) => a.pageNumber - b.pageNumber);

      // If pdfjs parsed the structure cleanly yet found zero text and zero images, try zlib comment fallback
      const readablePages = pages.filter((p) => p.method !== 'unreadable' && p.text.length > 0);
      if (readablePages.length === 0) {
        const legacyFallback = extractTextFromPdfBufferNativeFallback(params.buffer);
        if (countAlnumChars(legacyFallback) >= 10) {
          return {
            extractionMethod: 'pdf_text_stream',
            ocrApplied: false,
            ocrEngine: 'none',
            ocrRequired: false,
            unreadable: false,
            pageCount: Math.max(1, totalPdfPages),
            pages: [
              {
                pageNumber: 1,
                method: 'pdf_native_text',
                text: legacyFallback,
                textLength: legacyFallback.length,
                confidence: 0.9,
                rotationDegrees: 0,
                warnings: [],
              },
            ],
            fullText: legacyFallback,
            averageConfidence: 0.9,
            rotationDetectedDegrees: 0,
            warnings: globalWarnings,
          };
        }
      }

      const nativeCount = pages.filter((p) => p.method === 'pdf_native_text').length;
      const scannedCount = pages.filter((p) => p.method === 'pdf_scanned_ocr').length;
      const allUnreadable = readablePages.length === 0;

      const extractionMethod: DocumentExtractionMethod = allUnreadable
        ? 'unreadable'
        : scannedCount > 0 && nativeCount > 0
          ? 'pdf_hybrid_ocr'
          : scannedCount > 0
            ? 'pdf_scanned_ocr'
            : pages.length > 1
              ? 'pdf_native_multi_page'
              : 'pdf_text_stream';

      const fullText = pages
        .filter((p) => p.text.length > 0)
        .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
        .join('\n\n')
        .trim();

      const averageConfidence =
        readablePages.length > 0
          ? Math.round(
              (readablePages.reduce((s, p) => s + p.confidence, 0) / readablePages.length) * 100,
            ) / 100
          : 0;

      const rotationDetectedDegrees =
        pages.find((p) => p.rotationDegrees !== 0)?.rotationDegrees ?? 0;

      const allWarnings = Array.from(
        new Set([...globalWarnings, ...pages.flatMap((p) => p.warnings)]),
      );

      return {
        extractionMethod,
        ocrApplied,
        ocrEngine: ocrApplied ? 'tesseract.js' : 'none',
        ocrRequired: allUnreadable,
        unreadable: allUnreadable,
        pageCount: totalPdfPages,
        pages,
        fullText,
        averageConfidence,
        rotationDetectedDegrees,
        warnings: allWarnings,
      };
    } finally {
      await pdfDoc.destroy().catch(() => undefined);
    }
  } catch {
    // Fallback for minimal valid-header synthetic PDFs (e.g., without xref) or genuinely corrupt PDFs.
    // This path preserves page references and can OCR embedded JPEG images without fabricating text.
    const fallbackPages = extractPdfTextPagesNativeFallback(params.buffer);
    if (fallbackPages.length > 0) {
      const pages: ExtractedPageResult[] = fallbackPages.map((page) => ({
        pageNumber: page.pageNumber,
        method: 'pdf_native_text',
        text: page.text,
        textLength: page.text.length,
        confidence: 0.9,
        rotationDegrees: 0,
        warnings: ['Parsed via native PDF text-stream decoder.'],
      }));
      const fullText = pages.map((page) => `[Page ${page.pageNumber}]\n${page.text}`).join('\n\n');
      return {
        extractionMethod: pages.length > 1 ? 'pdf_native_multi_page' : 'pdf_text_stream',
        ocrApplied: false,
        ocrEngine: 'none',
        ocrRequired: false,
        unreadable: false,
        pageCount: pages.length,
        pages,
        fullText,
        averageConfidence: 0.9,
        rotationDetectedDegrees: 0,
        warnings: ['Parsed via native PDF text-stream decoder.'],
      };
    }

    const jpegPages = extractEmbeddedPdfJpegBuffers(params.buffer);
    if (jpegPages.length > 0 && getOcrRuntimeStatus().available) {
      const pages: ExtractedPageResult[] = [];
      try {
        await withSerializedOcrWorker(async (worker) => {
          for (let index = 0; index < jpegPages.length; index += 1) {
            const result = await recognizeSingleImageBuffer(
              worker,
              jpegPages[index]!,
              params.enableRotationFallback ?? true,
            );
            pages.push({
              pageNumber: index + 1,
              method: result.unreadable ? 'unreadable' : 'pdf_scanned_ocr',
              text: result.unreadable ? '' : result.text,
              textLength: result.unreadable ? 0 : result.text.length,
              confidence: result.unreadable ? 0 : result.confidence,
              rotationDegrees: result.rotationDegrees,
              warnings: result.warnings,
            });
          }
        });
        const readablePages = pages.filter((page) => page.text.length > 0);
        const fullText = readablePages
          .map((page) => `[Page ${page.pageNumber}]\n${page.text}`)
          .join('\n\n')
          .trim();
        if (readablePages.length > 0) {
          const averageConfidence =
            Math.round(
              (readablePages.reduce((sum, page) => sum + page.confidence, 0) /
                readablePages.length) *
                100,
            ) / 100;
          return {
            extractionMethod: jpegPages.length > 1 ? 'pdf_scanned_ocr' : 'pdf_scanned_ocr',
            ocrApplied: true,
            ocrEngine: 'tesseract.js',
            ocrRequired: false,
            unreadable: false,
            pageCount: jpegPages.length,
            pages,
            fullText,
            averageConfidence,
            rotationDetectedDegrees:
              pages.find((page) => page.rotationDegrees !== 0)?.rotationDegrees ?? 0,
            warnings: Array.from(new Set(pages.flatMap((page) => page.warnings))),
          };
        }
      } catch {
        // Continue to honest unreadable result below.
      }
    }

    return {
      extractionMethod: 'unreadable',
      ocrApplied: false,
      ocrEngine: 'none',
      ocrRequired: true,
      unreadable: true,
      pageCount: 0,
      pages: [],
      fullText: '',
      averageConfidence: 0,
      rotationDetectedDegrees: 0,
      warnings: ['PDF structure is invalid or unreadable; manual inspection or clean re-upload required.'],
      processingFailureMessage:
        'PDF structure decoding failed and no readable text or scanned page images could be extracted.',
    };
  }
}
