// Minimal pure-TS PDF writer for NightOps HQ reports.
// A4 pages, embedded TrueType subset (CIDFontType2 / Identity-H) so Korean renders on iOS/Android/desktop,
// simple block layout + tables with word wrapping, page breaks and repeating table headers, Flate-compressed streams.
import { REPORT_FONT_B64, REPORT_FONT_NAME } from './reportFont';

export type PdfColor = [number, number, number];

export interface PdfTextStyle { size?: number; color?: PdfColor; bold?: boolean }
export interface PdfCell {
  text: string;
  align?: 'left' | 'right' | 'center';
  bold?: boolean;
  color?: PdfColor;
  bg?: PdfColor;
}
export interface PdfTableSpec {
  /** relative column width weights (sum normalised to content width) */
  widths: number[];
  header?: string[];
  rows: PdfCell[][];
  fontSize?: number;
  zebra?: boolean;
  /** right-align all numeric-looking columns by default for these indices */
  rightCols?: number[];
  boldRows?: number[];
}
export interface PdfCard { label: string; value: string }
export interface PdfDocHeader {
  title: string;
  meta: string;
  badge: string;
  generated: string;
  note?: string | null;
}

const pageW = 595.28;
const pageH = 841.89;
const marginX = 36;
const marginTop = 34;
const marginBottom = 34;
const contentW = pageW - marginX * 2;

const INK: PdfColor = [0.059, 0.09, 0.165];
const MUTED: PdfColor = [0.357, 0.404, 0.475];
const LINE: PdfColor = [0.839, 0.871, 0.91];
const MINT: PdfColor = [0.039, 0.561, 0.4];
const HEADER_BG: PdfColor = [0.933, 0.965, 0.953];
const ZEBRA_BG: PdfColor = [0.973, 0.98, 0.988];
const TOTAL_BG: PdfColor = [0.912, 0.98, 0.953];
const NOTE_BG: PdfColor = [1, 0.969, 0.902];
const NOTE_BORDER: PdfColor = [0.949, 0.835, 0.608];
const WHITE: PdfColor = [1, 1, 1];

/* ── TrueType parsing (just the tables the PDF writer needs) ─────────────── */
interface ParsedFont {
  bytes: Uint8Array;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  cmap: Map<number, number>;
  advances: Uint16Array;
  questionGid: number;
  gidToCp: Map<number, number>;
}

