// NightOps v3 — @nightops_uz_bot helpers: persistent ReplyKeyboardMarkup menu, localized labels,
// slash-command catalog and deterministic text builders for /next, /route, /stats, /cars, /help.

export type TgLang = 'uz' | 'ko';

export interface TgJobLike {
  id: string;
  floor_code: string | null;
  pillar_code: string | null;
  plate: string | null;
  status: string;
  duration_sec?: number | null;
  route_order?: number | null;
  started_at?: number | null;
  done_at?: number | null;
  tags?: string[];
}

const L = (lang: TgLang, uz: string, ko: string) => (lang === 'ko' ? ko : uz);

/** Resolve bot language: session lang (set in app) wins, then Telegram client language code. */
export function tgLang(sessionLang?: string | null, telegramLanguageCode?: string | null): TgLang {
  if (sessionLang === 'ko') return 'ko';
  if (sessionLang === 'uz') return 'uz';
  return String(telegramLanguageCode || '').toLowerCase().startsWith('ko') ? 'ko' : 'uz';
}

/** Exact labels of the persistent reply keyboard buttons. */
export function tgReplyLabels(lang: TgLang) {
  return {
    next: `🚗 ${L(lang, 'Keyingi mashina', '다음 차량')}`,
    route: `🗺 ${L(lang, 'B1–B5 Marshrut', 'B1–B5 동선')}`,
    stats: `📊 ${L(lang, 'Bugungi hisob', '오늘 현황')}`,
    cars: `🔍 ${L(lang, 'Mashina xotirasi', '차량 기억')}`,
    done: `✅ ${L(lang, 'Bajarildi', '완료')}`,
    app: `🌐 ${L(lang, 'Ilovani ochish', '앱 열기')}`,
  };
}

export const NIGHTSOPS_APP_URL = 'https://nightops.useclasspilot.com';

/** Persistent bottom keyboard (resize_keyboard + is_persistent) so the menu is always at the bottom. */
export function tgReplyKeyboard(lang: TgLang) {
  const b = tgReplyLabels(lang);
  return {
    keyboard: [
      [{ text: b.next }, { text: b.route }],
      [{ text: b.stats }, { text: b.cars }],
      [{ text: b.done }, { text: b.app }],
    ],
    resize_keyboard: true,
    is_persistent: true,
    one_time_keyboard: false,
    input_field_placeholder: L(lang, 'Tugmani bosing yoki buyruq yozing', '버튼을 누르거나 명령어를 입력하세요'),
  };
}

/** setMyCommands catalog — all 8 commands in both languages. */
export function tgCommands(lang: TgLang): Array<{ command: string; description: string }> {
  return [
    { command: 'start', description: L(lang, 'Botni boshlash', '봇 시작하기') },
    { command: 'menu', description: L(lang, 'Menyuni ochish', '메뉴 열기') },
    { command: 'next', description: L(lang, 'Keyingi mashina', '다음 차량 보기') },
    { command: 'route', description: L(lang, 'B1–B5 marshrut', 'B1–B5 동선 현황') },
    { command: 'stats', description: L(lang, 'Bugungi hisob', '오늘 현황 · 평균 시간') },
    { command: 'cars', description: L(lang, 'Mashina xotirasi (masalan: /cars 4483)', '차량 기억 (예: /cars 4483)') },
    { command: 'done', description: L(lang, 'Joriy mashinani bajarildi qilish', '현재 차량 완료 처리') },
    { command: 'help', description: L(lang, 'Yordam', '도움말') },
  ];
}

export type TgIntent = 'next' | 'route' | 'stats' | 'cars' | 'done' | 'app' | 'menu' | 'help';

