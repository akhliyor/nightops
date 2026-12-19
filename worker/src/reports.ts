// NightOps v3 HQ Report builders — XLSX (.xlsx), Hangul Word (.hwpx), printable HTML and real PDF (.pdf).
// Every builder takes the selected language from ReportBundle.lang ('ko' | 'uz', default 'ko').
import type { XlsxCell, XlsxSheet } from './xlsx';
import { buildXlsx } from './xlsx';
import type { HwpxBlock } from './hwpx';
import { buildHwpx } from './hwpx';
import { PdfDoc, type PdfCell } from './pdf';

export type ReportLang = 'ko' | 'uz';

export interface ReportWorkerRow {
  session_id: string; name: string; role: string;
  done: number; total: number; skipped: number; issues: number; cant_find: number;
  avg_sec: number | null; wash_seconds: number; issue_rate: number;
}

export interface ReportFloorRow { floor: string; total: number; done: number; remaining: number; avg_sec: number | null }

export interface ReportAttendanceRow {
  session_id: string; name: string; date: string;
  status: 'present' | 'sick' | 'absent' | 'none'; note?: string | null;
}

export interface ReportAttendanceSummary {
  session_id: string; name: string; present_days: number; sick_days: number; absent_days: number; recorded_days: number;
}

export interface ReportPayrollRow {
  session_id: string; name: string; present_days: number; sick_days: number; absent_days: number;
  monthly_rate: number; daily_rate: number; deduction: number; net: number;
}

export interface ReportDayRow {
  date: string; total: number; done: number; avg_sec: number | null; hours: number;
  issues?: number; present?: number; sick?: number; absent?: number;
}

export interface ReportWeekRow {
  week_start: string; week_end: string; days: number; total: number; done: number;
  avg_sec: number | null; hours: number; issues?: number;
}

export interface ReportSummary {
  cars: number; done: number; remaining: number; avg_sec: number | null; hours: number; issues: number; days: number;
}

export interface ReportJobRow {
  floor_code: string; pillar_code: string; plate: string | null; model: string;
  tags: string[]; status: string; worker: string;
  started_at: number | null; done_at: number | null; duration_sec: number | null;
}

export interface ReportBundle {
  kind: 'daily' | 'weekly' | 'monthly';
  date: string;          // YYYY-MM-DD (the report day / week start / anchor day in month)
  month: string;         // YYYY-MM
  lang?: ReportLang;
  company_name: string; company_name_ko?: string;
  building_name: string;
  generated_at: number;
  shift: { date: string; status: string; starts_at: number; ends_at: number } | null;
  jobs: ReportJobRow[];
  workers_today: ReportWorkerRow[];
  workers_month: ReportWorkerRow[];
  floors_today: ReportFloorRow[];
  floors_month: ReportFloorRow[];
  attendance_today: ReportAttendanceRow[];
  attendance_month: ReportAttendanceRow[];
  payroll: ReportPayrollRow[];
  month_days: ReportDayRow[];
  month_jobs_count: number;
  month_totals: { days: number; cars: number; done: number; avg_sec: number | null; hours: number };
  payroll_settings: { monthly_rate: number; daily_rate: number };
  holiday_note?: string | null;
  /* v3.0.6 — period-aware aggregation */
  period_start?: string;
  period_end?: string;
  summary?: ReportSummary;
  daily_breakdown?: ReportDayRow[];
  weekly_breakdown?: ReportWeekRow[];
  attendance_range?: ReportAttendanceRow[];
  attendance_summary?: ReportAttendanceSummary[];
  workers_period?: ReportWorkerRow[];
  floors_period?: ReportFloorRow[];
  pdf_href?: string;
}

