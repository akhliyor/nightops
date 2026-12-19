// Pure-TS HWPX (Hancom Office Hangul) report builder.
// Uses a real scaffold-generated header.xml / package skeleton (hwpxTemplate.ts)
// and writes Contents/section0.xml paragraphs + tables dynamically.
import { HWPX_TEMPLATE as T } from './hwpxTemplate';
import { base64ToBytes, zipStore } from './zip';

export type HwpxBlock =
  | { type: 'title'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'table'; rows: string[][] };

function xmlEsc(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LINESEG = (horz = 50000) => `<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="${horz}" flags="393216"/></hp:linesegarray>`;

function para(id: number, text: string, style: 'normal' | 'heading' = 'normal'): string {
  const paraPr = style === 'heading' ? 2 : 0;
  const charPr = style === 'heading' ? 2 : 0;
  return `<hp:p id="${id}" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${charPr}"><hp:t>${xmlEsc(text)}</hp:t></hp:run>${LINESEG(50000)}</hp:p>`;
}

function table(id: number, tableId: number, rows: string[][]): string {
  const rowCount = Math.max(1, rows.length);
  const colCount = Math.max(1, ...rows.map((r) => r.length));
  const totalWidth = 41952;
  const colWidth = Math.floor(totalWidth / colCount);
  const rowHeight = 1282;

  // table paragraph open (from template) — includes <hp:p ...><hp:run charPrIDRef="0">
  const pOpen = T.tbl_para_open.replace(/<hp:p id="\d+"/, `<hp:p id="${id}"`);

  // table open: rewrite id / rowCnt / colCnt / height
  let tOpen = T.tbl_open_template
    .replace(/<hp:tbl id="\d+"/, `<hp:tbl id="${tableId}"`)
    .replace(/rowCnt="\d+"/, `rowCnt="${rowCount}"`)
    .replace(/colCnt="\d+"/, `colCnt="${colCount}"`)
    .replace(/<hp:sz width="\d+" widthRelTo="ABSOLUTE" height="\d+"/, `<hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${rowHeight * rowCount}"`);

  let cellSeq = id * 1000 + 1;
  const trs = rows.map((row, r) => {
    const cells: string[] = [];
    for (let c = 0; c < colCount; c++) {
      const text = row[c] ?? '';
      const width = colWidth;
      let cell = T.cell_template
        .replace(/<hp:t>[^<]*<\/hp:t>/, `<hp:t>${xmlEsc(text)}</hp:t>`)
        .replace(/<hp:p id="\d+"/, `<hp:p id="${cellSeq++}"`)
        .replace(/<hp:cellAddr colAddr="\d+" rowAddr="\d+"\/>/, `<hp:cellAddr colAddr="${c}" rowAddr="${r}"/>`)
        .replace(/<hp:cellSz width="\d+" height="1282"\/>/, `<hp:cellSz width="${width}" height="${rowHeight}"/>`)
        .replace(/horzsize="\d+"/, `horzsize="${Math.max(1000, width - 1000)}"`);
      cells.push(cell);
    }
    return `<hp:tr>${cells.join('')}</hp:tr>`;
  }).join('');

  // table close template: `</hp:tr></hp:tbl></hp:run><hp:linesegarray>...</hp:linesegarray></hp:p>`
  const close = T.tbl_close_template.replace(/^<\/hp:tr>/, '');
  return `${pOpen}${tOpen}${trs}${close}`;
}

/** Build a valid .hwpx package openable in Hancom Hangul. */
export function buildHwpx(doc: { title: string; blocks: HwpxBlock[] }): Uint8Array {
  let id = 1;
  let tableId = 1;
  const body: string[] = [];
  for (const b of doc.blocks) {
    if (b.type === 'title') {
      // first paragraph with section definition + title run
      body.push(`${T.sec_open}<hp:run charPrIDRef="1"><hp:t>${xmlEsc(b.text)}</hp:t></hp:run>${T.title_close}`);
    } else if (b.type === 'heading') {
      body.push(para(id++, b.text, 'heading'));
    } else if (b.type === 'paragraph') {
      body.push(para(id++, b.text, 'normal'));
    } else if (b.type === 'table') {
      body.push(table(id++, tableId++, b.rows));
    }
  }
  if (!doc.blocks.some((b) => b.type === 'title')) {
    body.unshift(`${T.sec_open}<hp:run charPrIDRef="1"><hp:t>${xmlEsc(doc.title)}</hp:t></hp:run>${T.title_close}`);
  }
  // trailing empty paragraph (Hancom expects a final paragraph)
  body.push(`<hp:p id="${id++}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${LINESEG(0)}</hp:p>`);

  const section = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>${T.sec_open.split('<hp:p')[0]}${body.join('')}</hs:sec>`;

  // Plain-text preview (Preview/PrvText.txt)
  const previewLines: string[] = [];
  for (const b of doc.blocks) {
    if (b.type === 'table') for (const row of b.rows) previewLines.push(row.join('\t'));
    else previewLines.push(b.text);
  }
  const preview = previewLines.join('\r\n');

  const entries = [
    { name: 'mimetype', data: T.mimetype },
    { name: 'version.xml', data: T.files['version.xml'] },
    { name: 'META-INF/manifest.xml', data: T.files['META-INF/manifest.xml'] },
    { name: 'META-INF/container.xml', data: T.files['META-INF/container.xml'] },
    { name: 'META-INF/container.rdf', data: T.files['META-INF/container.rdf'] },
    { name: 'Contents/content.hpf', data: T.files['Contents/content.hpf'] },
    { name: 'Contents/header.xml', data: T.files['Contents/header.xml'] },
    { name: 'Contents/section0.xml', data: section },
    { name: 'settings.xml', data: T.files['settings.xml'] },
    { name: 'Preview/PrvText.txt', data: preview },
    { name: 'Preview/PrvImage.png', data: base64ToBytes(T.prv_image_b64) },
  ];
  return zipStore(entries);
}
