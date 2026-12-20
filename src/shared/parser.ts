import type { ParseResult, ParsedJob, TagKey } from './types';
import { matchTags } from './glossary';

export const PARSER_VERSION = '1.0';

export interface ParseOptions {
  floorAlias?: Record<string, string>; // { "5층": "B5", ... }
  floorOrder?: string[]; // e.g. ['B5','B4','B3','B2','B1']
  zones?: string[]; // allowed zone letters
}

const DEFAULT_ALIAS: Record<string, string> = {
  '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4', '5층': 'B5',
  '지하1층': 'B1', '지하2층': 'B2', '지하3층': 'B3', '지하4층': 'B4', '지하5층': 'B5',
  '1F': 'B1', '2F': 'B2', '3F': 'B3', '4F': 'B4', '5F': 'B5',
};

const DIRECTIVE_WORDS = /^(이거하고|이거\s*하고|하고|go|이동|다음|그다음|→|->|=>|,|·|\s)+$/i;

export function normalizePillar(letter: string, digits: string): string {
  return `${letter.toUpperCase()}${digits.padStart(2, '0')}`;
}

/** PIPA posture: plates are kept as the last 4 digits only. A full Korean plate is truncated
 *  at the parser and the rest discarded (never stored). */
export function plateLast4(raw: string): string {
  const digitStr = String(raw ?? '').replace(/[^0-9]/g, '');
  if (!digitStr) return String(raw ?? '').trim().slice(-4);
  return digitStr.length <= 4 ? digitStr : digitStr.slice(-4);
}

/** "58로 7000" → { display: "7000", key: "7000" }; "4483" → { display: "4483", key: "4483" } */
export function normalizePlate(raw: string): { display: string; key: string } {
  const last4 = plateLast4(raw);
  return { display: last4, key: last4 };
}

/** Mask full plate numbers in raw text (e.g. pasted dispatch, raw lines) down to the last 4 digits. */
export function redactPlates(text: string): string {
  return String(text ?? '').replace(/(\d{2,3})\s?([가-힣])\s?(\d{4})/g, (_m, _a, _b, c) => c);
}

/** Push payloads (Telegram) never carry plate numbers — full or suffix. */
export function stripPlatesForPush(text: string): string {
  return redactPlates(text)
    .replace(/(\d{2,3})\s?([가-힣])\s?(\d{4})/g, '••••')
    .replace(/(?<!\d)\d{4}(?!\d)/g, '••••');
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Extract floor tokens like "5층", "지하4층", or standalone "B4". Returns floor codes in order. */
export function extractFloors(line: string, alias: Record<string, string>): { floors: string[]; rest: string } {
  const found: Array<{ idx: number; target: string }> = [];
  let rest = line;
  // build alias patterns, longest first; record match positions so floors stay in reading order
  const keys = Object.keys(alias).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const re = new RegExp(`(?:^|\\s)${escapeRe(k)}(?=\\s|$|[,.·→>-])`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(rest))) {
      found.push({ idx: m.index, target: alias[k] });
    }
    rest = rest.replace(re, (match) => ' '.repeat(match.length));
  }
  // generic "N층" fallback (in case alias is partial)
  const generic = /(?:지하\s*)?([1-9])\s*층/g;
  let g: RegExpExecArray | null;
  while ((g = generic.exec(rest))) {
    const target = alias[`${g[1]}층`] ?? `B${g[1]}`;
    found.push({ idx: g.index, target });
  }
  rest = rest.replace(generic, ' ');
  found.sort((a, b) => a.idx - b.idx);
  const floors: string[] = [];
  for (const f of found) if (!floors.includes(f.target)) floors.push(f.target);
  // standalone B1..B5 token only when the line is *just* that token (avoid pillar B5 conflict)
  const solo = rest.trim().match(/^B([1-5])$/i);
  if (solo) {
    const target = `B${solo[1]}`;
    if (!floors.includes(target)) floors.push(target);
    rest = ' ';
  }
  return { floors, rest: rest.replace(/\s+/g, ' ').trim() };
}