/* ── language dictionary ──────────────────────────────────────────────────── */
const STR = {
  ko: {
    kindName: { daily: '일일 운영 보고서', weekly: '주간 운영 보고서', monthly: '월간 운영 보고서' },
    summaryHead: { daily: '오늘의 요약', weekly: '주간 요약', monthly: '월간 요약' },
    sheetKind: { daily: '일일 요약', weekly: '주간 요약', monthly: '월간 요약' },
    badge: '관리사무소 · 본사 제출용',
    refLabel: '기준',
    weekWord: '주간',
    monthWord: '월간',
    generated: '생성',
    cars: '총 차량', done: '완료', remaining: '남음', avgTime: '평균 작업시간', hours: '작업시간', days: '영업일', issues: '문제', issueRate: '문제율(%)',
    avgPerCar: '평균(분/대)',
    workerKpi: '작업자 KPI',
    name: '이름', role: '역할', doneCol: '완료', skipped: '건너뜀', cantFind: '못찾음',
    manager: '팀장', worker: '작업자',
    floorPerf: '층별 실적', floor: '층', totalCars: '총 차량',
    attendancePayroll: '출석 및 급여 공제', attendanceSummary: '기간 출석',
    present: '출근', sick: '병가', absent: '결근', notRecorded: '미기록',
    monthlyPay: '월 급여', dailyPay: '일 급여', deduction: '공제액', net: '실지급',
    payrollNote: (m: string, d: string) => `월 급여 ${m} · 일 급여 ${d} (병가·결근 1일 = 일 급여 공제)`,
    todayAttendance: '오늘 출석', status: '상태',
    vehicles: '차량 목록', pillar: '기둥', plate: '번호', model: '차종', workerCol: '작업자', durationMin: '소요(분)',
    dailyPerf: '일별 실적', weeklyPerf: '주별 실적',
    date: '날짜', weekday: '요일', weekRange: '기간', total: '합계', attendCols: '출석',
    footer: 'NightOps 자동 생성 보고서 · 관리사무소 / 본사 제출용',
    back: '← 뒤로', download: 'PDF 다운로드', print: '인쇄',
    moreRows: (n: number) => `외 ${n}대`,
    weekdays: ['일', '월', '화', '수', '목', '금', '토'],
    noData: '데이터가 없습니다',
    salarySuffix: '원', daySuffix: '일', carSuffix: '대', minSuffix: '분',
    statuses: { done: '완료', queued: '대기', in_progress: '작업중', skipped: '건너뜀', issue: '문제', cant_find: '못찾음', present: '출근', sick: '병가', absent: '결근', none: '미기록' } as Record<string, string>,
  },
  uz: {
    kindName: { daily: 'Kunlik operatsion hisobot', weekly: 'Haftalik operatsion hisobot', monthly: 'Oylik operatsion hisobot' },
    summaryHead: { daily: 'Bugungi xulosa', weekly: 'Haftalik xulosa', monthly: 'Oylik xulosa' },
    sheetKind: { daily: 'Kunlik xulosa', weekly: 'Haftalik xulosa', monthly: 'Oylik xulosa' },
    badge: 'Boshqaruv idorasi · bosh ofis uchun',
    refLabel: 'Davr',
    weekWord: 'Haftalik',
    monthWord: 'Oylik',
    generated: 'Yaratilgan',
    cars: 'Jami mashina', done: 'Bajarildi', remaining: 'Qoldi', avgTime: 'O‘rtacha ish vaqti', hours: 'Ish soati', days: 'Ish kuni', issues: 'Muammo', issueRate: 'Muammo (%)',
    avgPerCar: 'O‘rtacha (daq/mashina)',
    workerKpi: 'Ishchilar KPI',
    name: 'Ism', role: 'Rol', doneCol: 'Bajarildi', skipped: 'O‘tkazildi', cantFind: 'Topilmadi',
    manager: 'Menejer', worker: 'Ishchi',
    floorPerf: 'Qavatlar bo‘yicha', floor: 'Qavat', totalCars: 'Jami mashina',
    attendancePayroll: 'Davomat va ish haqi', attendanceSummary: 'Davr davomati',
    present: 'Keldi', sick: 'Kasal', absent: 'Kelmadi', notRecorded: 'Yozilmagan',
    monthlyPay: 'Oylik maosh', dailyPay: 'Kunlik maosh', deduction: 'Ushlab qolinish', net: 'Qo‘lga tegadigan',
    payrollNote: (m: string, d: string) => `Oylik maosh ${m} · Kunlik maosh ${d} (kasal yoki kelmagan 1 kun = kunlik maosh ushlanadi)`,
    todayAttendance: 'Bugungi davomat', status: 'Holat',
    vehicles: 'Mashinalar ro‘yxati', pillar: 'Ustun', plate: 'Raqam', model: 'Model', workerCol: 'Ishchi', durationMin: 'Vaqt (daq)',
    dailyPerf: 'Kunlik natijalar', weeklyPerf: 'Haftalik natijalar',
    date: 'Sana', weekday: 'Hafta kuni', weekRange: 'Davr', total: 'Jami', attendCols: 'Davomat',
    footer: 'NightOps avtomatik hisoboti · boshqaruv idorasi / bosh ofis uchun',
    back: '← Orqaga', download: 'PDF yuklab olish', print: 'Chop etish',
    moreRows: (n: number) => `yana ${n} ta`,
    weekdays: ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'],
    noData: 'Ma’lumot yo‘q',
    salarySuffix: 'won', daySuffix: 'kun', carSuffix: 'ta', minSuffix: 'daq',
    statuses: { done: 'Bajarildi', queued: 'Kutmoqda', in_progress: 'Bajarilmoqda', skipped: 'O‘tkazildi', issue: 'Muammo', cant_find: 'Topilmadi', present: 'Keldi', sick: 'Kasal', absent: 'Kelmadi', none: 'Yozilmagan' } as Record<string, string>,
  },
};

const langOf = (b: ReportBundle): ReportLang => (b.lang === 'uz' ? 'uz' : 'ko');
const dictOf = (b: ReportBundle) => STR[langOf(b)];

/* ── shared formatting / derivation (falls back to legacy fields for old bundles) ── */
const minStr = (sec: number | null | undefined): string => (sec && sec > 0 ? (sec / 60).toFixed(1) : '—');
const addISODays = (iso: string, n: number): string => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const wonPlain = (n: number, lang: ReportLang): string => (lang === 'ko' ? `${Math.round(n).toLocaleString('ko-KR')}원` : `${Math.round(n).toLocaleString('en-US').replace(/,/g, ' ')} won`);
const weekdayIdx = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay();
const weekdayName = (iso: string, lang: ReportLang) => STR[lang].weekdays[weekdayIdx(iso)];
const genStamp = (ms: number): string => `${new Date(ms + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')} KST`;
const baseName = (b: ReportBundle): string => (langOf(b) === 'ko' && b.company_name_ko ? b.company_name_ko : b.company_name) || '';
const reportPeriodText = (b: ReportBundle): string => {
  if (b.kind === 'daily') return b.date;
  if (b.kind === 'weekly') return `${b.date} ~ ${addISODays(b.date, 6)}`;
  return b.month;
};

function summaryOf(b: ReportBundle): ReportSummary {
  if (b.summary) return b.summary;
  const cars = b.jobs.length;
  const done = b.workers_today.reduce((a, w) => a + w.done, 0);
  const durs = b.jobs.map((j) => j.duration_sec || 0).filter((x) => x > 0);
  const avg = durs.length ? Math.round(durs.reduce((a, x) => a + x, 0) / durs.length) : null;
  const hours = Number((durs.reduce((a, x) => a + x, 0) / 3600).toFixed(1));
  const issues = b.jobs.filter((j) => j.status === 'issue').length;
  const days = b.month_totals?.days || Math.max(1, (b.month_days || []).length);
  return { cars, done, remaining: Math.max(0, cars - done), avg_sec: avg, hours, issues, days };
}

