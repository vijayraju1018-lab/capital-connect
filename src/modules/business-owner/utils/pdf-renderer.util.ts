export interface PdfKeyValueItem {
  label: string;
  value: string;
}

export interface PdfTableBlock {
  headers: string[];
  rows: string[][];
}

export interface PdfSection {
  heading: string;
  keyValues?: PdfKeyValueItem[];
  table?: PdfTableBlock;
  paragraphs?: string[];
}

export interface StructuredPdfDocument {
  title: string;
  subtitle?: string;
  businessName: string;
  generatedAt: string;
  reportingPeriodLabel: string;
  currency?: string;
  units?: string;
  sections: PdfSection[];
  notesAndDisclaimers: string[];
}

interface DrawLineOp {
  text: string;
  font: 'F1' | 'F2'; // F1 = Helvetica, F2 = Helvetica-Bold
  size: number;
  x: number;
  y: number;
  isRule?: boolean;
}

const PAGE_WIDTH = 595; // A4 width in pt
const PAGE_HEIGHT = 842; // A4 height in pt
const MARGIN_LEFT = 45;
const MARGIN_RIGHT = 45;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
const TOP_Y = 790;
const BOTTOM_LIMIT_Y = 65;

/**
 * Normalizes text to safe ASCII/WinAnsi and escapes PDF literal string characters.
 */
function sanitizePdfText(raw: string): string {
  const normalized = raw
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, '*')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, ' ');

  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(raw: string, maxChars: number): string[] {
  const clean = raw
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length === 0) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatTableRow(cells: string[], colWidths: number[]): string {
  return cells
    .map((cell, idx) => {
      const w = colWidths[idx] ?? 14;
      const clean = (cell ?? '')
        .replace(/₹/g, 'INR ')
        .replace(/[—–]/g, '-')
        // eslint-disable-next-line no-control-regex
        .replace(/[^\x20-\x7E]/g, ' ')
        .trim();
      if (clean.length > w) {
        return w > 3 ? `${clean.slice(0, w - 2)}..` : clean.slice(0, w);
      }
      return clean.padEnd(w, ' ');
    })
    .join(' | ');
}

/**
 * Renders a StructuredPdfDocument into a multi-page valid PDF 1.4 Buffer with page numbers,
 * section headings, tabular metrics, and disclaimers. Zero external runtime dependencies.
 */
