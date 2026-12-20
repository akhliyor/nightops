import type { Lang, TagDef, TagKey } from './types';

// ── Layer 1: canonical wash-domain glossary (0 latency, deterministic) ────────
export const TAG_DEFS: Record<TagKey, TagDef> = {
  scratch_caution: {
    key: 'scratch_caution', ko: '기스주의', uz: 'Tirnalish xavfi',
    extra_sec: 60, photos: 4, color: 'red', icon: '⚠',
  },
  wax: {
    key: 'wax', ko: 'Wax 세차', uz: 'Mum (Wax) yuvish',
    extra_sec: 240, photos: 2, color: 'amber', icon: '✦',
  },
  sticker: {
    key: 'sticker', ko: '스티커', uz: 'Stiker / Ruxsatnoma',
    extra_sec: 90, photos: 2, color: 'slate', icon: '◆',
  },
  all_glass: {
    key: 'all_glass', ko: '전체유리', uz: 'Barcha oynalar',
    extra_sec: 120, photos: 1, color: 'cyan', icon: '◈',
  },
  glass_coating: {
    key: 'glass_coating', ko: '유리막 · 발수', uz: 'Shisha qoplamasi · Suv qaytarish',
    extra_sec: 180, photos: 1, color: 'cyan', icon: '◇',
  },
  lower_body: {
    key: 'lower_body', ko: '하단 신경', uz: "Pastki qismiga e'tibor",
    extra_sec: 90, photos: 2, color: 'emerald', icon: '▾',
  },
  wheel: {
    key: 'wheel', ko: '휠 집중', uz: "Disklarga alohida e'tibor",
    extra_sec: 150, photos: 2, color: 'violet', icon: '◎',
  },
  interior: {
    key: 'interior', ko: '실내', uz: 'Salon (ichki qism)',
    extra_sec: 600, photos: 4, color: 'amber', icon: '▣',
  },
  trunk: {
    key: 'trunk', ko: '트렁크', uz: 'Bagaj',
    extra_sec: 120, photos: 1, color: 'slate', icon: '▭',
  },
  mats: {
    key: 'mats', ko: '매트', uz: 'Gilamchalar',
    extra_sec: 60, photos: 1, color: 'slate', icon: '▬',
  },
  key_handover: {
    key: 'key_handover', ko: '키 전달', uz: 'Kalit topshirish',
    extra_sec: 60, photos: 1, color: 'cyan', icon: '⚿',
  },
  ev_caution: {
    key: 'ev_caution', ko: '전기차 주의', uz: 'Elektr mashina — ehtiyot',
    extra_sec: 30, photos: 0, color: 'emerald', icon: 'ϟ',
  },
  // High-priority extra-care badge: boss's "!!!!!!!!!!!!" or "세차 신경" (wash carefully!).
  extra_care: {
    key: 'extra_care', ko: '세차 신경', uz: "Alohida e'tibor · Diqqat!",
    extra_sec: 120, photos: 1, color: 'red', icon: '‼',
  },
  cannot_locate: {
    key: 'cannot_locate', ko: '못찾음', uz: 'Topilmadi',
    extra_sec: 0, photos: 0, color: 'red', icon: '?',
  },
};

export function tagLabel(key: TagKey, lang: Lang): string {
  const def = TAG_DEFS[key];
  if (!def) return key;
  return lang === 'uz' ? `${def.ko} · ${def.uz}` : def.ko;
}

// Korean tokens → canonical tag
const TAG_PATTERNS: Array<[TagKey, RegExp]> = [
  ['scratch_caution', /기스\s*(주의|조심)|긁힘\s*주의|기스/],
  ['wax', /왁스|wax/i],
  ['sticker', /스티커/],
  ['all_glass', /전체\s*유리|유리\s*신경|전체유리/],
  ['glass_coating', /유리막|발수/],
  ['lower_body', /하단|하부|로어/],
  ['wheel', /휠/],
  ['interior', /실내|내부/],
  ['trunk', /트렁크/],
  ['mats', /매트/],
  ['key_handover', /키\s*(박스|전달)|우편함|키/],
  ['ev_caution', /전기차|\bev\b|충전/i],
  ['cannot_locate', /못\s*찾음|위치\s*\?/],
];

export function matchTags(text: string): TagKey[] {
  const out: TagKey[] = [];
  for (const [key, re] of TAG_PATTERNS) {
    if (re.test(text) && !out.includes(key)) out.push(key);
  }
  // Extra-care badge: 3+ exclamation marks ("!!!!!!!!!!!") or a bare 세차 신경 / 신경 that is not
  // already part of a specific part tag (하단 신경 / 휠 신경 / 전체유리신경).
  if (!out.includes('extra_care')) {
    const bare = text.replace(/하단\s*신경|하부\s*신경|휠\s*신경|전체\s*유리\s*신경|유리\s*신경/g, ' ');
    if (/!{3,}/.test(text) || /세차\s*신경/.test(text) || /신경\s*써|신경써/.test(text) || /신경/.test(bare)) {
      out.push('extra_care');
    }
  }
  return out;
}

