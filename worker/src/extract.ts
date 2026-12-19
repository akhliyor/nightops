// NightOps v3 — AI document / photo car-list extraction (XLSX, CSV, TXT, PDF text, image OCR/vision).
import { parseDispatch } from '../../src/shared/parser';
import { bytesToBase64 } from './zip';

export interface ExtractedCar {
  floor: string; pillar: string; plate: string | null;
  model_text?: string | null; tags?: string[]; note_original?: string | null;
}

const dec = new TextDecoder();

function unescapeXml(s: string): string {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

/** Normalize a free-text transcript so parseDispatch understands floors like "B5" → "5층". */
function normalizeTranscript(text: string): string {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/\bB([1-7])\b/gi, '$1층')
    .replace(/\b지하\s?([1-7])\b/g, '$1층')
    .replace(/\b([1-7])\s?F\b/gi, '$1층')
    .replace(/\b([A-Fa-f])\s?-?\s?(\d{1,2})\b/g, (_m, l, n) => `${String(l).toUpperCase()}${String(Number(n)).padStart(2, '0')}`)
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .join('\n');
}

/** Parse free text (or a transcript) into cars using the shared dispatch parser. */
export function parseCarsFromText(text: string): ExtractedCar[] {
  // Drop model meta-commentary lines (LLMs sometimes append "Note: ..." after the list)
  const cleaned = String(text || '')
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.trim() && !/^\s*(note:|here (is|are)|the above|output|below|sure,?|transcription|explanation)/i.test(l))
    .map((l) => { const cut = l.search(/\bNote:/i); return cut > 0 ? l.slice(0, cut).trim() : l; })
    .join('\n');
  const normalized = normalizeTranscript(cleaned);
  if (!normalized.trim()) return [];
  const res = parseDispatch(normalized);
  return res.jobs.map((j) => ({
    floor: j.floor, pillar: j.pillar, plate: j.plate, model_text: j.model_text,
    tags: j.tags, note_original: j.note_original,
  }));
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const HEADER_ALIASES: Record<string, 'floor' | 'pillar' | 'plate' | 'model' | 'note'> = {
  floor: 'floor', '층': 'floor', '층수': 'floor', '주차층': 'floor',
  pillar: 'pillar', '기둥': 'pillar', '기둥번호': 'pillar', '위치': 'pillar',
  plate: 'plate', '번호': 'plate', '차량번호': 'plate', '플레이트': 'plate', 'plate4': 'plate', '뒤4자리': 'plate',
  model: 'model', '차종': 'model', '모델': 'model', '차량': 'model',
  note: 'note', '메모': 'note', '비고': 'note', '태그': 'note', '특이사항': 'note', '요청': 'note',
};

function normFloor(v: string): string {
  const s = String(v || '').trim();
  if (/^B[1-7]$/i.test(s)) return s.toUpperCase();
  const m = s.match(/([1-7])\s*(층|f)?$/i);
  if (m) return `B${m[1]}`;
  return s ? `B${s.replace(/[^0-9]/g, '') || '1'}` : 'B1';
}

/** Parse structured rows (CSV / XLSX) — detects a header row, else falls back to text parsing. */
export function parseCarsFromRows(rows: string[][]): ExtractedCar[] {
  const cleanRows = rows.map((r) => r.map((c) => String(c ?? '').trim())).filter((r) => r.some((c) => c.length > 0));
  if (cleanRows.length === 0) return [];
  const first = cleanRows[0].map((c) => c.toLowerCase().replace(/\s+/g, ''));
  if (first.some((c) => c === '차량번호' || c === '번호' || c === 'plate' || c === '기둥' || c === '층' || c === 'pillar' || c === 'floor')) {
    const map: Record<string, 'floor' | 'pillar' | 'plate' | 'model' | 'note'> = {};
    first.forEach((c, i) => { const k = HEADER_ALIASES[c] || HEADER_ALIASES[c.replace(/\(.*\)/, '')]; if (k) map[String(i)] = k; });
    const cars: ExtractedCar[] = [];
    for (let r = 1; r < cleanRows.length; r++) {
      const row = cleanRows[r];
      const obj: Record<string, string> = {};
      for (const [idx, key] of Object.entries(map)) obj[key] = row[Number(idx)] || '';
      if (!obj.floor && !obj.pillar && !obj.plate) continue;
      const floor = normFloor(obj.floor || '1');
      const pillarRaw = String(obj.pillar || '').toUpperCase().replace(/\s+/g, '');
      const pm = pillarRaw.match(/^([A-F])-?(\d{1,2})$/);
      if (!pm) continue;
      const line = [floor.replace('B', '') + '층', `${pm[1]}${String(Number(pm[2])).padStart(2, '0')}`, obj.plate?.replace(/[^0-9]/g, '').slice(-4) || '', obj.note || '', obj.model ? `= ${obj.model}` : ''].filter(Boolean).join(' ');
      const parsed = parseCarsFromText(line)[0];
      if (parsed) {
        if (obj.model && !parsed.model_text) parsed.model_text = obj.model;
        if (obj.note && !parsed.note_original) parsed.note_original = obj.note;
        cars.push(parsed);
      }
    }
    return cars;
  }
  return parseCarsFromText(cleanRows.map((r) => r.join(' ')).join('\n'));
}

