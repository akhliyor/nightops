import type { Lang, TagDef, TagKey } from './types';

// ── Layer 1: canonical wash-domain glossary (0 latency, deterministic) ────────
export const TAG_DEFS: Record<TagKey, TagDef> = {
  scratch_caution: {
    key: 'scratch_caution', ko: '기스주의', uz: 'Chizilishdan ehtiyot', en: 'Scratch caution', ru: 'Осторожно, царапины',
    extra_sec: 60, photos: 4, color: 'red', icon: '⚠',
  },
  wax: {
    key: 'wax', ko: 'Wax 세차', uz: 'Mumli yuvish', en: 'Wax wash', ru: 'Мойка с воском',
    extra_sec: 240, photos: 2, color: 'amber', icon: '✦',
  },
  sticker: {
    key: 'sticker', ko: '스티커', uz: 'Stiker', en: 'Sticker', ru: 'Наклейка',
    extra_sec: 90, photos: 2, color: 'slate', icon: '◆',
  },
  all_glass: {
    key: 'all_glass', ko: '전체유리', uz: 'Barcha oynalar', en: 'All glass', ru: 'Всё стекло',
    extra_sec: 120, photos: 1, color: 'cyan', icon: '◈',
  },
  glass_coating: {
    key: 'glass_coating', ko: '유리막 · 발수', uz: 'Shisha qoplamasi', en: 'Glass sealant', ru: 'Антидождь',
    extra_sec: 180, photos: 1, color: 'cyan', icon: '◇',
  },
  lower_body: {
    key: 'lower_body', ko: '하단 신경', uz: 'Pastki qism', en: 'Lower body', ru: 'Нижняя часть',
    extra_sec: 90, photos: 2, color: 'emerald', icon: '▾',
  },
  wheel: {
    key: 'wheel', ko: '휠 집중', uz: 'Gʻildirak', en: 'Wheel focus', ru: 'Колёса',
    extra_sec: 150, photos: 2, color: 'violet', icon: '◎',
  },
  interior: {
    key: 'interior', ko: '실내', uz: 'Ichki qism', en: 'Interior', ru: 'Салон',
    extra_sec: 600, photos: 4, color: 'amber', icon: '▣',
  },
  trunk: {
    key: 'trunk', ko: '트렁크', uz: 'Bagaj', en: 'Trunk', ru: 'Багажник',
    extra_sec: 120, photos: 1, color: 'slate', icon: '▭',
  },
  mats: {
    key: 'mats', ko: '매트', uz: 'Gilamchalar', en: 'Mats', ru: 'Коврики',
    extra_sec: 60, photos: 1, color: 'slate', icon: '▬',
  },
  key_handover: {
    key: 'key_handover', ko: '키 전달', uz: 'Kalit topshirish', en: 'Key handover', ru: 'Передача ключа',
    extra_sec: 60, photos: 1, color: 'cyan', icon: '⚿',
  },
  ev_caution: {
    key: 'ev_caution', ko: '전기차 주의', uz: 'EV ehtiyot', en: 'EV caution', ru: 'Осторожно, электромобиль',
    extra_sec: 30, photos: 0, color: 'emerald', icon: 'ϟ',
  },
  cannot_locate: {
    key: 'cannot_locate', ko: '못찾음', uz: 'Topilmadi', en: 'Cannot locate', ru: 'Не найдено',
    extra_sec: 0, photos: 0, color: 'red', icon: '?',
  },
};

export function tagLabel(key: TagKey, lang: Lang): string {
  return TAG_DEFS[key]?.[lang] ?? key;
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
  return out;
}

// Layer-1 exact phrase translations (KO → UZ/EN/RU) for frequent field notes
export const PHRASE_GLOSSARY: Record<string, Record<Exclude<Lang, 'ko'>, string>> = {
  '기스주의': { uz: 'Chizilishdan ehtiyot boʻling — sekin ishlang', en: 'Scratch caution — work gently', ru: 'Осторожно, царапины — работайте аккуратно' },
  '기스 조심': { uz: 'Chizilishdan ehtiyot boʻling', en: 'Watch for scratches', ru: 'Осторожно, царапины' },
  'wax 세차': { uz: 'Mumli yuvish', en: 'Wax wash', ru: 'Мойка с воском' },
  '왁스': { uz: 'Mum', en: 'Wax', ru: 'Воск' },
  '전체유리': { uz: 'Barcha oynalar', en: 'All glass', ru: 'Всё стекло' },
  '전체유리신경': { uz: 'Barcha oynalarga eʼtibor bering', en: 'Pay attention to all glass', ru: 'Внимательно протрите всё стекло' },
  '하단 신경': { uz: 'Pastki qismga eʼtibor bering', en: 'Pay attention to the lower body', ru: 'Внимание на нижнюю часть кузова' },
  '하단': { uz: 'Pastki qism', en: 'Lower body', ru: 'Нижняя часть' },
  '휠 휠 휠 신경': { uz: 'Gʻildiraklarga alohida eʼtibor bering', en: 'Focus carefully on the wheels', ru: 'Уделите особое внимание колёсам' },
  '휠 신경': { uz: 'Gʻildiraklarga eʼtibor bering', en: 'Pay attention to the wheels', ru: 'Внимание на колёса' },
  '스티커': { uz: 'Stiker', en: 'Sticker', ru: 'Наклейка' },
  '이거하고 1층 go': { uz: 'Shundan keyin B1 ga oʻting', en: 'Do this, then go to B1', ru: 'Сделайте это, затем на B1' },
  '공간 좁음': { uz: 'Joy tor', en: 'Tight space', ru: 'Тесно' },
  '차 없음': { uz: 'Mashina yoʻq', en: 'Car not there', ru: 'Машины нет' },
  '오염 심함': { uz: 'Juda iflos', en: 'Heavily dirty', ru: 'Сильное загрязнение' },
  'bmw 5 검은색': { uz: 'BMW 5, qora', en: 'BMW 5, black', ru: 'BMW 5, чёрный' },
  '검은색': { uz: 'Qora', en: 'Black', ru: 'Чёрный' },
  '흰색': { uz: 'Oq', en: 'White', ru: 'Белый' },
  '은색': { uz: 'Kumush', en: 'Silver', ru: 'Серебристый' },
  '회색': { uz: 'Kulrang', en: 'Grey', ru: 'Серый' },
  '파란색': { uz: 'Koʻk', en: 'Blue', ru: 'Синий' },
  '빨간색': { uz: 'Qizil', en: 'Red', ru: 'Красный' },
  '엘리베이터 옆': { uz: 'Lift yonida', en: 'Next to the elevator', ru: 'Рядом с лифтом' },
  '램프 근처': { uz: 'Rampa yaqinida', en: 'Near the ramp', ru: 'Возле рампы' },
  '기둥 가림': { uz: 'Ustun orqasida', en: 'Behind the pillar', ru: 'За колонной' },
  '작은 차': { uz: 'Kichik mashina', en: 'Small car', ru: 'Маленькая машина' },
  '차 키 있음': { uz: 'Kalit mashinada', en: 'Key is in the car', ru: 'Ключ в машине' },
};