export function renderStructuredReportPdf(doc: StructuredPdfDocument): {
  buffer: Buffer;
  pageCount: number;
} {
  const pages: DrawLineOp[][] = [[]];
  let pageIndex = 0;
  let cursorY = TOP_Y;

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < BOTTOM_LIMIT_Y) {
      pages.push([]);
      pageIndex += 1;
      cursorY = TOP_Y;
    }
  };

  const pushText = (
    text: string,
    opts: { font?: 'F1' | 'F2'; size?: number; x?: number; lineStep?: number } = {}
  ) => {
    const size = opts.size ?? 10;
    const lineStep = opts.lineStep ?? size + 4;
    ensureSpace(lineStep);
    pages[pageIndex].push({
      text,
      font: opts.font ?? 'F1',
      size,
      x: opts.x ?? MARGIN_LEFT,
      y: cursorY,
    });
    cursorY -= lineStep;
  };

  const pushRule = (gapAfter = 10) => {
    ensureSpace(gapAfter + 4);
    pages[pageIndex].push({
      text: '',
      font: 'F1',
      size: 1,
      x: MARGIN_LEFT,
      y: cursorY + 4,
      isRule: true,
    });
    cursorY -= gapAfter;
  };

  // Document Header Block
  pushText('LBI - LOCAL BUSINESS INVESTOR REPORT', { font: 'F2', size: 9, lineStep: 13 });
  for (const titleLine of wrapText(doc.title, 62)) {
    pushText(titleLine, { font: 'F2', size: 15, lineStep: 20 });
  }
  if (doc.subtitle) {
    for (const subLine of wrapText(doc.subtitle, 85)) {
      pushText(subLine, { font: 'F1', size: 10, lineStep: 14 });
    }
  }
  pushText(`Business Name: ${doc.businessName}`, { font: 'F2', size: 10, lineStep: 14 });
  pushText(`Reporting Period: ${doc.reportingPeriodLabel}`, { font: 'F1', size: 9, lineStep: 13 });
  const metaParts = [`Generated At (UTC): ${doc.generatedAt}`];
  if (doc.currency) metaParts.push(`Currency: ${doc.currency}`);
  if (doc.units) metaParts.push(`Units: ${doc.units}`);
  pushText(metaParts.join('   |   '), { font: 'F1', size: 9, lineStep: 13 });
  pushRule(12);

  // Sections
  for (const section of doc.sections) {
    ensureSpace(32);
    pushText(section.heading.toUpperCase(), { font: 'F2', size: 11, lineStep: 16 });

    if (section.keyValues && section.keyValues.length > 0) {
      for (const kv of section.keyValues) {
        const line = `${kv.label}: ${kv.value}`;
        for (const wrapped of wrapText(line, 88)) {
          pushText(wrapped, { font: 'F1', size: 9.5, x: MARGIN_LEFT + 6, lineStep: 13 });
        }
      }
      cursorY -= 4;
    }

    if (section.paragraphs && section.paragraphs.length > 0) {
      for (const para of section.paragraphs) {
        for (const wrapped of wrapText(para, 90)) {
          pushText(wrapped, { font: 'F1', size: 9.5, x: MARGIN_LEFT + 6, lineStep: 13 });
        }
        cursorY -= 3;
      }
    }

    if (section.table && section.table.headers.length > 0) {
      const colCount = section.table.headers.length;
      const totalCharsBudget = Math.max(40, 88 - (colCount - 1) * 3);
      const baseWidth = Math.max(8, Math.floor(totalCharsBudget / colCount));
      const colWidths = section.table.headers.map((h, i) =>
        i === 0 ? Math.min(26, Math.max(baseWidth, h.length + 2)) : baseWidth
      );

      const headerLine = formatTableRow(section.table.headers, colWidths);
      pushText(headerLine, { font: 'F2', size: 8.5, x: MARGIN_LEFT + 4, lineStep: 12 });

      if (section.table.rows.length === 0) {
        pushText('No records available in this reporting period.', {
          font: 'F1',
          size: 8.5,
          x: MARGIN_LEFT + 4,
          lineStep: 12,
        });
      } else {
        for (const row of section.table.rows) {
          pushText(formatTableRow(row, colWidths), {
            font: 'F1',
            size: 8.5,
            x: MARGIN_LEFT + 4,
            lineStep: 12,
          });
        }
      }
      cursorY -= 6;
    }

    pushRule(10);
  }

  // Notes & Disclaimers
  if (doc.notesAndDisclaimers.length > 0) {
    ensureSpace(28);
    pushText('NOTES, CALCULATION METHODOLOGY & DISCLAIMERS', {
      font: 'F2',
      size: 10,
      lineStep: 14,
    });
    for (const note of doc.notesAndDisclaimers) {
      for (const wrapped of wrapText(`* ${note}`, 90)) {
        pushText(wrapped, { font: 'F1', size: 8.5, x: MARGIN_LEFT + 6, lineStep: 12 });
      }
    }
  }

  // Build PDF Objects cleanly
  // Obj 1: Catalog, Obj 2: Pages, Obj 3: Helvetica (F1), Obj 4: Helvetica-Bold (F2)
  // Per page p (0..N-1): Page obj = 5 + 2*p, Contents obj = 6 + 2*p
  const pageCount = pages.length;
  const pageObjNums = pages.map((_, idx) => 5 + idx * 2);

  const objects: Array<{ num: number; body: string }> = [
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    {
      num: 2,
      body: `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>`,
    },
    { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    { num: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' },
  ];

  for (let p = 0; p < pageCount; p += 1) {
    const pageObjNum = 5 + p * 2;
    const contentObjNum = 6 + p * 2;
    const ops: string[] = [];

    for (const op of pages[p]) {
      if (op.isRule) {
        ops.push(
          `0.5 w ${MARGIN_LEFT} ${op.y} m ${MARGIN_LEFT + CONTENT_WIDTH} ${op.y} l S`
        );
      } else {
        ops.push(
          `BT /${op.font} ${op.size} Tf ${op.x} ${op.y} Td (${sanitizePdfText(op.text)}) Tj ET`
        );
      }
    }

    // Standard Footer with Page Numbers & Generation Info on every page
    const footerRuleY = 46;
    ops.push(`0.4 w ${MARGIN_LEFT} ${footerRuleY} m ${MARGIN_LEFT + CONTENT_WIDTH} ${footerRuleY} l S`);
    const footerLeftRaw = `${doc.businessName} | ${doc.title}`;
    const footerLeft = sanitizePdfText(
      footerLeftRaw.length > 48 ? `${footerLeftRaw.slice(0, 45)}...` : footerLeftRaw
    );
    const footerRight = sanitizePdfText(`Page ${p + 1} of ${pageCount} | Generated: ${doc.generatedAt}`);
    ops.push(`BT /F1 8 Tf ${MARGIN_LEFT} 32 Td (${footerLeft}) Tj ET`);
    ops.push(`BT /F1 8 Tf 315 32 Td (${footerRight}) Tj ET`);

    const streamContent = ops.join('\n');
    const streamByteLen = Buffer.byteLength(streamContent, 'latin1');

    objects.push({
      num: pageObjNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    });
    objects.push({
      num: contentObjNum,
      body: `<< /Length ${streamByteLen} >>\nstream\n${streamContent}\nendstream`,
    });
  }

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets[obj.num] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  const totalObjects = objects.length + 1;
  pdf += `xref\n0 ${totalObjects}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < totalObjects; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return {
    buffer: Buffer.from(pdf, 'latin1'),
    pageCount,
  };
}