export function parseCsvText(text: string): { rows: string[][]; cars: ExtractedCar[] } {
  const rows = String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim().length > 0).map(splitCsvLine);
  const cars = rows.length && rows[0].length > 1 ? parseCarsFromRows(rows) : parseCarsFromText(text);
  return { rows, cars };
}

/* ── XLSX (zip + deflate-raw via DecompressionStream) ───────────────────────── */
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS: any = (globalThis as any).DecompressionStream;
  if (!DS) throw new Error('no_decompression');
  const ds = new DS('deflate-raw');
  const copy = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

interface ZipEntryMeta { name: string; method: number; compSize: number; localOffset: number }

function readZipDirectory(bytes: Uint8Array): ZipEntryMeta[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not_zip');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const entries: ZipEntryMeta[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntry(bytes: Uint8Array, e: ZipEntryMeta): Promise<Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLen = dv.getUint16(e.localOffset + 26, true);
  const extraLen = dv.getUint16(e.localOffset + 28, true);
  const start = e.localOffset + 30 + nameLen + extraLen;
  const data = bytes.subarray(start, start + e.compSize);
  if (e.method === 0) return data;
  if (e.method === 8) return inflateRaw(data);
  throw new Error('unsupported_zip_method');
}

function colIndexFromRef(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/i) || ['A'])[0].toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Extract the first worksheet's rows from an .xlsx file. */
export async function extractXlsxRows(bytes: Uint8Array): Promise<string[][]> {
  const dir = readZipDirectory(bytes);
  const sharedEntry = dir.find((e) => e.name === 'xl/sharedStrings.xml');
  let shared: string[] = [];
  if (sharedEntry) {
    try {
      const xml = dec.decode(await readZipEntry(bytes, sharedEntry));
      shared = [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1])).join(''));
    } catch { shared = []; }
  }
  const sheetEntry = dir.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  if (!sheetEntry) throw new Error('no_sheet');
  const sheetXml = dec.decode(await readZipEntry(bytes, sheetEntry));
  const rows: string[][] = [];
  for (const rm of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] || '';
      const inner = cm[2] || '';
      const refM = attrs.match(/r="([A-Z]+\d+)"/i);
      const idx = refM ? colIndexFromRef(refM[1]) : row.length;
      const tM = attrs.match(/t="([^"]+)"/);
      const type = tM ? tM[1] : '';
      let val = '';
      if (type === 'inlineStr') {
        val = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1])).join('');
      } else {
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
        const raw = vm ? unescapeXml(vm[1]) : '';
        val = type === 's' ? (shared[Number(raw)] ?? '') : raw;
      }
      if (val !== '') row[idx] = val;
    }
    if (row.some((c) => c && c.trim())) rows.push(row.map((c) => c ?? ''));
  }
  return rows;
}

/** Best-effort text extraction from simple PDFs. Korean CID-font PDFs usually return ''. */
export function extractPdfText(bytes: Uint8Array): string {
  const raw = dec.decode(bytes);
  const chunks: string[] = [];
  for (const m of raw.matchAll(/\(((?:\\.|[^\\()])*)\)\s*Tj/g)) {
    const s = m[1].replace(/\\([()\\])/g, '$1');
    if (s.trim()) chunks.push(s);
  }
  for (const m of raw.matchAll(/\[((?:[^\][]|\\.)*)\]\s*TJ/g)) {
    const parts = [...m[1].matchAll(/\(((?:\\.|[^\\()])*)\)/g)].map((p) => p[1]);
    if (parts.length) chunks.push(parts.join(''));
  }
  const text = chunks.join('\n');
  const printable = text.replace(/[^\x20-\x7E\uAC00-\uD7A3\n]/g, '').trim();
  return printable.length > 8 ? printable : '';
}