// Word-level fallback dictionary for unmatched Korean notes
export const WORD_GLOSSARY: Record<string, Record<Exclude<Lang, 'ko'>, string>> = {
  '기스': { uz: 'chizilish', en: 'scratch', ru: 'царапина' },
  '주의': { uz: 'ehtiyot', en: 'caution', ru: 'осторожно' },
  '신경': { uz: 'eʼtibor', en: 'attention', ru: 'внимание' },
  '휠': { uz: 'gʻildirak', en: 'wheel', ru: 'колесо' },
  '하단': { uz: 'pastki qism', en: 'lower body', ru: 'нижняя часть' },
  '유리': { uz: 'oyna', en: 'glass', ru: 'стекло' },
  '전체': { uz: 'barcha', en: 'all', ru: 'всё' },
  '왁스': { uz: 'mum', en: 'wax', ru: 'воск' },
  '세차': { uz: 'yuvish', en: 'wash', ru: 'мойка' },
  '스티커': { uz: 'stiker', en: 'sticker', ru: 'наклейка' },
  '실내': { uz: 'salon', en: 'interior', ru: 'салон' },
  '트렁크': { uz: 'bagaj', en: 'trunk', ru: 'багажник' },
  '매트': { uz: 'gilamcha', en: 'mat', ru: 'коврик' },
  '키': { uz: 'kalit', en: 'key', ru: 'ключ' },
  '옆': { uz: 'yonida', en: 'next to', ru: 'рядом' },
  '근처': { uz: 'yaqinida', en: 'near', ru: 'возле' },
  '뒤': { uz: 'orqasida', en: 'behind', ru: 'сзади' },
  '앞': { uz: 'oldida', en: 'in front', ru: 'спереди' },
  '없음': { uz: 'yoʻq', en: 'none', ru: 'нет' },
  '좁음': { uz: 'tor', en: 'tight', ru: 'тесно' },
  '심함': { uz: 'juda iflos', en: 'heavy', ru: 'сильное' },
  '검은색': { uz: 'qora', en: 'black', ru: 'чёрный' },
  '흰색': { uz: 'oq', en: 'white', ru: 'белый' },
  '은색': { uz: 'kumush', en: 'silver', ru: 'серебристый' },
  '회색': { uz: 'kulrang', en: 'grey', ru: 'серый' },
  '빨간색': { uz: 'qizil', en: 'red', ru: 'красный' },
  '파란색': { uz: 'koʻk', en: 'blue', ru: 'синий' },
};

/** Layer-1 local translation. Returns null when the text is not fully covered. */
export function glossaryTranslate(text: string, target: Lang): { text: string; covered: boolean } {
  if (target === 'ko') return { text, covered: true };
  const clean = text.trim();
  if (!clean) return { text: '', covered: true };
  const lower = clean.toLowerCase();
  if (PHRASE_GLOSSARY[lower]?.[target]) return { text: PHRASE_GLOSSARY[lower][target], covered: true };
  if (PHRASE_GLOSSARY[clean]?.[target]) return { text: PHRASE_GLOSSARY[clean][target], covered: true };
  // note segments joined by · (e.g. "스티커 · 하단 신경 · 휠 휠 휠 신경") → translate each exact segment
  if (clean.includes('·')) {
    const segs = clean.split('·').map((sg) => sg.trim()).filter(Boolean);
    if (segs.length > 1) {
      const tr = segs.map((sg) => PHRASE_GLOSSARY[sg.toLowerCase()]?.[target] ?? PHRASE_GLOSSARY[sg]?.[target]);
      if (tr.every(Boolean)) return { text: tr.join(' · '), covered: true };
    }
  }
  // token-by-token
  const tokens = clean.split(/\s+/);
  let matched = 0;
  const out: string[] = [];
  for (const tok of tokens) {
    const bare = tok.replace(/[.,!?~]+$/g, '');
    const w = WORD_GLOSSARY[bare]?.[target] ?? WORD_GLOSSARY[bare.toLowerCase()]?.[target];
    if (w) { matched++; out.push(w); }
    else out.push(tok);
  }
  const covered = matched > 0 && matched >= Math.ceil(tokens.length * 0.5);
  return { text: out.join(' '), covered };
}