let cachedFont: ParsedFont | null = null;

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function parseFont(base64: string): ParsedFont {
  const bytes = b64ToBytes(base64);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = dv.getUint16(4);
  const tables: Record<string, { off: number; len: number }> = {};
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    tables[tag] = { off: dv.getUint32(p + 8), len: dv.getUint32(p + 12) };
  }
  const head = tables['head'].off;
  const unitsPerEm = dv.getUint16(head + 18);
  const bbox: [number, number, number, number] = [dv.getInt16(head + 36), dv.getInt16(head + 38), dv.getInt16(head + 40), dv.getInt16(head + 42)];
  const hhea = tables['hhea'].off;
  const ascent = dv.getInt16(hhea + 4);
  const descent = dv.getInt16(hhea + 6);
  const numHMetrics = dv.getUint16(hhea + 34);
  const maxp = tables['maxp'].off;
  const numGlyphs = dv.getUint16(maxp + 4);
  const hmtx = tables['hmtx'].off;
  const advances = new Uint16Array(numGlyphs);
  let lastAdv = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < numHMetrics) lastAdv = dv.getUint16(hmtx + g * 4);
    advances[g] = lastAdv;
  }
  // cmap — pick a Unicode subtable (format 12 preferred, else format 4)
  const cmapOff = tables['cmap'].off;
  const nSub = dv.getUint16(cmapOff + 2);
  const subs: Array<{ off: number; fmt: number; score: number }> = [];
  for (let i = 0; i < nSub; i++) {
    const rec = cmapOff + 4 + i * 8;
    const plat = dv.getUint16(rec);
    const enc = dv.getUint16(rec + 2);
    const off = cmapOff + dv.getUint32(rec + 4);
    const fmt = dv.getUint16(off);
    let score = 0;
    if (plat === 3 && enc === 10 && fmt === 12) score = 5;
    else if (plat === 0 && fmt === 12) score = 4;
    else if (plat === 3 && enc === 1 && fmt === 4) score = 3;
    else if (plat === 0 && fmt === 4) score = 2;
    if (score) subs.push({ off, fmt, score });
  }
  subs.sort((a, b) => b.score - a.score);
  const cmap = new Map<number, number>();
  if (subs.length) {
    const { off, fmt } = subs[0];
    if (fmt === 12) {
      const nGroups = dv.getUint32(off + 12);
      for (let g = 0; g < nGroups; g++) {
        const p = off + 16 + g * 12;
        const start = dv.getUint32(p);
        const end = dv.getUint32(p + 4);
        const startGid = dv.getUint32(p + 8);
        for (let c = start; c <= end; c++) cmap.set(c, startGid + (c - start));
      }
    } else if (fmt === 4) {
      const segCountX2 = dv.getUint16(off + 6);
      const segCount = segCountX2 / 2;
      const endP = off + 14;
      const startP = endP + segCountX2 + 2;
      const deltaP = startP + segCountX2;
      const rangeP = deltaP + segCountX2;
      for (let s = 0; s < segCount; s++) {
        const endCode = dv.getUint16(endP + s * 2);
        const startCode = dv.getUint16(startP + s * 2);
        const idDelta = dv.getInt16(deltaP + s * 2);
        const idRangeOffset = dv.getUint16(rangeP + s * 2);
        if (startCode === 0xffff) continue;
        for (let c = startCode; c <= endCode; c++) {
          let gid: number;
          if (idRangeOffset === 0) gid = (c + idDelta) & 0xffff;
          else {
            const ro = rangeP + s * 2 + idRangeOffset + (c - startCode) * 2;
            gid = dv.getUint16(ro);
            if (gid !== 0) gid = (gid + idDelta) & 0xffff;
          }
          if (gid !== 0) cmap.set(c, gid);
        }
      }
    }
  }
  const questionGid = cmap.get(0x3f) ?? 0;
  return {
    bytes, unitsPerEm, ascent, descent,
    capHeight: Math.round(ascent * 0.73),
    bbox, cmap, advances, questionGid, gidToCp: new Map(),
  };
}

function getFont(): ParsedFont {
  if (!cachedFont) cachedFont = parseFont(REPORT_FONT_B64);
  return cachedFont;
}

/* ── compression ─────────────────────────────────────────────────────────── */
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const CS = (globalThis as any).CompressionStream;
  if (!CS) return data;
  try {
    const cs = new CS('deflate');
    const blob = new Blob([data as any]);
    const stream = (blob.stream() as any).pipeThrough(cs);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return data;
  }
}

/* ── text helpers ─────────────────────────────────────────────────────────── */
const CJK_RE = /[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f\u3200-\u321f\uff00-\uffef]/;
const fmtColor = (c: PdfColor) => `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)}`;
const colorKey = (c: PdfColor) => c.map((v) => v.toFixed(3)).join(',');

/* ── document writer ───────────────────────────────────────────────────────── */
export class PdfDoc {
  private font: ParsedFont;
  private pages: string[][] = [];
  private cur: string[] = [];
  private y = marginTop;
  private readonly footerText: string;
  private readonly title: string;
  private usedGids = new Map<number, number>();
  private glyphCache = new Map<number, number>();

  constructor(footerText: string, title: string) {
    this.font = getFont();
    this.footerText = footerText;
    this.title = title;
    this.pageBreak();
  }

  private pageBreak() {
    if (this.cur.length) this.pages.push(this.cur);
    this.cur = [];
    this.y = marginTop;
  }

  private ensure(h: number) {
    if (this.y + h > pageH - marginBottom - 16) this.pageBreak();
  }

  private cpToGid(cp: number): number {
    let g = this.glyphCache.get(cp);
    if (g === undefined) {
      g = this.font.cmap.get(cp) ?? this.font.questionGid;
      this.glyphCache.set(cp, g);
    }
    return g;
  }

  measure(text: string, size: number): number {
    let w = 0;
    for (const ch of text) {
      const gid = this.cpToGid(ch.codePointAt(0) ?? 0);
      w += (this.font.advances[gid] || 0) * size / this.font.unitsPerEm;
    }
    return w;
  }