function stripNoise(text: string): string {
  return text
    .replace(/[?？!.,·•~"'`()[\]]/g, ' ')
    .replace(/\b(?:신경|집중|조심|주의|해주세요|해줘|부탁|이거하고|go|세차)\b/gi, ' ')
    .replace(/(?:신경|집중|조심|이거하고|go|세차)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDispatch(raw: string, options: ParseOptions = {}): ParseResult {
  const alias: Record<string, string> = { ...DEFAULT_ALIAS, ...(options.floorAlias ?? {}) };
  const zones = new Set((options.zones ?? ['A', 'B', 'C', 'D', 'E', 'F']).map((z) => z.toUpperCase()));
  const floorOrder = options.floorOrder ?? ['B5', 'B4', 'B3', 'B2', 'B1'];

  const lines = raw.replace(/\r/g, '').split('\n');
  const jobs: ParsedJob[] = [];
  const unresolved: string[] = [];
  const floorHintOrder: string[] = [];
  let currentFloor: string | null = null;
  let seq = 0;

  const nextId = () => `t${++seq}`;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    // Boss's legend line ("!!!!!!!!!!!! 이 표시 되어있으면 세차 신경써서 작업해야해") is an instruction, not a car note.
    if (/^!{2,}/.test(line)) continue;
    if (/이\s*표시\s*되어|표시\s*되어\s*있으면/.test(line)) continue;

    const { floors, rest } = extractFloors(line, alias);

    // Floor-only / floor-directive line
    if (floors.length > 0 && (rest === '' || DIRECTIVE_WORDS.test(rest))) {
      currentFloor = floors[0];
      for (const f of floors) if (!floorHintOrder.includes(f)) floorHintOrder.push(f);
      continue;
    }
    if (floors.length === 0 && DIRECTIVE_WORDS.test(line)) continue;

    // ── car line ─────────────────────────────────────────────────────────────
    let work = rest;
    const lineFloor = floors[0] ?? currentFloor ?? floorOrder[0] ?? 'B1';
    const floorInferred = floors.length === 0 && !currentFloor;
    if (floors.length > 0) {
      currentFloor = floors[0];
      for (const f of floors) if (!floorHintOrder.includes(f)) floorHintOrder.push(f);
    }

    // model hint: "= BMW 5"
    let modelText: string | null = null;
    const modelMatch = work.match(/=\s*(.+)$/);
    if (modelMatch) {
      modelText = modelMatch[1].trim();
      work = work.slice(0, modelMatch.index).trim();
    }

    // full Korean plates ("58로 7000", "123가 4567") — truncated to last-4 immediately, rest discarded
    const plates: string[] = [];
    const plateRe = /(\d{2,3})\s?([가-힣])\s?(\d{4})/g;
    work = work.replace(plateRe, (_m, _a, _b, c) => {
      plates.push(c);
      return ' ';
    });

    // pillars: A04, B19, F60, C-23, A4
    const pillars: string[] = [];
    const pillarRe = /(?<![A-Za-z0-9])([A-Za-z])\s?-?\s?(\d{1,2})(?![0-9])/g;
    let pm: RegExpExecArray | null;
    while ((pm = pillarRe.exec(work))) {
      const letter = pm[1].toUpperCase();
      if (!zones.has(letter)) continue;
      // avoid Korean plate remnants like "가 1234" (letter check already excludes)
      const code = normalizePillar(letter, pm[2]);
      if (!pillars.includes(code)) pillars.push(code);
    }
    if (pillars.length) {
      work = work.replace(pillarRe, (m, l) => (zones.has(String(l).toUpperCase()) ? ' ' : m));
    }

    // 4-digit plate suffix
    const suffixMatch = work.match(/(?<!\d)(\d{4})(?!\d)/);
    let plate: string | null = null;
    let plateKey: string | null = null;
    if (plates.length > 0) {
      const np = normalizePlate(plates[0]);
      plate = np.display;
      plateKey = np.key;
      if (plates.length > 1) {
        for (const p of plates.slice(1)) work += ' ' + p; // note extra plate
      }
    } else if (suffixMatch) {
      plate = suffixMatch[1];
      plateKey = suffixMatch[1];
      work = work.replace(suffixMatch[0], ' ');
    }

    // tags (from original line — catch tags inside removed tokens too)
    const tagText = line;
    const tags: TagKey[] = matchTags(tagText);

    // leftover note
    let note = stripNoise(work.replace(/\?\?/g, ' '));
    // drop tag keywords from note
    note = note
      .replace(/(기스\s*주의|기스\s*조심|긁힘\s*주의|기스|왁스|wax|스티커|전체\s*유리|전체유리|유리신경|유리막|발수|하단|하부|로어|휠|실내|내부|트렁크|매트|전기차|충전|cannot|세차\s*신경|세차신경|신경)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!note || note === line) note = '';

    const hasCarSignal = pillars.length > 0 || plate !== null || modelText !== null;

    if (!hasCarSignal) {
      // Tag/note-only line → attach to most recent job
      if (jobs.length > 0 && (tags.length > 0 || note)) {
        const last = jobs[jobs.length - 1];
        for (const t of tags) if (!last.tags.includes(t)) last.tags.push(t);
        const noteText = (note || line.replace(/\s+/g, ' ').trim()).replace(/^·+|·+$/g, '').trim();
        if (noteText && !(last.note_original ?? '').includes(noteText)) {
          last.note_original = last.note_original ? `${last.note_original} · ${noteText}` : noteText;
        }
        if (line.includes('??') && !last.plate) { /* noop */ }
      } else {
        unresolved.push(`line ${lines.indexOf(rawLine) + 1}: ${redactPlates(line)} — no car identified`);
      }
      continue;
    }

    // model hint merge onto existing matching job
    if (modelText && pillars.length > 0) {
      const existing = [...jobs].reverse().find(
        (j) => j.pillar === pillars[0] && (plateKey ? j.plate_key === plateKey : true) && j.floor === lineFloor,
      );
      if (existing) {
        existing.model_text = modelText;
        if (tags.length) for (const t of tags) if (!existing.tags.includes(t)) existing.tags.push(t);
        if (note) existing.note_original = existing.note_original ? `${existing.note_original} · ${note}` : note;
        continue;
      }
    }

    const pillarsToUse = pillars.length > 0 ? pillars : [''];
    for (const pillar of pillarsToUse) {
      const multi = pillarsToUse.length > 1;
      const jitter = floorInferred || !pillar ? -0.12 : 0;
      const confidence = Math.min(0.98, Math.max(0.35,
        0.58 + (floorInferred ? 0 : 0.18) + (pillar ? 0.16 : 0) + (plateKey ? 0.12 : 0) - (multi ? 0.08 : 0) + jitter));
      const needsReview = multi || !pillar || floorInferred || confidence < 0.7 || (!plateKey && tags.length === 0);
      jobs.push({
        temp_id: nextId(),
        floor: lineFloor,
        pillar,
        plate: multi && pillarsToUse.length > 1 ? plate : plate,
        plate_key: plateKey,
        model_text: modelText,
        tags: [...tags],
        note_original: note || null,
        confidence: Number(confidence.toFixed(2)),
        needs_review: needsReview || undefined,
        raw_line: redactPlates(line),
      });
    }
  }

  // de-dupe identical floor+pillar+plate? keep separate (could be two cars same pillar)
  return {
    parser_version: PARSER_VERSION,
    floor_alias: alias,
    floor_hint_order: floorHintOrder,
    jobs,
    unresolved,
  };
}

/** Sample real-world Zenith messages used for demos and tests. */
export const SAMPLE_DISPATCH = `5층 이거하고 1층 go
2층
3층
4층
5층 A04 4483 기스주의
5층 B19 58로 7000 Wax 세차
4층 C23 F60 전체유리신경
4층 F69 4483??
스티커
하단 신경
휠 휠 휠 신경
4층 F69 4483 = BMW 5`;

export const SAMPLE_DISPATCH_2 = `5층 3824 A04 기스주의
4층 4483 F69 Wax
4층 B12 5721 전체유리 하단 신경
3층 C08 9027 휠 집중
3층 D15 1120 스티커
2층 E03 6634 실내
2층 F21 2048 12가 3456 기스 조심
1층 A11 7719 Wax 세차`;
