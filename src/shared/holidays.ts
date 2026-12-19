// Korean public holidays 2026–2027 (KST) + night-shift off-day helper.
// Night crews wash 21:00–03:00, so the night BEFORE a public holiday is the off night
// (e.g. 2026-12-25 성탄절 → 2026-12-24 Thursday night off).

export interface KoreanHoliday {
  date: string;        // YYYY-MM-DD
  name_ko: string;
  name_uz: string;
  name_en: string;
  /** true for substitute holidays (대체공휴일) */
  substitute?: boolean;
  /** nights on which the crew is off for this holiday: the evening before */
  night_off_date: string; // YYYY-MM-DD of the night shift start (evening before)
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function holiday(date: string, name_ko: string, name_uz: string, name_en: string, substitute = false): KoreanHoliday {
  return { date, name_ko, name_uz, name_en, substitute: substitute || undefined, night_off_date: addDays(date, -1) };
}

/** Official 2026–2027 Korean public holidays (statutory + 대체공휴일). */
export const KOREAN_HOLIDAYS: KoreanHoliday[] = [
  // ── 2026 ──
  holiday('2026-01-01', '신정', 'Yangi yil', "New Year's Day"),
  holiday('2026-02-16', '설날 연휴', 'Seollal tatili', 'Seollal holiday'),
  holiday('2026-02-17', '설날', 'Seollal', 'Korean New Year'),
  holiday('2026-02-18', '설날 연휴', 'Seollal tatili', 'Seollal holiday'),
  holiday('2026-03-01', '삼일절', 'Mustaqillik kuni (Samiljeol)', 'Independence Movement Day'),
  holiday('2026-03-02', '삼일절 대체공휴일', 'Samiljeol dam olish kuni', 'Samiljeol substitute', true),
  holiday('2026-05-05', '어린이날', 'Bolalar kuni', "Children's Day"),
  holiday('2026-05-24', '부처님 오신 날', 'Buddaning tugʻilgan kuni', "Buddha's Birthday"),
  holiday('2026-05-25', '부처님 오신 날 대체공휴일', 'Buddaning tugʻilgan kuni (dam)', "Buddha's Birthday substitute", true),
  holiday('2026-06-06', '현충일', 'Xotira kuni', 'Memorial Day'),
  holiday('2026-08-15', '광복절', 'Ozodlik kuni', 'Liberation Day'),
  holiday('2026-08-17', '광복절 대체공휴일', 'Ozodlik kuni (dam)', 'Liberation Day substitute', true),
  holiday('2026-09-24', '추석 연휴', 'Chuseok tatili', 'Chuseok holiday'),
  holiday('2026-09-25', '추석', 'Chuseok', 'Chuseok'),
  holiday('2026-09-26', '추석 연휴', 'Chuseok tatili', 'Chuseok holiday'),
  holiday('2026-10-03', '개천절', 'Davlat tashkil topishi kuni', 'National Foundation Day'),
  holiday('2026-10-05', '개천절 대체공휴일', 'Davlat kuni (dam)', 'National Foundation Day substitute', true),
  holiday('2026-10-09', '한글날', 'Hangul kuni', 'Hangeul Day'),
  holiday('2026-12-25', '성탄절', 'Rojdestvo', 'Christmas Day'),
  // ── 2027 ──
  holiday('2027-01-01', '신정', 'Yangi yil', "New Year's Day"),
  holiday('2027-02-06', '설날', 'Seollal', 'Korean New Year'),
  holiday('2027-02-07', '설날 연휴', 'Seollal tatili', 'Seollal holiday'),
  holiday('2027-02-08', '설날', 'Seollal', 'Korean New Year'),
  holiday('2027-02-09', '설날 대체공휴일', 'Seollal (dam)', 'Seollal substitute', true),
  holiday('2027-03-01', '삼일절', 'Mustaqillik kuni (Samiljeol)', 'Independence Movement Day'),
  holiday('2027-05-05', '어린이날', 'Bolalar kuni', "Children's Day"),
  holiday('2027-05-13', '부처님 오신 날', 'Buddaning tugʻilgan kuni', "Buddha's Birthday"),
  holiday('2027-06-06', '현충일', 'Xotira kuni', 'Memorial Day'),
  holiday('2027-06-07', '현충일 대체공휴일', 'Xotira kuni (dam)', 'Memorial Day substitute', true),
  holiday('2027-08-15', '광복절', 'Ozodlik kuni', 'Liberation Day'),
  holiday('2027-08-16', '광복절 대체공휴일', 'Ozodlik kuni (dam)', 'Liberation Day substitute', true),
  holiday('2027-09-15', '추석', 'Chuseok', 'Chuseok'),
  holiday('2027-09-16', '추석 연휴', 'Chuseok tatili', 'Chuseok holiday'),
  holiday('2027-09-17', '추석 연휴', 'Chuseok tatili', 'Chuseok holiday'),
  holiday('2027-10-03', '개천절', 'Davlat tashkil topishi kuni', 'National Foundation Day'),
  holiday('2027-10-04', '개천절 대체공휴일', 'Davlat kuni (dam)', 'National Foundation Day substitute', true),
  holiday('2027-10-09', '한글날', 'Hangul kuni', 'Hangeul Day'),
  holiday('2027-10-11', '한글날 대체공휴일', 'Hangul kuni (dam)', 'Hangeul Day substitute', true),
  holiday('2027-12-25', '성탄절', 'Rojdestvo', 'Christmas Day'),
  holiday('2027-12-27', '성탄절 대체공휴일', 'Rojdestvo (dam)', 'Christmas substitute', true),
];

export function holidayName(h: KoreanHoliday, lang: string): string {
  return lang === 'ko' ? h.name_ko : h.name_uz;
}

/** Holidays whose evening night shift is off, sorted by the night-off date. */
export function nightOffCalendar(): KoreanHoliday[] {
  return [...KOREAN_HOLIDAYS].sort((a, b) => a.night_off_date.localeCompare(b.night_off_date));
}

/** Upcoming holidays (incl. today's night off) from a YYYY-MM-DD date, limited. */
export function upcomingHolidays(fromDate: string, limit = 5): KoreanHoliday[] {
  return nightOffCalendar().filter((h) => h.night_off_date >= fromDate).slice(0, limit);
}

/** If the given date has a night off (evening before a public holiday), return the holiday. */
export function nightOffFor(date: string): KoreanHoliday | null {
  return KOREAN_HOLIDAYS.find((h) => h.night_off_date === date) || null;
}

/** Korean weekday short label */
export function weekdayShort(date: string, lang: string): string {
  const idx = new Date(`${date}T00:00:00Z`).getUTCDay();
  const ko = ['일', '월', '화', '수', '목', '금', '토'];
  const uz = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];
  return lang === 'ko' ? ko[idx] : uz[idx];
}

/** Korean weekday full label (holiday cards / calendar events — no mixed abbreviations like "Pay") */
export function weekdayLong(date: string, lang: string): string {
  const idx = new Date(`${date}T00:00:00Z`).getUTCDay();
  const ko = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const uz = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
  return lang === 'ko' ? ko[idx] : uz[idx];
}