const workersOf = (b: ReportBundle): ReportWorkerRow[] => b.workers_period ?? (b.kind === 'daily' ? b.workers_today : b.workers_month);
const floorsOf = (b: ReportBundle): ReportFloorRow[] => b.floors_period ?? (b.kind === 'daily' ? b.floors_today : b.floors_month);
const dailyOf = (b: ReportBundle): ReportDayRow[] => b.daily_breakdown ?? b.month_days ?? [];
const weeklyOf = (b: ReportBundle): ReportWeekRow[] => b.weekly_breakdown ?? [];
const attSummaryOf = (b: ReportBundle): ReportAttendanceSummary[] => b.attendance_summary ?? b.payroll.map((p) => ({ session_id: p.session_id, name: p.name, present_days: p.present_days, sick_days: p.sick_days, absent_days: p.absent_days, recorded_days: p.present_days + p.sick_days + p.absent_days }));

function payrollLine(b: ReportBundle): string {
  const t = dictOf(b);
  const p = b.payroll_settings;
  return t.payrollNote(wonPlain(p.monthly_rate, langOf(b)), wonPlain(p.daily_rate, langOf(b)));
}

/* ── XLSX ─────────────────────────────────────────────────────────────────── */
export function reportXlsx(b: ReportBundle): Uint8Array {
  const lang = langOf(b);
  const t = STR[lang];
  const kindLabel = t.kindName[b.kind];
  const period = reportPeriodText(b);
  const s = summaryOf(b);
  const workers = workersOf(b);
  const floors = floorsOf(b);
  const daily = dailyOf(b);
  const weekly = weeklyOf(b);
  const attSum = attSummaryOf(b);
  const usedWon = (n: number) => wonPlain(n, lang);

  const summaryRows: XlsxCell[][] = [
    [`NightOps ${kindLabel}`],
    [lang === 'ko' ? '회사' : 'Kompaniya', baseName(b) || b.company_name],
    [lang === 'ko' ? '건물' : 'Bino', b.building_name],
    [lang === 'ko' ? '기간' : 'Davr', period],
    [t.generated, genStamp(b.generated_at)],
    [],
    [`${t.summaryHead[b.kind]} (${period})`],
    [t.cars, s.cars], [t.done, s.done], [t.remaining, s.remaining],
    [t.avgPerCar, minStr(s.avg_sec)], [t.hours, s.hours], [t.issues, s.issues], [t.days, s.days],
  ];
  if (b.holiday_note) summaryRows.push([lang === 'ko' ? '휴무 안내' : 'Dam olish eslatmasi', b.holiday_note]);
  summaryRows.push([], [lang === 'ko' ? '인건비 설정' : 'Ish haqi sozlamalari', payrollLine(b)]);

  const jobRows: XlsxCell[][] = [
    [t.floor, t.pillar, t.plate, t.model, lang === 'ko' ? '태그' : 'Teglar', t.status, t.workerCol, lang === 'ko' ? '시작' : 'Boshlandi', lang === 'ko' ? '완료 시각' : 'Tugadi', t.durationMin],
    ...b.jobs.map((j) => [
      j.floor_code, j.pillar_code, j.plate || '', j.model || '', j.tags.join(', '), t.statuses[j.status] || j.status,
      j.worker || '—',
      j.started_at ? new Date(j.started_at).toISOString().slice(11, 16) : '',
      j.done_at ? new Date(j.done_at).toISOString().slice(11, 16) : '',
      j.duration_sec ? Number((j.duration_sec / 60).toFixed(1)) : '',
    ]),
  ];

  const floorTable: XlsxCell[][] = [
    [t.floor, t.totalCars, t.done, t.remaining, t.avgPerCar],
    ...floors.map((f) => [f.floor, f.total, f.done, f.remaining, f.avg_sec ? Number((f.avg_sec / 60).toFixed(1)) : '']),
  ];

  const workerTable: XlsxCell[][] = [
    [t.name, t.role, t.doneCol, lang === 'ko' ? '배정 차량' : 'Berilgan mashina', t.avgPerCar, t.skipped, t.issues, t.cantFind, t.issueRate],
    ...workers.map((w) => [
      w.name, w.role === 'manager' ? t.manager : t.worker, w.done, w.total,
      w.avg_sec ? Number((w.avg_sec / 60).toFixed(1)) : '', w.skipped, w.issues, w.cant_find,
      Number(w.issue_rate.toFixed(1)),
    ]),
  ];

  const dailyTable: XlsxCell[][] = [
    [t.date, t.weekday, t.totalCars, t.done, t.issues, t.avgPerCar, t.hours, t.present, t.sick, t.absent],
    ...daily.map((d) => [d.date, weekdayName(d.date, lang), d.total, d.done, d.issues ?? '', d.avg_sec ? Number((d.avg_sec / 60).toFixed(1)) : '', Number(d.hours.toFixed(1)), d.present ?? '', d.sick ?? '', d.absent ?? '']),
    [t.total, '', s.cars, s.done, s.issues, s.avg_sec ? Number((s.avg_sec / 60).toFixed(1)) : '', Number(s.hours.toFixed(1)), '', '', ''],
  ];

  const weeklyTable: XlsxCell[][] = [
    [t.weekRange, t.days, t.totalCars, t.done, t.issues, t.avgPerCar, t.hours],
    ...weekly.map((w) => [`${w.week_start} ~ ${w.week_end}`, w.days, w.total, w.done, w.issues ?? '', w.avg_sec ? Number((w.avg_sec / 60).toFixed(1)) : '', Number(w.hours.toFixed(1))]),
  ];

  const attendanceRows: XlsxCell[][] = [
    [t.attendanceSummary, '', '', '', '', ''],
    [t.name, t.present, t.sick, t.absent, '', ''],
    ...attSum.map((a) => [a.name, a.present_days, a.sick_days, a.absent_days, '', '']),
    [],
    [`${b.month} ${lang === 'ko' ? '출석 기록' : 'davomat yozuvlari'}`],
    [t.date, t.name, t.status, lang === 'ko' ? '메모' : 'Izoh'],
    ...b.attendance_month.map((a) => [a.date, a.name, t.statuses[a.status] || a.status, a.note || '']),
  ];

  const payrollRowsX: XlsxCell[][] = [
    [`${t.attendancePayroll} (${b.month})`, '', '', '', '', '', '', ''],
    [t.name, `${t.monthlyPay}`, `${t.dailyPay}`, t.present, t.sick, t.absent, t.deduction, t.net],
    ...b.payroll.map((p) => [p.name, usedWon(p.monthly_rate), usedWon(p.daily_rate), p.present_days, p.sick_days, p.absent_days, usedWon(p.deduction), usedWon(p.net)]),
    [],
    [lang === 'ko' ? '설정' : 'Sozlama', b.payroll_settings.monthly_rate, b.payroll_settings.daily_rate],
  ];

  const sheets: XlsxSheet[] = [
    { name: t.sheetKind[b.kind], rows: summaryRows, headerRows: [0, 6], colWidths: [26, 24, 16, 16, 14] },
  ];
  if (b.kind !== 'daily' && daily.length) sheets.push({ name: t.dailyPerf, rows: dailyTable, headerRows: [0], colWidths: [14, 8, 10, 10, 8, 14, 10, 8, 8, 8] });
  if (b.kind === 'monthly' && weekly.length) sheets.push({ name: t.weeklyPerf, rows: weeklyTable, headerRows: [0], colWidths: [24, 8, 10, 10, 8, 14, 10] });
  sheets.push(
    { name: t.workerKpi, rows: workerTable, headerRows: [0], colWidths: [16, 10, 12, 14, 14, 10, 10, 10, 12] },
    { name: t.floorPerf, rows: floorTable, headerRows: [0], colWidths: [10, 12, 10, 10, 14] },
    { name: t.vehicles, rows: jobRows, headerRows: [0], colWidths: [8, 8, 14, 16, 22, 12, 12, 10, 10, 10] },
    { name: t.attendanceSummary, rows: attendanceRows, headerRows: [0, 1, 6], colWidths: [14, 12, 12, 12, 12, 12] },
    { name: t.attendancePayroll, rows: payrollRowsX, headerRows: [0, 1], colWidths: [16, 16, 16, 10, 10, 10, 14, 14] },
  );
  return buildXlsx(sheets);
}

