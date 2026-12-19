// NightOps v3 HQ Report builders — XLSX (.xlsx), Hangul Word (.hwpx) and printable HTML/PDF.
import type { XlsxCell, XlsxSheet } from './xlsx';
import { buildXlsx } from './xlsx';
import type { HwpxBlock } from './hwpx';
import { buildHwpx } from './hwpx';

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

export interface ReportPayrollRow {
  session_id: string; name: string; present_days: number; sick_days: number; absent_days: number;
  monthly_rate: number; daily_rate: number; deduction: number; net: number;
}

export interface ReportDayRow { date: string; total: number; done: number; avg_sec: number | null; hours: number }

export interface ReportJobRow {
  floor_code: string; pillar_code: string; plate: string | null; model: string;
  tags: string[]; status: string; worker: string;
  started_at: number | null; done_at: number | null; duration_sec: number | null;
}

export interface ReportBundle {
  kind: 'daily' | 'weekly' | 'monthly';
  date: string;          // YYYY-MM-DD (the report day)
  month: string;         // YYYY-MM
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
}

const STATUS_KO: Record<string, string> = {
  done: '완료', queued: '대기', in_progress: '작업중', skipped: '건너뜀', issue: '문제', cant_find: '못찾음',
  present: '출근', sick: '병가', absent: '결근', none: '미기록',
};

const minStr = (sec: number | null | undefined): string => (sec && sec > 0 ? (sec / 60).toFixed(1) : '—');
const addISODays = (iso: string, n: number): string => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const won = (n: number): string => `${Math.round(n).toLocaleString('ko-KR')}원`;
const dateKo = (iso: string): string => iso.replace(/-/g, '.');

function payrollLine(b: ReportBundle): string {
  const p = b.payroll_settings;
  return `월 급여 ${won(p.monthly_rate)} · 일 급여 ${won(p.daily_rate)} (병가·결근 1일 = 일 급여 공제)`;
}