/** Map a slash command or reply-keyboard button text to an intent. */
export function tgIntent(raw: string): TgIntent | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const low = s.toLowerCase();
  if (low.startsWith('/help')) return 'help';
  if (low.startsWith('/menu')) return 'menu';
  if (low.startsWith('/start')) return 'menu';
  if (low.startsWith('/next') || low.startsWith('/today')) return 'next';
  if (low.startsWith('/route')) return 'route';
  if (low.startsWith('/stats')) return 'stats';
  if (low.startsWith('/cars')) return 'cars';
  if (low.startsWith('/done')) return 'done';
  if (s.includes('Keyingi mashina') || s.includes('다음 차량')) return 'next';
  if (s.includes('Marshrut') || s.includes('동선') || s.includes('경로')) return 'route';
  if (s.includes('Bugungi hisob') || s.includes('오늘 현황') || s.includes('오늘 정산')) return 'stats';
  if (s.includes('Mashina xotirasi') || s.includes('차량 기억')) return 'cars';
  if (s.includes('Bajarildi') || s === '완료' || s.includes('✅ 완료')) return 'done';
  if (s.includes('Ilovani ochish') || s.includes('앱 열기') || low.includes('nightops.useclasspilot.com')) return 'app';
  return null;
}

const fmtMin = (sec: number | null | undefined) => (sec && sec > 0 ? (sec / 60).toFixed(1) : '—');
const hhmm = (ts: number | null | undefined) => (ts ? new Date(ts + 9 * 3600_000).toISOString().slice(11, 16) : '—');

/** Live floor-by-floor route summary (B5 → B1) with done/left counts. */
export function tgRouteText(jobs: TgJobLike[], lang: TgLang, buildingName?: string | null): string {
  const total = jobs.length;
  const done = jobs.filter((j) => j.status === 'done').length;
  const remaining = jobs.filter((j) => ['queued', 'in_progress', 'cant_find'].includes(j.status)).length;
  const head = `🗺 <b>${L(lang, 'Marshrut', '동선')}</b>${buildingName ? ` · ${buildingName}` : ''} — ${done}/${total} ${L(lang, 'bajarildi', '완료')} · ${remaining} ${L(lang, 'qoldi', '남음')}`;
  const byFloor = new Map<string, TgJobLike[]>();
  for (const j of jobs) {
    const k = j.floor_code || '—';
    if (!byFloor.has(k)) byFloor.set(k, []);
    byFloor.get(k)!.push(j);
  }
  const floors = [...byFloor.entries()].sort((a, b) => b[0].localeCompare(a[0], undefined, { numeric: true }));
  const lines: string[] = [head, ''];
  for (const [floor, list] of floors) {
    const fDone = list.filter((j) => j.status === 'done').length;
    const fIssue = list.filter((j) => j.status === 'issue' || j.status === 'cant_find').length;
    const fLeft = list.filter((j) => ['queued', 'in_progress', 'cant_find'].includes(j.status)).length;
    const icon = fLeft === 0 ? (fIssue > 0 ? '⚠️' : '✅') : fDone > 0 ? '🟡' : '⏳';
    lines.push(`${icon} <b>${floor}</b> — ${fDone}/${list.length} · ${fLeft} ${L(lang, 'qoldi', '남음')}`);
    for (const j of list.slice(0, 8)) {
      const mark = j.status === 'done' ? '✓' : j.status === 'in_progress' ? '▶' : j.status === 'issue' ? '⚠' : j.status === 'skipped' ? '⏭' : j.status === 'cant_find' ? '❓' : '·';
      lines.push(`   ${mark} ${j.pillar_code || '—'} ${j.plate || ''}`.trimEnd());
    }
    if (list.length > 8) lines.push(`   … +${list.length - 8}`);
  }
  const next = jobs.find((j) => j.status === 'in_progress') || jobs.find((j) => j.status === 'queued');
  if (next) lines.push('', `🎯 ${L(lang, 'Keyingi', '다음')}: <b>${next.floor_code} · ${next.pillar_code} ${next.plate || ''}</b>`.trim());
  return lines.join('\n');
}