/* ── HWPX (Hancom Hangul) ─────────────────────────────────────────────────── */
export function reportHwpx(b: ReportBundle): Uint8Array {
  const lang = langOf(b);
  const t = STR[lang];
  const kindLabel = t.kindName[b.kind];
  const period = reportPeriodText(b);
  const s = summaryOf(b);
  const workers = workersOf(b);
  const floors = floorsOf(b);
  const daily = dailyOf(b);
  const weekly = weeklyOf(b);
  const attSum = attSummaryOf(b);
  const won = (n: number) => wonPlain(n, lang);
  const avg = (x: number | null | undefined) => (x ? `${minStr(x)}${lang === 'ko' ? '분/대' : ' daq/mashina'}` : '—');

  const blocks: HwpxBlock[] = [
    { type: 'title', text: `NightOps ${kindLabel} — ${period}` },
    { type: 'paragraph', text: `${lang === 'ko' ? '회사' : 'Kompaniya'}: ${baseName(b) || b.company_name}   |   ${lang === 'ko' ? '건물' : 'Bino'}: ${b.building_name}` },
    { type: 'paragraph', text: `${t.generated}: ${genStamp(b.generated_at)}` },
  ];
  if (b.holiday_note) blocks.push({ type: 'paragraph', text: `※ ${b.holiday_note}` });

  blocks.push({ type: 'heading', text: `1. ${t.summaryHead[b.kind]}` });
  blocks.push({
    type: 'table',
    rows: [
      [lang === 'ko' ? '항목' : 'Band', lang === 'ko' ? '값' : 'Qiymat'],
      [t.cars, `${s.cars}${lang === 'ko' ? '대' : ''}`],
      [t.done, `${s.done}${lang === 'ko' ? '대' : ''}`],
      [t.remaining, `${s.remaining}${lang === 'ko' ? '대' : ''}`],
      [t.avgPerCar, avg(s.avg_sec)],
      [t.hours, `${s.hours.toFixed(1)}${lang === 'ko' ? '시간' : ' soat'}`],
      [t.issues, String(s.issues)],
      [t.days, String(s.days)],
    ],
  });

  let section = 2;
  if (b.kind !== 'daily' && daily.length) {
    blocks.push({ type: 'heading', text: `${section++}. ${t.dailyPerf}` });
    blocks.push({
      type: 'table',
      rows: [
        [t.date, t.weekday, t.totalCars, t.done, t.issues, t.avgPerCar, t.hours, t.present, t.sick, t.absent],
        ...daily.map((d) => [d.date, weekdayName(d.date, lang), String(d.total), String(d.done), String(d.issues ?? 0), d.avg_sec ? minStr(d.avg_sec) : '—', d.hours.toFixed(1), String(d.present ?? 0), String(d.sick ?? 0), String(d.absent ?? 0)]),
        [t.total, '', String(s.cars), String(s.done), String(s.issues), s.avg_sec ? minStr(s.avg_sec) : '—', s.hours.toFixed(1), '', '', ''],
      ],
    });
  }
  if (b.kind === 'monthly' && weekly.length) {
    blocks.push({ type: 'heading', text: `${section++}. ${t.weeklyPerf}` });
    blocks.push({
      type: 'table',
      rows: [
        [t.weekRange, t.days, t.totalCars, t.done, t.issues, t.avgPerCar, t.hours],
        ...weekly.map((w) => [`${w.week_start} ~ ${w.week_end}`, String(w.days), String(w.total), String(w.done), String(w.issues ?? 0), w.avg_sec ? minStr(w.avg_sec) : '—', w.hours.toFixed(1)]),
      ],
    });
  }

  blocks.push({ type: 'heading', text: `${section++}. ${t.workerKpi}` });
  blocks.push({
    type: 'table',
    rows: [
      [t.name, t.role, t.doneCol, t.avgPerCar, t.issues, t.issueRate],
      ...workers.map((w) => [w.name, w.role === 'manager' ? t.manager : t.worker, `${w.done}/${w.total}`, w.avg_sec ? minStr(w.avg_sec) : '—', String(w.issues), w.issue_rate.toFixed(1)]),
    ],
  });

  blocks.push({ type: 'heading', text: `${section++}. ${t.floorPerf}` });
  blocks.push({
    type: 'table',
    rows: [
      [t.floor, t.totalCars, t.done, t.remaining, t.avgPerCar],
      ...floors.map((f) => [f.floor, String(f.total), String(f.done), String(f.remaining), f.avg_sec ? minStr(f.avg_sec) : '—']),
    ],
  });

  blocks.push({ type: 'heading', text: `${section++}. ${t.attendancePayroll} (${b.month})` });
  blocks.push({ type: 'paragraph', text: payrollLine(b) });
  if (b.kind !== 'daily' && attSum.length) {
    blocks.push({
      type: 'table',
      rows: [
        [t.attendanceSummary, t.present, t.sick, t.absent],
        ...attSum.map((a) => [a.name, `${a.present_days}${lang === 'ko' ? '일' : ''}`, `${a.sick_days}${lang === 'ko' ? '일' : ''}`, `${a.absent_days}${lang === 'ko' ? '일' : ''}`]),
      ],
    });
  }
  blocks.push({
    type: 'table',
    rows: [
      [t.name, t.monthlyPay, t.dailyPay, t.present, t.sick, t.absent, t.deduction, t.net],
      ...b.payroll.map((p) => [
        p.name, won(p.monthly_rate), won(p.daily_rate), `${p.present_days}${lang === 'ko' ? '일' : ''}`, `${p.sick_days}${lang === 'ko' ? '일' : ''}`, `${p.absent_days}${lang === 'ko' ? '일' : ''}`,
        won(p.deduction), won(p.net),
      ]),
    ],
  });
  if (b.attendance_today.length) {
    blocks.push({
      type: 'table',
      rows: [
        [t.todayAttendance, t.status],
        ...b.attendance_today.map((a) => [a.name, t.statuses[a.status] || a.status]),
      ],
    });
  }

  blocks.push({ type: 'heading', text: `${section++}. ${t.vehicles} (${b.jobs.length})` });
  blocks.push({
    type: 'table',
    rows: [
      [t.floor, t.pillar, t.plate, t.model, t.status, t.workerCol, t.durationMin],
      ...b.jobs.slice(0, 60).map((j) => [
        j.floor_code, j.pillar_code, j.plate || '—', j.model || '—',
        t.statuses[j.status] || j.status, j.worker || '—', j.duration_sec ? (j.duration_sec / 60).toFixed(1) : '—',
      ]),
    ],
  });

  blocks.push({ type: 'paragraph', text: `— ${t.footer} —` });
  return buildHwpx({ title: `NightOps ${kindLabel} ${period}`, blocks });
}