  /** Wrap text into lines that fit maxW. Breaks at spaces, between CJK characters, and hard-breaks long tokens. */
  wrap(text: string, size: number, maxW: number): string[] {
    const out: string[] = [];
    for (const para of String(text ?? '').split('\n')) {
      if (!para) { out.push(''); continue; }
      const tokens = para.match(/\s+|[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f\u3200-\u321f]|[^\s\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f\u3200-\u321f]+/g) || [];
      let line = '';
      let lineW = 0;
      const pushLine = () => { out.push(line.replace(/\s+$/, '')); line = ''; lineW = 0; };
      for (const tk of tokens) {
        if (/^\s+$/.test(tk)) {
          if (line) { line += tk; lineW += this.measure(tk, size); }
          continue;
        }
        let tw = this.measure(tk, size);
        if (lineW + tw <= maxW + 0.01) { line += tk; lineW += tw; continue; }
        if (line.trim()) pushLine();
        if (tw <= maxW + 0.01) { line += tk; lineW = tw; continue; }
        // token longer than the column: hard-break by character
        for (const ch of tk) {
          const cw = this.measure(ch, size);
          if (lineW + cw > maxW && line) pushLine();
          line += ch; lineW += cw;
        }
      }
      out.push(line.replace(/\s+$/, ''));
    }
    return out.length ? out : [''];
  }