/* ── Vision (Workers AI) for photo car lists ─────────────────────────────────── */
export async function visionTranscribe(env: { AI?: { run: (m: string, i: unknown) => Promise<any> } }, bytes: Uint8Array, contentType: string, lang: string): Promise<{ text: string; error?: string }> {
  if (!env.AI) return { text: '', error: 'no_ai_binding' };
  const prompt = [
    'You read a car-wash dispatch list (paper note, KakaoTalk/iMessage screenshot, or CSV table screenshot) for an underground parking garage in Korea.',
    'Transcribe EVERY car into one line with this exact shape: <floor> <pillar> <plate last 4 digits> <note>',
    '- floor: "5층" (note 5층 means B5, 1층 means B1), pillar: letter A–F + 2 digits like A04 or C12.',
    '- plate: ONLY the last 4 digits of the Korean plate (e.g. 58로 7000 → 7000).',
    '- note: keep Korean request words like 기스주의, Wax 세차, 전체유리, 하단 신경, 휠 집중, 스티커, 실내 포함.',
    'Output ONLY the lines, no explanation, no markdown.',
    lang === 'ko' ? '원문 그대로 한국어로 출력하세요.' : "Asl nusxani o'zgartirmasdan yozing (koreyscha so'zlar saqlansin).",
  ].join('\n');
  const b64 = bytesToBase64(bytes);
  const dataUrl = `data:${contentType || 'image/jpeg'};base64,${b64}`;
  const errors: string[] = [];
  const extractText = (out: any): string => {
    if (!out) return '';
    if (typeof out.response === 'string') return out.response;
    if (typeof out.result?.response === 'string') return out.result.response;
    if (typeof out.response?.content === 'string') return out.response.content;
    if (typeof out.choices?.[0]?.message?.content === 'string') return out.choices[0].message.content;
    if (typeof out.description === 'string') return out.description;
    return '';
  };
  const MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

  // 1) Official tutorial shape: messages (string content) + image data URL
  const runVision = async (input: unknown) => env.AI!.run(MODEL, input as any);
  try {
    const out = await runVision({ messages: [{ role: 'user', content: prompt }], image: dataUrl, max_tokens: 700, temperature: 0.1 });
    const text = extractText(out);
    if (text.trim().length > 3) return { text: text.trim() };
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 160);
    errors.push('v1:' + msg);
    if (/license|agree|terms/i.test(msg)) {
      // First-time Meta Llama 3.2 Vision license acceptance, then retry once.
      try {
        await runVision({ prompt: 'agree' });
        const out2 = await runVision({ messages: [{ role: 'user', content: prompt }], image: dataUrl, max_tokens: 700, temperature: 0.1 });
        const t2 = extractText(out2);
        if (t2.trim().length > 3) return { text: t2.trim() };
      } catch (e2: any) { errors.push('agree:' + String(e2?.message || e2).slice(0, 120)); }
    }
  }

  // 2) Chat content array with image_url object
  try {
    const out = await runVision({
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }],
      max_tokens: 700, temperature: 0.1,
    });
    const text = extractText(out);
    if (text.trim().length > 3) return { text: text.trim() };
  } catch (e: any) { errors.push('v2:' + String(e?.message || e).slice(0, 120)); }

  // 3) image_url as plain string in content array
  try {
    const out = await runVision({
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: dataUrl }] }],
      max_tokens: 700, temperature: 0.1,
    });
    const text = extractText(out);
    if (text.trim().length > 3) return { text: text.trim() };
  } catch (e: any) { errors.push('v3:' + String(e?.message || e).slice(0, 120)); }

  // 4) llava-1.5-7b-hf fallback (image bytes array + prompt)
  try {
    const out = await env.AI.run('@cf/llava-hf/llava-1.5-7b-hf', { image: Array.from(bytes), prompt, max_tokens: 512 } as any);
    const text = extractText(out);
    if (text.trim().length > 3) return { text: text.trim() };
  } catch (e: any) { errors.push('llava:' + String(e?.message || e).slice(0, 120)); }
  return { text: '', error: errors.slice(0, 4).join(' | ') || 'empty_vision_response' };
}