/* Layer-1 exact phrase translations (KO → UZ). Every tag's canonical wording matches TAG_DEFS. */
export const PHRASE_GLOSSARY: Record<string, string> = {
  '기스주의': "Tirnalish xavfi — ehtiyot bo'lib ishlang",
  '기스 조심': "Tirnalish xavfi — ehtiyot bo'ling",
  '기스 조심하세요': "Tirnalish xavfi — ehtiyot bo'ling",
  '조심하세요': "ehtiyot bo'ling",
  '해주세요': 'iltimos',
  '기스': "Tirnalish xavfi",
  'wax 세차': 'Mum (Wax) yuvish',
  '왁스': 'Mum (Wax)',
  'Wax': 'Mum (Wax) yuvish',
  '전체유리': 'Barcha oynalar',
  '전체유리신경': "Barcha oynalarga e'tibor bering",
  '하단 신경': "Pastki qismiga e'tibor",
  '하단': "Pastki qism",
  '휠 휠 휠 신경': "Disklarga alohida e'tibor bering",
  '휠 집중': "Disklarga alohida e'tibor",
  '휠 신경': "Disklarga e'tibor bering",
  '세차 신경': "Yuvishda alohida e'tibor bering",
  '세차신경': "Yuvishda alohida e'tibor bering",
  '신경': "e'tibor",
  '휠': 'Disk',
  '스티커': 'Stiker / Ruxsatnoma',
  '유리막': 'Shisha qoplamasi',
  '발수': 'Suv qaytarish',
  '실내': 'Salon (ichki qism)',
  '트렁크': 'Bagaj',
  '매트': 'Gilamchalar',
  '전기차 주의': 'Elektr mashina — ehtiyot',
  '이거하고 1층 go': "Shundan keyin B1 ga o'ting",
  '이거하고': "Shundan keyin",
  '공간 좁음': 'Joy tor',
  '차 없음': 'Mashina yo\'q',
  '오염 심함': 'Juda iflos',
  'bmw 5 검은색': 'BMW 5, qora',
  '검은색': 'Qora',
  '흰색': 'Oq',
  '은색': 'Kumush',
  '회색': 'Kulrang',
  '파란색': "Ko'k",
  '빨간색': 'Qizil',
  '엘리베이터 옆': 'Lift yonida',
  '램프 근처': 'Rampa yaqinida',
  '기둥 가림': 'Ustun orqasida',
  '작은 차': 'Kichik mashina',
  '차 키 있음': 'Kalit mashinada',
  '근처': 'yaqinida',
  '뒤': 'orqasida',
  '앞': 'oldida',
  '옆': 'yonida',
  '차량': 'mashina',
  '기둥': 'ustun',
  '층': 'qavat',
  '문의': 'so‘rov',
  '사진': 'rasm',
};

// Word-level fallback dictionary for unmatched Korean notes
export const WORD_GLOSSARY: Record<string, string> = {
  '기스': 'tirnalish xavfi',
  '주의': 'ehtiyot',
  '조심': 'ehtiyot',
  '조심하세요': "ehtiyot bo'ling",
  '해주세요': 'iltimos',
  '신경': "e'tibor",
  '휠': 'disk',
  '하단': 'pastki qism',
  '하부': 'pastki qism',
  '유리': 'oyna',
  '전체': 'barcha',
  '왁스': 'mum (wax)',
  '세차': 'yuvish',
  '스티커': 'stiker / ruxsatnoma',
  '실내': 'salon',
  '트렁크': 'bagaj',
  '매트': 'gilamcha',
  '키': 'kalit',
  '옆': 'yonida',
  '근처': 'yaqinida',
  '뒤': 'orqasida',
  '앞': 'oldida',
  '없음': "yo'q",
  '좁음': 'tor',
  '심함': 'juda iflos',
  '검은색': 'qora',
  '흰색': 'oq',
  '은색': 'kumush',
  '회색': 'kulrang',
  '빨간색': 'qizil',
  '파란색': "ko'k",
  '차': 'mashina',
  '기둥': 'ustun',
  '층': 'qavat',
  '이동': "o'tish",
  '완료': 'bajarildi',
  '시작': 'boshlandi',
  '잠시만': 'biroz kuting',
  '감사합니다': 'rahmat',
  '죄송합니다': 'kechirasiz',
  '안녕하세요': 'assalomu alaykum',
  '부탁': 'iltimos',
};

/** Layer-1 local translation. Returns covered=false when the text is not fully covered. */
export function glossaryTranslate(text: string, target: Lang): { text: string; covered: boolean } {
  if (target === 'ko') return { text, covered: true };
  const clean = text.trim();
  if (!clean) return { text: '', covered: true };
  const lower = clean.toLowerCase();
  const lookup = (s: string) => PHRASE_GLOSSARY[s] ?? PHRASE_GLOSSARY[s.toLowerCase()];
  const direct = lookup(clean);
  if (direct) return { text: direct, covered: true };
  void lower;
  // note segments joined by · (e.g. "스티커 · 하단 신경 · 휠 휠 휠 신경") → translate each exact segment
  if (clean.includes('·')) {
    const segs = clean.split('·').map((sg) => sg.trim()).filter(Boolean);
    if (segs.length > 1) {
      const tr = segs.map((sg) => lookup(sg));
      if (tr.every(Boolean)) return { text: tr.join(' · '), covered: true };
    }
  }
  // Korean floor shorthand "5층" → "5-qavat"
  const norm = clean.replace(/(\d+)\s*층/g, '$1-qavat');
  // token-by-token
  const tokens = norm.split(/\s+/);
  let matched = 0;
  const out: string[] = [];
  for (const tok of tokens) {
    const bare = tok.replace(/[.,!?~]+$/g, '');
    const w = WORD_GLOSSARY[bare] ?? WORD_GLOSSARY[bare.toLowerCase()];
    if (w) { matched++; out.push(w); } else out.push(tok);
  }
  const covered = matched > 0 && matched >= Math.ceil(tokens.length * 0.5);
  return { text: out.join(' '), covered };
}