  private encodeHex(text: string, color: PdfColor): string {
    let hex = '';
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0x3f;
      const gid = this.cpToGid(cp);
      hex += gid.toString(16).toUpperCase().padStart(4, '0');
      if (!this.usedGids.has(gid)) this.usedGids.set(gid, gid === this.font.questionGid && cp !== 0x3f ? 0x3f : cp);
    }
    void color;
    return hex;
  }

  /** Draw a single line of text with its top edge at topY (top-down). Returns text width. */
  text(x: number, topY: number, text: string, style: PdfTextStyle = {}): number {
    if (!text) return 0;
    const size = style.size ?? 9;
    const color = style.color ?? INK;
    const w = this.measure(text, size);
    const baseline = pageH - (topY + size * 0.86);
    const hex = this.encodeHex(text, color);
    const ops: string[] = ['BT'];
    ops.push(`/F1 ${size.toFixed(2)} Tf`);
    ops.push(`${fmtColor(color)} rg`);
    if (style.bold) {
      ops.push(`${fmtColor(color)} RG`);
      ops.push(`${(size * 0.028).toFixed(2)} w`);
      ops.push('2 Tr');
    } else {
      ops.push('0 Tr');
    }
    ops.push(`1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm`);
    ops.push(`<${hex}> Tj`);
    ops.push('ET');
    this.cur.push(ops.join(' '));
    return w;
  }

  /** Draw wrapped text block; returns height consumed. */
  block(x: number, text: string, maxW: number, style: PdfTextStyle = {}, lineHeightFactor = 1.36): number {
    const size = style.size ?? 9;
    const lines = this.wrap(text, size, maxW);
    const lh = size * lineHeightFactor;
    for (const ln of lines) {
      this.ensure(lh);
      this.text(x, this.y + (lh - size) * 0.5, ln, style);
      this.y += lh;
    }
    return lines.length * lh;
  }

  rectFill(x: number, top: number, w: number, h: number, color: PdfColor) {
    this.cur.push(`${fmtColor(color)} rg ${x.toFixed(2)} ${(pageH - top - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  rectStroke(x: number, top: number, w: number, h: number, color: PdfColor, lw = 0.6) {
    this.cur.push(`${fmtColor(color)} RG ${lw} w ${x.toFixed(2)} ${(pageH - top - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }

  hLine(x1: number, x2: number, top: number, color: PdfColor, lw = 0.6) {
    this.cur.push(`${fmtColor(color)} RG ${lw} w ${x1.toFixed(2)} ${(pageH - top).toFixed(2)} m ${x2.toFixed(2)} ${(pageH - top).toFixed(2)} l S`);
  }

  vLine(x: number, top1: number, top2: number, color: PdfColor, lw = 0.6) {
    this.cur.push(`${fmtColor(color)} RG ${lw} w ${x.toFixed(2)} ${(pageH - top1).toFixed(2)} m ${x.toFixed(2)} ${(pageH - top2).toFixed(2)} l S`);
  }

  /* ── report blocks ──────────────────────────────────────────────────────── */
  header(h: PdfDocHeader) {
    const leftW = contentW - 150;
    // Badge pill (right)
    const badgeSize = 8;
    const bw = Math.min(150, this.measure(h.badge, badgeSize) + 14);
    const bx = pageW - marginX - bw;
    this.rectFill(bx, this.y + 2, bw, 16, HEADER_BG);
    this.text(bx + (bw - this.measure(h.badge, badgeSize)) / 2, this.y + 8, h.badge, { size: badgeSize, color: MINT, bold: true });
    // Title (wraps inside left column)
    const titleSize = 18;
    const titleLines = this.wrap(h.title, titleSize, leftW);
    for (const ln of titleLines) {
      this.text(marginX, this.y, ln, { size: titleSize, color: INK, bold: true });
      this.y += titleSize * 1.28;
    }
    this.y = Math.max(this.y, marginTop + 18);
    this.block(marginX, h.meta, leftW, { size: 8.5, color: MUTED });
    this.block(marginX, h.generated, leftW, { size: 7.5, color: MUTED });
    this.y += 4;
    this.hLine(marginX, pageW - marginX, this.y, INK, 1.4);
    this.y += 8;
    if (h.note) {
      const noteLines = this.wrap('※ ' + h.note, 8.5, contentW - 16);
      const nh = noteLines.length * 8.5 * 1.36 + 8;
      this.rectFill(marginX, this.y, contentW, nh, NOTE_BG);
      this.rectStroke(marginX, this.y, contentW, nh, NOTE_BORDER, 0.7);
      let ny = this.y + 4;
      for (const ln of noteLines) {
        this.text(marginX + 8, ny, ln, { size: 8.5, color: [0.45, 0.32, 0.05], bold: true });
        ny += 8.5 * 1.36;
      }
      this.y += nh + 8;
    }
  }

  section(title: string) {
    this.ensure(26);
    this.y += 6;
    this.rectFill(marginX, this.y + 1.5, 3, 11, MINT);
    this.text(marginX + 8, this.y, title, { size: 11.5, color: INK, bold: true });
    this.y += 19;
  }

  cards(items: PdfCard[]) {
    if (!items.length) return;
    const gap = 8;
    const cw = (contentW - gap * (items.length - 1)) / items.length;
    const ch = 50;
    this.ensure(ch + 4);
    const top = this.y;
    items.forEach((c, i) => {
      const x = marginX + i * (cw + gap);
      this.rectStroke(x, top, cw, ch, LINE, 0.7);
      this.y = top + 6;
      this.block(x + 8, c.label, cw - 16, { size: 7.2, color: MUTED });
      this.y = top + 25;
      this.block(x + 8, c.value, cw - 16, { size: 14.5, color: INK, bold: true });
    });
    this.y = top + ch + 8;
  }

  paragraph(text: string, style: PdfTextStyle = {}) {
    this.block(marginX, text, contentW, { size: 8.5, color: MUTED, ...style });
    this.y += 3;
  }

  table(spec: PdfTableSpec) {
    const fs = spec.fontSize ?? 8.3;
    const sum = spec.widths.reduce((a, b) => a + b, 0) || 1;
    const colW = spec.widths.map((w) => (w / sum) * contentW);
    const colX: number[] = [marginX];
    for (const w of colW) colX.push(colX[colX.length - 1] + w);
    const padX = 4.5;
    const padY = 3.4;
    const lh = fs * 1.34;

    const headerCells: PdfCell[] | null = spec.header
      ? spec.header.map((t, i) => ({ text: t, align: (spec.rightCols?.includes(i) ? 'right' : 'left') as PdfCell['align'] }))
      : null;

    const drawRow = (cells: PdfCell[], opts: { header?: boolean; total?: boolean; zebra?: boolean }) => {
      const wrapped = cells.map((c, i) => this.wrap(c.text ?? '', fs, Math.max(8, colW[i] - padX * 2)));
      const lines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = lines * lh + padY * 2;
      if (this.y + rowH > pageH - marginBottom - 16) {
        this.pageBreak();
        if (headerCells && !opts.header) drawRow(headerCells, { header: true });
      }
      const top = this.y;
      if (opts.header) this.rectFill(marginX, top, contentW, rowH, HEADER_BG);
      else if (opts.total) this.rectFill(marginX, top, contentW, rowH, TOTAL_BG);
      else if (opts.zebra) this.rectFill(marginX, top, contentW, rowH, ZEBRA_BG);
      cells.forEach((c, i) => {
        if (c.bg) this.rectFill(colX[i], top, colW[i], rowH, c.bg);
      });
      wrapped.forEach((ls, i) => {
        const cell = cells[i];
        const align = cell.align ?? 'left';
        ls.forEach((ln, k) => {
          const tw = this.measure(ln, fs);
          let tx = colX[i] + padX;
          if (align === 'right') tx = colX[i + 1] - padX - tw;
          else if (align === 'center') tx = colX[i] + (colW[i] - tw) / 2;
          this.text(tx, top + padY + k * lh + (lh - fs) * 0.4, ln, {
            size: fs,
            color: opts.header ? INK : (cell.color ?? INK),
            bold: opts.header || opts.total || cell.bold,
          });
        });
      });
      this.hLine(marginX, pageW - marginX, top + rowH, LINE, 0.5);
      for (let i = 1; i < colX.length - 1; i++) this.vLine(colX[i], top, top + rowH, LINE, 0.4);
      this.y = top + rowH;
    };

    if (headerCells) drawRow(headerCells, { header: true });
    spec.rows.forEach((row, ri) => {
      const cells: PdfCell[] = row.map((c, i) => ({
        ...c,
        align: c.align ?? (spec.rightCols?.includes(i) ? 'right' : 'left'),
      }));
      drawRow(cells, { total: !!spec.boldRows?.includes(ri), zebra: !!spec.zebra && ri % 2 === 1 });
    });
    this.y += 6;
  }

  /* ── finalize: footers, font objects, xref ─────────────────────────────── */
  async finish(): Promise<Uint8Array> {
    this.pageBreak();
    const totalPages = this.pages.length;
    const font = this.font;
    // Page footers
    const footerSize = 7.5;
    this.pages.forEach((ops, idx) => {
      const label = `${this.footerText} · ${idx + 1} / ${totalPages}`;
      const w = this.measure(label, footerSize);
      const yTop = pageH - marginBottom + 10;
      const baseline = pageH - yTop - 2;
      ops.push(`BT /F1 ${footerSize} Tf ${fmtColor(MUTED)} rg 0 Tr 1 0 0 1 ${(pageW - marginX - w).toFixed(2)} ${baseline.toFixed(2)} Tm <${this.encodeHex(label, MUTED)}> Tj ET`);
    });

    // Compress content streams
    const enc = new TextEncoder();
    const contentObjs: Array<{ raw: Uint8Array; packed: Uint8Array }> = [];
    for (const ops of this.pages) {
      const raw = enc.encode(ops.join('\n'));
      contentObjs.push({ raw, packed: await deflate(raw) });
    }

    // Font objects
    const fontFilePacked = await deflate(font.bytes);
    const usedG = [...this.usedGids.keys()].sort((a, b) => a - b);
    const widthsParts: string[] = [];
    for (const g of usedG) {
      const w = Math.round((font.advances[g] || 0) * 1000 / font.unitsPerEm);
      widthsParts.push(`${g} [${w}]`);
    }
    const W = `[${widthsParts.join(' ')}]`;

    // ToUnicode CMap
    const bf: string[] = [];
    for (const g of usedG) {
      const cp = this.usedGids.get(g) ?? 0x3f;
      let hex: string;
      if (cp <= 0xffff) hex = cp.toString(16).toUpperCase().padStart(4, '0');
      else {
        const v = cp - 0x10000;
        hex = (0xd800 + (v >> 10)).toString(16).toUpperCase().padStart(4, '0') + (0xdc00 + (v & 0x3ff)).toString(16).toUpperCase().padStart(4, '0');
      }
      bf.push(`<${g.toString(16).toUpperCase().padStart(4, '0')}> <${hex}>`);
    }
    const bfBlocks: string[] = [];
    for (let i = 0; i < bf.length; i += 100) {
      const chunk = bf.slice(i, i + 100);
      bfBlocks.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`);
    }
    const toUnicode = enc.encode(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${bfBlocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`);
    const toUnicodePacked = await deflate(toUnicode);

    // Object layout: 1 catalog, 2 pages, 3 type0 font, 4 cidfont, 5 descriptor, 6 fontfile, 7 tounicode, 8 info, 9.. page objs, then content streams
    const pageObjStart = 9;
    const contentObjStart = pageObjStart + totalPages;
    const objects: Array<{ id: number; bytes: Uint8Array }> = [];
    const ascii = (s: string) => enc.encode(s);

    const streamObj = (dict: string, data: Uint8Array) => {
      const head = ascii(`<< ${dict} /Length ${data.length} >>\nstream\n`);
      const tail = ascii('\nendstream');
      const out = new Uint8Array(head.length + data.length + tail.length);
      out.set(head, 0); out.set(data, head.length); out.set(tail, head.length + data.length);
      return out;
    };

    const kids = Array.from({ length: totalPages }, (_, i) => `${pageObjStart + i} 0 R`).join(' ');
    const fname = `/${REPORT_FONT_NAME}`;

    // UTF-16BE title for Info
    let titleHex = 'FEFF';
    for (const ch of this.title.slice(0, 120)) {
      const cp = ch.codePointAt(0) ?? 0x3f;
      if (cp <= 0xffff) titleHex += cp.toString(16).toUpperCase().padStart(4, '0');
      else titleHex += '003F';
    }

    objects.push({ id: 1, bytes: ascii('<< /Type /Catalog /Pages 2 0 R >>') });
    objects.push({ id: 2, bytes: ascii(`<< /Type /Pages /Kids [${kids}] /Count ${totalPages} >>`) });
    objects.push({ id: 3, bytes: ascii(`<< /Type /Font /Subtype /Type0 /BaseFont ${fname} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>`) });
    objects.push({ id: 4, bytes: ascii(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${fname} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /CIDToGIDMap /Identity /DW 1000 /W ${W} >>`) });
    objects.push({ id: 5, bytes: ascii(`<< /Type /FontDescriptor /FontName ${fname} /Flags 4 /FontBBox [${font.bbox.map((v) => Math.round(v * 1000 / font.unitsPerEm)).join(' ')}] /ItalicAngle 0 /Ascent ${Math.round(font.ascent * 1000 / font.unitsPerEm)} /Descent ${Math.round(font.descent * 1000 / font.unitsPerEm)} /CapHeight ${Math.round(font.capHeight * 1000 / font.unitsPerEm)} /StemV 80 /FontFile2 6 0 R >>`) });
    objects.push({ id: 6, bytes: streamObj('/Filter /FlateDecode /Length1 ' + font.bytes.length, fontFilePacked) });
    objects.push({ id: 7, bytes: streamObj('/Filter /FlateDecode', toUnicodePacked) });
    objects.push({ id: 8, bytes: ascii(`<< /Title <${titleHex}> /Producer (NightOps) /Creator (NightOps Reports) >>`) });

    this.pages.forEach((_, i) => {
      objects.push({ id: pageObjStart + i, bytes: ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjStart + i} 0 R >>`) });
    });
    contentObjs.forEach((c, i) => {
      objects.push({ id: contentObjStart + i, bytes: streamObj('/Filter /FlateDecode', c.packed) });
    });

    objects.sort((a, b) => a.id - b.id);
    const maxId = objects[objects.length - 1].id;
    const parts: Uint8Array[] = [];
    parts.push(enc.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
    let offset = parts[0].length;
    const offsets: number[] = new Array(maxId + 1).fill(0);
    for (const o of objects) {
      offsets[o.id] = offset;
      const head = enc.encode(`${o.id} 0 obj\n`);
      const tail = enc.encode('\nendobj\n');
      parts.push(head, o.bytes, tail);
      offset += head.length + o.bytes.length + tail.length;
    }
    const xrefStart = offset;
    const xrefLines = [`xref`, `0 ${maxId + 1}`, `0000000000 65535 f `];
    for (let i = 1; i <= maxId; i++) xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
    xrefLines.push(`trailer`, `<< /Size ${maxId + 1} /Root 1 0 R /Info 8 0 R >>`, `startxref`, `${xrefStart}`, `%%EOF`);
    parts.push(enc.encode(xrefLines.join('\n') + '\n'));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  }
}