/* ── XLSX ─────────────────────────────────────────────────────────────────── */
export function reportXlsx(b: ReportBundle): Uint8Array {
  const kindKo = b.kind === 'daily' ? '일일 보고서' : b.kind === 'weekly' ? '주간 보고서' : '월간 보고서';
  const period = b.kind === 'daily' ? b.date : b.kind === 'weekly' ? `${b.date} ~ ${addISODays(b.date, 6)}` : b.month;
  const periodLabel = b.kind === 'weekly' ? '주간' : '월간';

  const summaryRows: XlsxCell[][] = [
    [`NightOps ${kindKo}`],
    ['회사', b.company_name_ko || b.company_name],
    ['건물', b.building_name],
    [b.kind === 'daily' ? '기준일' : b.kind === 'weekly' ? '기준주' : '기준월', period],
    ['생성 시각', new Date(b.generated_at).toISOString()],
    [],
    ['일일 요약 (기준일)'],
  ];
  const todayDone = b.workers_today.reduce((a, w) => a + w.done, 0);
  const todayTotal = b.jobs.length;
  const todayAvg = (() => {
    const d = b.jobs.map((j) => j.duration_sec || 0).filter((x) => x > 0);
    return d.length ? Math.round(d.reduce((a, x) => a + x, 0) / d.length) : null;
  })();
  summaryRows.push(
    ['차량', todayTotal], ['완료', todayDone], ['남음', Math.max(0, todayTotal - todayDone)],
    ['평균 작업시간(분/대)', minStr(todayAvg)],
    ['예상 소요(시간)', todayAvg && todayTotal - todayDone > 0 ? ((todayAvg * (todayTotal - todayDone)) / 3600).toFixed(1) : '0'],
  );
  if (b.holiday_note) summaryRows.push(['휴무 안내', b.holiday_note]);
  summaryRows.push(
    [],
    [`${periodLabel} 요약 (${b.kind === 'daily' ? b.month : period})`],
    ['영업일', b.month_totals.days], ['누적 차량', b.month_totals.cars], ['누적 완료', b.month_totals.done],
    ['평균 작업시간(분/대)', minStr(b.month_totals.avg_sec)], ['누적 작업시간', b.month_totals.hours.toFixed(1)],
    [],
    ['인건비 설정', payrollLine(b)],
  );

  const jobRows: XlsxCell[][] = [
    ['층', '기둥', '번호(뒤4자리)', '차종', '태그', '상태', '작업자', '시작', '완료', '소요(분)'],
    ...b.jobs.map((j) => [
      j.floor_code, j.pillar_code, j.plate || '', j.model || '', j.tags.join(', '), STATUS_KO[j.status] || j.status,
      j.worker || '미배정',
      j.started_at ? new Date(j.started_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '',
      j.done_at ? new Date(j.done_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '',
      j.duration_sec ? Number((j.duration_sec / 60).toFixed(1)) : '',
    ]),
  ];

  const floorRows = (list: ReportFloorRow[]): XlsxCell[][] => [
    ['층', '총 차량', '완료', '남음', '평균(분/대)'],
    ...list.map((f) => [f.floor, f.total, f.done, f.remaining, f.avg_sec ? Number((f.avg_sec / 60).toFixed(1)) : '']),
  ];

  const workerRows = (list: ReportWorkerRow[]): XlsxCell[][] => [
    ['이름', '역할', '완료 차량', '배정 차량', '평균(분/대)', '건너뜀', '문제', '못찾음', '문제율(%)'],
    ...list.map((w) => [
      w.name, w.role === 'manager' ? '팀장' : '작업자', w.done, w.total,
      w.avg_sec ? Number((w.avg_sec / 60).toFixed(1)) : '', w.skipped, w.issues, w.cant_find,
      Number(w.issue_rate.toFixed(1)),
    ]),
  ];

  const attendanceRows: XlsxCell[][] = [
    ['오늘 출석'],
    ['이름', '상태', '메모'],
    ...b.attendance_today.map((a) => [a.name, STATUS_KO[a.status] || a.status, a.note || '']),
    [],
    [`${b.month} 출석 기록`],
    ['날짜', '이름', '상태', '메모'],
    ...b.attendance_month.map((a) => [a.date, a.name, STATUS_KO[a.status] || a.status, a.note || '']),
  ];

  const payrollRows: XlsxCell[][] = [
    ['급여 공제 계산 (' + b.month + ')', '', '', '', '', '', '', ''],
    ['이름', '월 급여(원)', '일 급여(원)', '출근일', '병가일', '결근일', '공제액(원)', '실지급(원)'],
    ...b.payroll.map((p) => [p.name, p.monthly_rate, p.daily_rate, p.present_days, p.sick_days, p.absent_days, p.deduction, p.net]),
    [],
    ['설정', b.payroll_settings.monthly_rate, b.payroll_settings.daily_rate],
  ];

  const monthRows: XlsxCell[][] = [
    ['날짜', '총 차량', '완료', '평균(분/대)', '작업시간'],
    ...b.month_days.map((d) => [d.date, d.total, d.done, d.avg_sec ? Number((d.avg_sec / 60).toFixed(1)) : '', Number(d.hours.toFixed(1))]),
    ['합계', b.month_totals.cars, b.month_totals.done, b.month_totals.avg_sec ? Number((b.month_totals.avg_sec / 60).toFixed(1)) : '', Number(b.month_totals.hours.toFixed(1))],
  ];

  const sheets: XlsxSheet[] = b.kind !== 'monthly'
    ? [
        { name: b.kind === 'weekly' ? '주간 요약' : '일일 요약', rows: summaryRows, headerRows: [0, 6, 14], colWidths: [26, 22, 16, 16, 14] },
        { name: '차량 목록', rows: jobRows, headerRows: [0], colWidths: [8, 8, 14, 16, 22, 10, 12, 8, 8, 10] },
        { name: '층별', rows: floorRows(b.floors_today), headerRows: [0], colWidths: [10, 12, 10, 10, 14] },
        { name: '작업자 KPI', rows: workerRows(b.workers_today), headerRows: [0], colWidths: [16, 10, 12, 12, 14, 10, 10, 10, 12] },
        { name: '출석', rows: attendanceRows, headerRows: [0, 4], colWidths: [14, 16, 16, 12] },
        { name: '급여 공제', rows: payrollRows, headerRows: [0, 1], colWidths: [16, 14, 14, 10, 10, 10, 14, 14] },
        { name: periodLabel + ' 일별', rows: monthRows, headerRows: [0], colWidths: [14, 10, 10, 14, 12] },
        { name: periodLabel + ' 작업자 KPI', rows: workerRows(b.workers_month), headerRows: [0], colWidths: [16, 10, 12, 12, 14, 10, 10, 10, 12] },
      ]
    : [
        { name: '월간 요약', rows: summaryRows, headerRows: [0, 6, 14], colWidths: [26, 22, 16, 16, 14] },
        { name: '일별 실적', rows: monthRows, headerRows: [0], colWidths: [14, 10, 10, 14, 12] },
        { name: '차량 목록', rows: jobRows, headerRows: [0], colWidths: [8, 8, 14, 16, 22, 10, 12, 8, 8, 10] },
        { name: '층별', rows: floorRows(b.floors_month), headerRows: [0], colWidths: [10, 12, 10, 10, 14] },
        { name: '작업자 KPI', rows: workerRows(b.workers_month), headerRows: [0], colWidths: [16, 10, 12, 12, 14, 10, 10, 10, 12] },
        { name: '출석', rows: attendanceRows, headerRows: [0, 4], colWidths: [14, 16, 16, 12] },
        { name: '급여 공제', rows: payrollRows, headerRows: [0, 1], colWidths: [16, 14, 14, 10, 10, 10, 14, 14] },
      ];

  return buildXlsx(sheets);
}

/* ── HWPX (Hancom Hangul) ─────────────────────────────────────────────────── */
export function reportHwpx(b: ReportBundle): Uint8Array {
  const kindKo = b.kind === 'daily' ? '일일 운영 보고서' : b.kind === 'weekly' ? '주간 운영 보고서' : '월간 운영 보고서';
  const period = b.kind === 'daily' ? b.date : b.kind === 'weekly' ? `${b.date} ~ ${addISODays(b.date, 6)}` : b.month;
  const periodLabel = b.kind === 'weekly' ? '주간' : '월간';
  const todayDone = b.workers_today.reduce((a, w) => a + w.done, 0);
  const todayTotal = b.jobs.length;
  const durs = b.jobs.map((j) => j.duration_sec || 0).filter((x) => x > 0);
  const todayAvg = durs.length ? Math.round(durs.reduce((a, x) => a + x, 0) / durs.length) : null;

  const blocks: HwpxBlock[] = [
    { type: 'title', text: `NightOps ${kindKo} — ${period}` },
    { type: 'paragraph', text: `회사: ${b.company_name_ko || b.company_name}   |   건물: ${b.building_name}` },
    { type: 'paragraph', text: `생성: ${new Date(b.generated_at).toLocaleString('ko-KR')}` },
  ];
  if (b.holiday_note) blocks.push({ type: 'paragraph', text: `※ ${b.holiday_note}` });

  blocks.push({ type: 'heading', text: b.kind === 'daily' ? '1. 오늘의 요약' : b.kind === 'weekly' ? '1. 주간 요약' : '1. 월간 요약' });
  blocks.push({
    type: 'table',
    rows: [
      ['항목', '값'],
      ['총 차량', `${todayTotal}대`],
      ['완료', `${todayDone}대`],
      ['남음', `${Math.max(0, todayTotal - todayDone)}대`],
      ['평균 작업시간', todayAvg ? `${minStr(todayAvg)}분/대` : '—'],
      ['월간 누적 차량', `${b.month_totals.cars}대 (완료 ${b.month_totals.done}대)`],
      ['월간 평균', b.month_totals.avg_sec ? `${minStr(b.month_totals.avg_sec)}분/대` : '—'],
    ],
  });

  blocks.push({ type: 'heading', text: '2. 차량 목록' });
  blocks.push({
    type: 'table',
    rows: [
      ['층', '기둥', '번호', '차종', '상태', '작업자', '소요(분)'],
      ...b.jobs.slice(0, 60).map((j) => [
        j.floor_code, j.pillar_code, j.plate || '—', j.model || '—',
        STATUS_KO[j.status] || j.status, j.worker || '미배정', j.duration_sec ? (j.duration_sec / 60).toFixed(1) : '—',
      ]),
    ],
  });

  blocks.push({ type: 'heading', text: '3. 작업자 KPI' });
  const workerList = b.kind === 'daily' ? b.workers_today : b.workers_month;
  blocks.push({
    type: 'table',
    rows: [
      ['이름', '역할', '완료', '평균(분/대)', '문제', '문제율(%)'],
      ...workerList.map((w) => [
        w.name, w.role === 'manager' ? '팀장' : '작업자', `${w.done}/${w.total}`,
        w.avg_sec ? minStr(w.avg_sec) : '—', String(w.issues), w.issue_rate.toFixed(1),
      ]),
    ],
  });

  blocks.push({ type: 'heading', text: '4. 출석 및 급여 공제' });
  blocks.push({ type: 'paragraph', text: payrollLine(b) });
  blocks.push({
    type: 'table',
    rows: [
      ['이름', '월 급여', '일 급여', '출근', '병가', '결근', '공제액', '실지급'],
      ...b.payroll.map((p) => [
        p.name, won(p.monthly_rate), won(p.daily_rate), `${p.present_days}일`, `${p.sick_days}일`, `${p.absent_days}일`,
        won(p.deduction), won(p.net),
      ]),
    ],
  });
  if (b.attendance_today.length) {
    blocks.push({
      type: 'table',
      rows: [
        ['오늘 출석', '상태'],
        ...b.attendance_today.map((a) => [a.name, STATUS_KO[a.status] || a.status]),
      ],
    });
  }

  blocks.push({ type: 'heading', text: `5. ${periodLabel} 실적` });
  blocks.push({
    type: 'table',
    rows: [
      ['날짜', '차량', '완료', '평균(분/대)', '작업시간'],
      ...b.month_days.map((d) => [d.date, String(d.total), String(d.done), d.avg_sec ? minStr(d.avg_sec) : '—', d.hours.toFixed(1)]),
      ['합계', String(b.month_totals.cars), String(b.month_totals.done), b.month_totals.avg_sec ? minStr(b.month_totals.avg_sec) : '—', b.month_totals.hours.toFixed(1)],
    ],
  });

  blocks.push({ type: 'paragraph', text: '— NightOps 자동 생성 보고서 · 관리사무소 / 본사 제출용 —' });
  return buildHwpx({ title: `NightOps ${kindKo} ${period}`, blocks });
}

/* ── Printable HTML (browser → Save as PDF) ───────────────────────────────── */
function hEsc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function reportHtml(b: ReportBundle): string {
  const kindKo = b.kind === 'daily' ? '일일 운영 보고서' : b.kind === 'weekly' ? '주간 운영 보고서' : '월간 운영 보고서';
  const period = b.kind === 'daily' ? b.date : b.kind === 'weekly' ? `${b.date} ~ ${addISODays(b.date, 6)}` : b.month;
  const periodLabel = b.kind === 'weekly' ? '주간' : '월간';
  const todayDone = b.workers_today.reduce((a, w) => a + w.done, 0);
  const todayTotal = b.jobs.length;
  const durs = b.jobs.map((j) => j.duration_sec || 0).filter((x) => x > 0);
  const todayAvg = durs.length ? Math.round(durs.reduce((a, x) => a + x, 0) / durs.length) : null;
  const wl = b.kind === 'monthly' ? b.workers_month : b.workers_today;
  const tr = (cells: string[], tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${hEsc(c)}</${tag}>`).join('')}</tr>`;

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>NightOps ${hEsc(kindKo)} ${hEsc(period)}</title>
<style>
  :root { --ink:#0f172a; --muted:#5b6779; --line:#d6dee8; --mint:#0a8f66; --bg:#f4f7fa; }
  * { box-sizing:border-box; } body { margin:0; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"Noto Sans KR","Malgun Gothic",sans-serif; font-size:12px; line-height:1.5; }
  .page { max-width:820px; margin:24px auto; background:#fff; border-radius:16px; padding:32px 36px; box-shadow:0 12px 32px -18px rgba(15,23,42,.35); }
  header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; border-bottom:2px solid var(--ink); padding-bottom:14px; margin-bottom:18px; }
  h1 { font-size:22px; margin:0; letter-spacing:-.02em; } h2 { font-size:13px; margin:22px 0 8px; padding-left:8px; border-left:4px solid var(--mint); }
  .meta { color:var(--muted); font-size:11px; margin-top:4px; } .badge { background:#e6faf3; color:var(--mint); font-weight:800; padding:4px 10px; border-radius:999px; font-size:11px; }
  .cards { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:12px 0; }
  .card { border:1px solid var(--line); border-radius:12px; padding:10px 12px; } .card b { display:block; font-size:18px; } .card span { color:var(--muted); font-size:10.5px; }
  table { width:100%; border-collapse:collapse; margin:6px 0 12px; font-size:11px; }
  th, td { border:1px solid var(--line); padding:5px 7px; text-align:left; vertical-align:top; } th { background:#eef6f3; font-weight:800; }
  .note { background:#fff7e6; border:1px solid #f2d59b; border-radius:10px; padding:8px 12px; font-weight:700; margin:10px 0; }
  footer { margin-top:18px; color:var(--muted); font-size:10.5px; text-align:center; }
  .toolbar { max-width:820px; margin:16px auto 0; display:flex; justify-content:flex-end; gap:8px; padding:0 8px; }
  .toolbar button { background:#0a8f66; color:#fff; border:0; border-radius:999px; padding:10px 18px; font-weight:800; font-size:13px; cursor:pointer; }
  @media print { body { background:#fff; } .page { box-shadow:none; margin:0; max-width:none; padding:14mm 12mm; border-radius:0; } .toolbar { display:none; } h2 { break-after:avoid; } tr { break-inside:avoid; } }
</style></head><body>
<div class="toolbar"><button onclick="window.print()">🖨 PDF로 저장 / 인쇄</button></div>
<div class="page">
  <header>
    <div><h1>NightOps ${hEsc(kindKo)}</h1><div class="meta">${hEsc(b.company_name_ko || b.company_name)} · ${hEsc(b.building_name)} · 기준 ${hEsc(period)}</div></div>
    <span class="badge">관리사무소 · 본사 제출용</span>
  </header>
  ${b.holiday_note ? `<div class="note">※ ${hEsc(b.holiday_note)}</div>` : ''}
  <h2>${b.kind === 'daily' ? '오늘의 요약' : b.kind === 'weekly' ? '주간 요약' : '월간 요약'}</h2>
  <div class="cards">
    <div class="card"><span>총 차량</span><b>${todayTotal}대</b></div>
    <div class="card"><span>완료</span><b>${todayDone}대</b></div>
    <div class="card"><span>남음</span><b>${Math.max(0, todayTotal - todayDone)}대</b></div>
    <div class="card"><span>평균 작업시간</span><b>${todayAvg ? minStr(todayAvg) : '—'}분</b></div>
  </div>
  <h2>작업자 KPI</h2>
  <table><thead>${tr(['이름', '역할', '완료', '평균(분/대)', '문제', '문제율(%)'], 'th')}</thead><tbody>
  ${wl.map((w) => tr([w.name, w.role === 'manager' ? '팀장' : '작업자', `${w.done}/${w.total}`, w.avg_sec ? minStr(w.avg_sec) : '—', String(w.issues), w.issue_rate.toFixed(1)])).join('')}
  </tbody></table>
  <h2>층별 실적</h2>
  <table><thead>${tr(['층', '총 차량', '완료', '남음', '평균(분/대)'], 'th')}</thead><tbody>
  ${(b.kind === 'daily' ? b.floors_today : b.floors_month).map((f) => tr([f.floor, String(f.total), String(f.done), String(f.remaining), f.avg_sec ? minStr(f.avg_sec) : '—'])).join('')}
  </tbody></table>
  <h2>출석 및 급여 공제 (${hEsc(b.month)})</h2>
  <div class="meta">${hEsc(payrollLine(b))}</div>
  <table><thead>${tr(['이름', '월 급여', '일 급여', '출근', '병가', '결근', '공제액', '실지급'], 'th')}</thead><tbody>
  ${b.payroll.map((p) => tr([p.name, won(p.monthly_rate), won(p.daily_rate), `${p.present_days}일`, `${p.sick_days}일`, `${p.absent_days}일`, won(p.deduction), won(p.net)])).join('')}
  </tbody></table>
  <h2>차량 목록 (${b.jobs.length}대)</h2>
  <table><thead>${tr(['층', '기둥', '번호', '차종', '상태', '작업자', '소요(분)'], 'th')}</thead><tbody>
  ${b.jobs.slice(0, 120).map((j) => tr([j.floor_code, j.pillar_code, j.plate || '—', j.model || '—', STATUS_KO[j.status] || j.status, j.worker || '미배정', j.duration_sec ? (j.duration_sec / 60).toFixed(1) : '—'])).join('')}
  </tbody></table>
  <h2>${periodLabel} 실적 (${hEsc(b.kind === 'daily' ? b.month : period)})</h2>
  <table><thead>${tr(['날짜', '차량', '완료', '평균(분/대)', '작업시간'], 'th')}</thead><tbody>
  ${b.month_days.map((d) => tr([d.date, String(d.total), String(d.done), d.avg_sec ? minStr(d.avg_sec) : '—', d.hours.toFixed(1)])).join('')}
  ${tr(['합계', String(b.month_totals.cars), String(b.month_totals.done), b.month_totals.avg_sec ? minStr(b.month_totals.avg_sec) : '—', b.month_totals.hours.toFixed(1)])}
  </tbody></table>
  <footer>NightOps 자동 생성 보고서 · ${hEsc(new Date(b.generated_at).toLocaleString('ko-KR'))}</footer>
</div>
${b.holiday_note ? '' : ''}
<script>if (location.search.includes('autoprint=1')) { window.addEventListener('load', function(){ setTimeout(function(){ try { window.print(); } catch(e){} }, 500); }); }</script>
</body></html>`;
}