/** Today's shift totals + average minutes per car. */
export function tgStatsText(jobs: TgJobLike[], lang: TgLang, date?: string | null): string {
  const total = jobs.length;
  const done = jobs.filter((j) => j.status === 'done');
  const inProg = jobs.filter((j) => j.status === 'in_progress').length;
  const remaining = jobs.filter((j) => ['queued', 'in_progress', 'cant_find'].includes(j.status)).length;
  const issues = jobs.filter((j) => j.status === 'issue').length;
  const skipped = jobs.filter((j) => j.status === 'skipped').length;
  const cantFind = jobs.filter((j) => j.status === 'cant_find').length;
  const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const last = [...done].sort((a, b) => (b.done_at || 0) - (a.done_at || 0))[0];
  const lines = [
    `📊 <b>${L(lang, 'Bugungi hisob', '오늘 현황')}</b>${date ? ` · ${date}` : ''}`,
    `${L(lang, 'Bajarildi', '완료')}: <b>${done.length}/${total}</b> · ${L(lang, 'jarayonda', '진행 중')} ${inProg} · ${L(lang, 'qoldi', '남음')} ${remaining}`,
    `⏱ ${L(lang, 'Oʻrtacha', '평균')}: <b>${fmtMin(avg)} ${L(lang, 'daq/mashina', '분/대')}</b>${durs.length ? ` (${done.length} ${L(lang, 'ta', '대')})` : ''}`,
    `⚠️ ${L(lang, 'Muammo', '문제')} ${issues} · ⏭ ${L(lang, 'Oʻtkazildi', '건너뜀')} ${skipped} · ❓ ${L(lang, 'Topilmadi', '못찾음')} ${cantFind}`,
  ];
  if (last) lines.push(`✅ ${L(lang, 'Oxirgi', '마지막')}: ${last.floor_code} · ${last.pillar_code} ${last.plate || ''} — ${hhmm(last.done_at)}`);
  if (avg && remaining > 0) {
    const eta = Date.now() + remaining * avg * 1000;
    lines.push(`🏁 ${L(lang, 'Taxminiy tugash', '예상 완료')}: ${hhmm(eta)}`);
  }
  return lines.join('\n');
}

/** Car memory list (recent 5) when /cars is tapped without digits. */
export function tgVehicleListText(vehicles: Array<{ plate_display?: string | null; plate_key?: string; model?: string | null; color?: string | null; notes?: string | null; last_floor_code?: string | null; last_pillar_code?: string | null; seen_count?: number }>, lang: TgLang): string {
  if (!vehicles.length) return L(lang, '🔍 Mashina xotirasi hali boʻsh. Avval bajarilgan mashinadan qoʻshiladi.', '🔍 차량 기억이 아직 비어 있습니다.');
  const lines = [`🔍 <b>${L(lang, 'Mashina xotirasi', '차량 기억')}</b> · ${vehicles.length}`];
  for (const v of vehicles) {
    lines.push(`🚗 <b>${v.plate_display || v.plate_key || '—'}</b> — ${[v.model, v.color].filter(Boolean).join(' · ') || '—'}${v.last_floor_code ? ` · ${v.last_floor_code} ${v.last_pillar_code || ''}` : ''} · ${v.seen_count || 0}×`);
  }
  lines.push('', L(lang, 'Batafsil: /cars 4483', '자세히: /cars 4483'));
  return lines.join('\n');
}

export function tgHelpText(lang: TgLang): string {
  return L(
    lang,
    '🌙 <b>NightOps</b> — buyruqlar:\n/start · /menu — menyu\n/next — keyingi mashina\n/route — B1–B5 marshrut\n/stats — bugungi hisob\n/cars 4483 — mashina xotirasi\n/done — bajarildi\n/help — yordam\n\nPastdagi tugmalar doim yonida turadi.',
    '🌙 <b>NightOps</b> — 명령어:\n/start · /menu — 메뉴\n/next — 다음 차량\n/route — B1–B5 동선\n/stats — 오늘 현황\n/cars 4483 — 차량 기억\n/done — 완료\n/help — 도움말\n\n아래 버튼 메뉴는 항상 고정되어 있습니다.',
  );
}