/* ── HTML (printable page + Download PDF / Print / Back) ──────────────────── */
function hEsc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function reportHtml(b: ReportBundle): string {
  const lang = langOf(b);
  const t = STR[lang];
  const s = summaryOf(b);
  const workers = workersOf(b);
  const floors = floorsOf(b);
  const daily = dailyOf(b);
  const weekly = weeklyOf(b);
  const attSum = attSummaryOf(b);
  const kindLabel = t.kindName[b.kind];
  const period = reportPeriodText(b);
  const row = (cells: Array<string | number>, tag = 'td', cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${cells.map((c) => `<${tag}>${hEsc(c)}</${tag}>`).join('')}</tr>`;
  const won = (n: number) => wonPlain(n, lang);
  const pdfHref = b.pdf_href || '#';
  const dayUnit = lang === 'ko' ? '일' : ' kun';

  const dailyTable = b.kind !== 'daily' && daily.length ? `
  <h2>${hEsc(t.dailyPerf)}</h2>
  <table data-testid="report-daily-breakdown"><thead>${row([t.date, t.weekday, t.cars, t.done, t.issues, t.avgPerCar, t.hours, t.present, t.sick, t.absent], 'th')}</thead><tbody>
  ${daily.map((d) => row([d.date, weekdayName(d.date, lang), d.total, d.done, d.issues ?? 0, d.avg_sec ? minStr(d.avg_sec) : '—', d.hours.toFixed(1), d.present ?? 0, d.sick ?? 0, d.absent ?? 0])).join('')}
  ${row([t.total, '', s.cars, s.done, s.issues, s.avg_sec ? minStr(s.avg_sec) : '—', s.hours.toFixed(1), '', '', ''], 'td', 'total')}
  </tbody></table>` : '';

  const weeklyTable = b.kind === 'monthly' && weekly.length ? `
  <h2>${hEsc(t.weeklyPerf)}</h2>
  <table data-testid="report-weekly-breakdown"><thead>${row([t.weekRange, t.days, t.cars, t.done, t.issues, t.avgPerCar, t.hours], 'th')}</thead><tbody>
  ${weekly.map((w) => row([`${w.week_start} ~ ${w.week_end}`, w.days, w.total, w.done, w.issues ?? 0, w.avg_sec ? minStr(w.avg_sec) : '—', w.hours.toFixed(1)])).join('')}
  ${row([t.total, s.days, s.cars, s.done, s.issues, s.avg_sec ? minStr(s.avg_sec) : '—', s.hours.toFixed(1)], 'td', 'total')}
  </tbody></table>` : '';

  const attSummaryTable = b.kind !== 'daily' && attSum.length ? `
  <table data-testid="report-attendance-summary"><thead>${row([t.name, t.present, t.sick, t.absent], 'th')}</thead><tbody>
  ${attSum.map((a) => row([a.name, `${a.present_days}${dayUnit}`, `${a.sick_days}${dayUnit}`, `${a.absent_days}${dayUnit}`])).join('')}
  </tbody></table>` : '';

  const jobsShown = b.jobs.slice(0, 120);
  const jobsMore = b.jobs.length - jobsShown.length;

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>NightOps ${hEsc(kindLabel)} ${hEsc(period)}</title>
<style>
  :root { --ink:#0f172a; --muted:#5b6779; --line:#d6dee8; --mint:#0a8f66; --bg:#f4f7fa; }
  * { box-sizing:border-box; } body { margin:0; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif; font-size:12px; line-height:1.5; }
  .page { max-width:820px; margin:14px auto 24px; background:#fff; border-radius:16px; padding:28px 32px; box-shadow:0 12px 32px -18px rgba(15,23,42,.35); }
  header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; border-bottom:2px solid var(--ink); padding-bottom:14px; margin-bottom:14px; }
  h1 { font-size:22px; margin:0; letter-spacing:-.02em; } h2 { font-size:13px; margin:20px 0 8px; padding-left:8px; border-left:4px solid var(--mint); }
  .meta { color:var(--muted); font-size:11px; margin-top:4px; } .badge { background:#e6faf3; color:var(--mint); font-weight:800; padding:4px 10px; border-radius:999px; font-size:11px; white-space:nowrap; }
  .cards { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:12px 0; }
  .card { border:1px solid var(--line); border-radius:12px; padding:10px 12px; } .card b { display:block; font-size:18px; } .card span { color:var(--muted); font-size:10.5px; }
  .tw { overflow-x:auto; } table { width:100%; border-collapse:collapse; margin:6px 0 12px; font-size:11px; }
  th, td { border:1px solid var(--line); padding:5px 7px; text-align:left; vertical-align:top; white-space:nowrap; } th { background:#eef6f3; font-weight:800; }
  tr.total td { font-weight:800; background:#eef6f3; }
  .note { background:#fff7e6; border:1px solid #f2d59b; border-radius:10px; padding:8px 12px; font-weight:700; margin:10px 0; }
  footer { margin-top:18px; color:var(--muted); font-size:10.5px; text-align:center; }
  .toolbar { max-width:820px; margin:12px auto 0; display:flex; justify-content:flex-end; align-items:center; gap:8px; padding:0 8px; flex-wrap:wrap; }
  .toolbar .btn { display:inline-flex; align-items:center; justify-content:center; min-height:44px; padding:0 16px; border-radius:999px; border:1px solid var(--line); background:#fff; color:var(--ink); font-weight:800; font-size:13px; text-decoration:none; cursor:pointer; }
  .toolbar .btn.primary { background:var(--mint); border-color:var(--mint); color:#fff; }
  .toolbar .spacer { flex:1; }
  @media (max-width:640px) { .page { margin:0; border-radius:0; padding:18px 14px; } header { flex-wrap:wrap; gap:8px; } header > div { flex:1 1 100%; min-width:0; } header .badge { align-self:flex-start; } h1 { font-size:20px; } .cards { grid-template-columns:repeat(2,1fr); } .toolbar { padding:0 12px; justify-content:flex-start; } .toolbar .spacer { display:none; } }
  @media (max-width:360px) { .cards { grid-template-columns:1fr; } }
  @media print { body { background:#fff; } .page { box-shadow:none; margin:0; max-width:none; padding:14mm 12mm; border-radius:0; } .toolbar { display:none; } h2 { break-after:avoid; } tr { break-inside:avoid; } th, td { white-space:normal; } }
</style></head><body>
<div class="toolbar" data-testid="report-toolbar">
  <a class="btn" data-testid="report-back" href="/" onclick="if (history.length > 1 && document.referrer) { history.back(); return false; }">${hEsc(t.back)}</a>
  <span class="spacer"></span>
  <a class="btn primary" data-testid="report-download-pdf" href="${hEsc(pdfHref)}" download>${hEsc(t.download)}</a>
  <button type="button" class="btn" data-testid="report-print" onclick="window.print()">${hEsc(t.print)}</button>
</div>
<div class="page">
  <header>
    <div><h1>NightOps ${hEsc(kindLabel)}</h1><div class="meta">${hEsc(baseName(b) || b.company_name)} · ${hEsc(b.building_name)} · ${hEsc(t.refLabel)} ${hEsc(period)}</div><div class="meta">${hEsc(t.generated)}: ${hEsc(genStamp(b.generated_at))}</div></div>
    <span class="badge">${hEsc(t.badge)}</span>
  </header>
  ${b.holiday_note ? `<div class="note">※ ${hEsc(b.holiday_note)}</div>` : ''}
  <h2>${hEsc(t.summaryHead[b.kind])}</h2>
  <div class="cards" data-testid="report-summary-cards">
    <div class="card"><span>${hEsc(t.cars)}</span><b data-testid="report-sum-cars">${s.cars}${lang === 'ko' ? '대' : ''}</b></div>
    <div class="card"><span>${hEsc(t.done)}</span><b data-testid="report-sum-done">${s.done}${lang === 'ko' ? '대' : ''}</b></div>
    <div class="card"><span>${hEsc(t.remaining)}</span><b data-testid="report-sum-remaining">${s.remaining}${lang === 'ko' ? '대' : ''}</b></div>
    <div class="card"><span>${hEsc(t.avgTime)}</span><b data-testid="report-sum-avg">${s.avg_sec ? minStr(s.avg_sec) : '—'}${lang === 'ko' ? '분' : ' daq'}</b></div>
  </div>
  ${dailyTable}
  ${weeklyTable}
  <h2>${hEsc(t.workerKpi)}</h2>
  <div class="tw"><table data-testid="report-worker-kpi"><thead>${row([t.name, t.role, t.doneCol, t.avgPerCar, t.issues, t.issueRate], 'th')}</thead><tbody>
  ${workers.map((w) => row([w.name, w.role === 'manager' ? t.manager : t.worker, `${w.done}/${w.total}`, w.avg_sec ? minStr(w.avg_sec) : '—', w.issues, w.issue_rate.toFixed(1)])).join('')}
  </tbody></table></div>
  <h2>${hEsc(t.floorPerf)}</h2>
  <div class="tw"><table data-testid="report-floor-table"><thead>${row([t.floor, t.totalCars, t.done, t.remaining, t.avgPerCar], 'th')}</thead><tbody>
  ${floors.map((f) => row([f.floor, f.total, f.done, f.remaining, f.avg_sec ? minStr(f.avg_sec) : '—'])).join('')}
  </tbody></table></div>
  <h2>${hEsc(t.attendancePayroll)} (${hEsc(b.month)})</h2>
  <div class="meta">${hEsc(payrollLine(b))}</div>
  ${b.kind !== 'daily' && attSum.length ? `<h2>${hEsc(t.attendanceSummary)} (${hEsc(period)})</h2>` : ''}
  ${attSummaryTable}
  <h2>${hEsc(lang === 'ko' ? '급여 공제 계산' : 'Ish haqi ushlanishi')} (${hEsc(b.month)})</h2>
  <div class="tw"><table data-testid="report-payroll-table"><thead>${row([t.name, t.monthlyPay, t.dailyPay, t.present, t.sick, t.absent, t.deduction, t.net], 'th')}</thead><tbody>
  ${b.payroll.map((p) => row([p.name, won(p.monthly_rate), won(p.daily_rate), `${p.present_days}${dayUnit}`, `${p.sick_days}${dayUnit}`, `${p.absent_days}${dayUnit}`, won(p.deduction), won(p.net)])).join('')}
  </tbody></table></div>
  <h2>${hEsc(t.vehicles)} (${b.jobs.length})</h2>
  <div class="tw"><table data-testid="report-jobs-table"><thead>${row([t.floor, t.pillar, t.plate, t.model, t.status, t.workerCol, t.durationMin], 'th')}</thead><tbody>
  ${jobsShown.map((j) => row([j.floor_code, j.pillar_code, j.plate || '—', j.model || '—', t.statuses[j.status] || j.status, j.worker || '—', j.duration_sec ? (j.duration_sec / 60).toFixed(1) : '—'])).join('')}
  </tbody></table></div>
  ${jobsMore > 0 ? `<div class="meta">${hEsc(t.moreRows(jobsMore))}</div>` : ''}
  <footer>${hEsc(t.footer)} · ${hEsc(genStamp(b.generated_at))}</footer>
</div>
<script>if (location.search.includes('autoprint=1')) { window.addEventListener('load', function(){ setTimeout(function(){ try { window.print(); } catch(e){} }, 500); }); }</script>
</body></html>`;
}

/* ── Real PDF (.pdf, application/pdf, downloadable on iOS/Android/desktop) ──── */
export async function reportPdf(b: ReportBundle): Promise<Uint8Array> {
  const lang = langOf(b);
  const t = STR[lang];
  const s = summaryOf(b);
  const workers = workersOf(b);
  const floors = floorsOf(b);
  const daily = dailyOf(b);
  const weekly = weeklyOf(b);
  const attSum = attSummaryOf(b);
  const kindLabel = t.kindName[b.kind];
  const period = reportPeriodText(b);
  const won = (n: number) => wonPlain(n, lang);
  const dayUnit = lang === 'ko' ? '일' : ' kun';
  const carUnit = lang === 'ko' ? '대' : '';
  const minUnit = lang === 'ko' ? '분' : ' daq';

  const doc = new PdfDoc(t.footer, `${kindLabel} ${period}`);
  doc.header({
    title: `NightOps ${kindLabel}`,
    meta: `${baseName(b) || b.company_name} · ${b.building_name} · ${t.refLabel} ${period}`,
    badge: t.badge,
    generated: `${t.generated}: ${genStamp(b.generated_at)}`,
    note: b.holiday_note,
  });

  doc.section(t.summaryHead[b.kind]);
  doc.cards([
    { label: t.cars, value: `${s.cars}${carUnit}` },
    { label: t.done, value: `${s.done}${carUnit}` },
    { label: t.remaining, value: `${s.remaining}${carUnit}` },
    { label: t.avgTime, value: `${s.avg_sec ? minStr(s.avg_sec) : '—'}${minUnit}` },
  ]);

  const cell = (text: string | number, align?: PdfCell['align']): PdfCell => ({ text: String(text), align });
  const num = (text: string | number): PdfCell => ({ text: String(text), align: 'right' });

  if (b.kind !== 'daily' && daily.length) {
    doc.section(t.dailyPerf);
    doc.table({
      widths: [1.3, 0.8, 0.8, 0.8, 0.8, 1.35, 0.85, 0.7, 0.66, 0.85],
      header: [t.date, t.weekday, t.cars, t.done, t.issues, t.avgPerCar, t.hours, t.present, t.sick, t.absent],
      rightCols: [2, 3, 4, 5, 6, 7, 8, 9],
      zebra: true,
      rows: [
        ...daily.map((d) => [cell(d.date), cell(weekdayName(d.date, lang)), num(d.total), num(d.done), num(d.issues ?? 0), num(d.avg_sec ? minStr(d.avg_sec) : '—'), num(d.hours.toFixed(1)), num(d.present ?? 0), num(d.sick ?? 0), num(d.absent ?? 0)]),
        [cell(t.total), cell(''), num(s.cars), num(s.done), num(s.issues), num(s.avg_sec ? minStr(s.avg_sec) : '—'), num(s.hours.toFixed(1)), cell(''), cell(''), cell('')],
      ],
      boldRows: [daily.length],
    });
  }

  if (b.kind === 'monthly' && weekly.length) {
    doc.section(t.weeklyPerf);
    doc.table({
      widths: [2.0, 0.8, 0.9, 0.9, 0.85, 1.2, 1.0],
      header: [t.weekRange, t.days, t.cars, t.done, t.issues, t.avgPerCar, t.hours],
      rightCols: [1, 2, 3, 4, 5, 6],
      zebra: true,
      rows: [
        ...weekly.map((w) => [cell(`${w.week_start} ~ ${w.week_end}`), num(w.days), num(w.total), num(w.done), num(w.issues ?? 0), num(w.avg_sec ? minStr(w.avg_sec) : '—'), num(w.hours.toFixed(1))]),
        [cell(t.total), num(s.days), num(s.cars), num(s.done), num(s.issues), num(s.avg_sec ? minStr(s.avg_sec) : '—'), num(s.hours.toFixed(1))],
      ],
      boldRows: [weekly.length],
    });
  }

  doc.section(t.workerKpi);
  doc.table({
    widths: [1.6, 0.9, 0.8, 0.8, 1.1, 0.8, 0.9],
    header: [t.name, t.role, t.doneCol, lang === 'ko' ? '배정' : 'Berilgan', t.avgPerCar, t.issues, t.issueRate],
    rightCols: [2, 3, 4, 5, 6],
    zebra: true,
    rows: workers.map((w) => [cell(w.name), cell(w.role === 'manager' ? t.manager : t.worker), num(w.done), num(w.total), num(w.avg_sec ? minStr(w.avg_sec) : '—'), num(w.issues), num(w.issue_rate.toFixed(1))]),
  });

  doc.section(t.floorPerf);
  doc.table({
    widths: [1.0, 1.0, 1.0, 1.0, 1.2],
    header: [t.floor, t.totalCars, t.done, t.remaining, t.avgPerCar],
    rightCols: [1, 2, 3, 4],
    zebra: true,
    rows: floors.map((f) => [cell(f.floor), num(f.total), num(f.done), num(f.remaining), num(f.avg_sec ? minStr(f.avg_sec) : '—')]),
  });

  doc.section(`${t.attendancePayroll} (${b.month})`);
  doc.paragraph(payrollLine(b));
  if (b.kind !== 'daily' && attSum.length) {
    doc.section(`${t.attendanceSummary} (${period})`);
    doc.table({
      widths: [2.0, 1.0, 1.0, 1.0],
      header: [t.name, t.present, t.sick, t.absent],
      rightCols: [1, 2, 3],
      zebra: true,
      rows: attSum.map((a) => [cell(a.name), num(`${a.present_days}${dayUnit}`), num(`${a.sick_days}${dayUnit}`), num(`${a.absent_days}${dayUnit}`)]),
    });
  }
  doc.table({
    widths: [1.4, 1.1, 1.1, 0.75, 0.75, 0.75, 1.1, 1.15],
    header: [t.name, t.monthlyPay, t.dailyPay, t.present, t.sick, t.absent, t.deduction, t.net],
    rightCols: [1, 2, 3, 4, 5, 6, 7],
    zebra: true,
    rows: b.payroll.map((p) => [cell(p.name), num(won(p.monthly_rate)), num(won(p.daily_rate)), num(`${p.present_days}${dayUnit}`), num(`${p.sick_days}${dayUnit}`), num(`${p.absent_days}${dayUnit}`), num(won(p.deduction)), num(won(p.net))]),
  });

  const jobsShown = b.jobs.slice(0, 80);
  const jobsMore = b.jobs.length - jobsShown.length;
  doc.section(`${t.vehicles} (${b.jobs.length})`);
  doc.table({
    widths: [0.7, 0.8, 0.9, 1.3, 0.9, 1.0, 0.85],
    header: [t.floor, t.pillar, t.plate, t.model, t.status, t.workerCol, t.durationMin],
    rightCols: [6],
    fontSize: 7.8,
    zebra: true,
    rows: jobsShown.map((j) => [cell(j.floor_code), cell(j.pillar_code), cell(j.plate || '—'), cell(j.model || '—'), cell(t.statuses[j.status] || j.status), cell(j.worker || '—'), num(j.duration_sec ? (j.duration_sec / 60).toFixed(1) : '—')]),
  });
  if (jobsMore > 0) doc.paragraph(t.moreRows(jobsMore), { size: 7.5 });

  return doc.finish();
}
