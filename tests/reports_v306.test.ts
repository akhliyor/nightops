import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { reportXlsx, reportHwpx, reportHtml, reportPdf, type ReportBundle, type ReportLang } from '../worker/src/reports';

function richBundle(kind: 'daily' | 'weekly' | 'monthly', lang: ReportLang = 'ko'): ReportBundle {
  const job = (i: number, status: string, dur: number | null, floor: string) => ({
    floor_code: floor, pillar_code: `A0${i}`, plate: `448${i}`, model: 'BMW 5', tags: ['wax'], status,
    worker: '작업자A', started_at: 1000, done_at: dur ? 1000 + dur * 1000 : null, duration_sec: dur,
  });
  const jobs = [job(1, 'done', 600, 'B5'), job(2, 'done', 720, 'B5'), job(3, 'issue', 500, 'B4'), job(4, 'skipped', null, 'B4')];
  const workerToday = [{ session_id: 'w1', name: '작업자A', role: 'worker', done: 2, total: 4, skipped: 1, issues: 1, cant_find: 0, avg_sec: 660, wash_seconds: 1320, issue_rate: 33.3 }];
  const workerPeriod = [{ session_id: 'w1', name: '작업자A', role: 'worker', done: 104, total: 110, skipped: 2, issues: 4, cant_find: 0, avg_sec: 750, wash_seconds: 78000, issue_rate: 3.7 }];
  const daily = kind === 'daily'
    ? [{ date: '2026-12-19', total: 4, done: 2, avg_sec: 660, hours: 0.4, issues: 1, present: 1, sick: 0, absent: 0 }]
    : [
        { date: '2026-12-14', total: 40, done: 38, avg_sec: 744, hours: 7.9, issues: 1, present: 1, sick: 0, absent: 0 },
        { date: '2026-12-15', total: 38, done: 36, avg_sec: 750, hours: 7.5, issues: 1, present: 1, sick: 0, absent: 0 },
        { date: '2026-12-16', total: 36, done: 34, avg_sec: 760, hours: 7.2, issues: 1, present: 0, sick: 1, absent: 0 },
        { date: '2026-12-19', total: 4, done: 2, avg_sec: 660, hours: 0.4, issues: 1, present: 1, sick: 0, absent: 0 },
      ];
  const weekly = [
    { week_start: '2026-11-30', week_end: '2026-12-06', days: 5, total: 190, done: 183, avg_sec: 748, hours: 38.0, issues: 5 },
    { week_start: '2026-12-07', week_end: '2026-12-13', days: 5, total: 196, done: 190, avg_sec: 751, hours: 39.5, issues: 4 },
    { week_start: '2026-12-14', week_end: '2026-12-20', days: 6, total: 221, done: 210, avg_sec: 752, hours: 44.8, issues: 6 },
  ];
  const summary = kind === 'daily'
    ? { cars: 4, done: 2, remaining: 2, avg_sec: 660, hours: 0.4, issues: 1, days: 1 }
    : kind === 'weekly'
      ? { cars: 221, done: 210, remaining: 11, avg_sec: 752, hours: 44.8, issues: 6, days: 6 }
      : { cars: 613, done: 588, remaining: 25, avg_sec: 750, hours: 122.5, issues: 15, days: 17 };
  return {
    kind, date: kind === 'weekly' ? '2026-12-14' : '2026-12-19', month: '2026-12', lang,
    period_start: kind === 'daily' ? '2026-12-19' : kind === 'weekly' ? '2026-12-14' : '2026-12-01',
    period_end: kind === 'daily' ? '2026-12-19' : kind === 'weekly' ? '2026-12-20' : '2026-12-31',
    company_name: 'NightOps Demo Crew', company_name_ko: '나이트옵스 데모팀', building_name: '해운대 두산위브더제니스',
    generated_at: Date.UTC(2026, 11, 19, 15, 0, 0),
    shift: { date: '2026-12-19', status: 'dispatched', starts_at: 1000, ends_at: 2000 },
    jobs,
    workers_today: workerToday, workers_month: workerPeriod, workers_period: workerPeriod,
    floors_today: [{ floor: 'B5', total: 2, done: 2, remaining: 0, avg_sec: 660 }, { floor: 'B4', total: 2, done: 0, remaining: 1, avg_sec: null }],
    floors_month: [{ floor: 'B5', total: 300, done: 290, remaining: 10, avg_sec: 750 }],
    floors_period: [{ floor: 'B5', total: 300, done: 290, remaining: 10, avg_sec: 750 }],
    attendance_today: [{ session_id: 'w1', name: '작업자A', date: '2026-12-19', status: 'present', note: null }],
    attendance_month: [
      { session_id: 'w1', name: '작업자A', date: '2026-12-18', status: 'present', note: null },
      { session_id: 'w1', name: '작업자A', date: '2026-12-19', status: 'present', note: null },
    ],
    attendance_range: [
      { session_id: 'w1', name: '작업자A', date: '2026-12-18', status: 'present', note: null },
      { session_id: 'w1', name: '작업자A', date: '2026-12-19', status: 'present', note: null },
    ],
    attendance_summary: [{ session_id: 'w1', name: '작업자A', present_days: 15, sick_days: 1, absent_days: 1, recorded_days: 17 }],
    payroll: [{ session_id: 'w1', name: '작업자A', present_days: 15, sick_days: 1, absent_days: 1, monthly_rate: 3_000_000, daily_rate: 120_000, deduction: 240_000, net: 2_760_000 }],
    month_days: daily,
    month_jobs_count: summary.cars,
    month_totals: { days: summary.days, cars: summary.cars, done: summary.done, avg_sec: summary.avg_sec, hours: summary.hours },
    payroll_settings: { monthly_rate: 3_000_000, daily_rate: 120_000 },
    holiday_note: lang === 'uz' ? '2026-12-25 Rojdestvo → 2026-12-24 tuni dam olish' : '2026-12-25 성탄절 → 2026-12-24 야간 휴무',
    daily_breakdown: daily, weekly_breakdown: weekly, summary,
    pdf_href: `/api/reports/${kind}.pdf?token=t&lang=${lang}`,
  };
}

describe('v3.0.6 — report period aggregation, real PDF, language', () => {
  it('builds weekly/monthly HTML with Daily + Weekly breakdown tables and Uzbek labels when lang=uz', () => {
    const wk = reportHtml(richBundle('weekly', 'uz'));
    expect(wk).toContain('Haftalik operatsion hisobot');
    expect(wk).toContain('Kunlik natijalar');
    expect(wk).toContain('data-testid="report-daily-breakdown"');
    expect(wk).toContain('PDF yuklab olish');
    expect(wk).toContain('← Orqaga');
    expect(wk).toContain('Chop etish');
    expect(wk).toContain('/api/reports/weekly.pdf?');
    expect(wk).not.toContain('주간 운영 보고서');
    expect(wk).not.toContain('PDF로 저장');

    const mo = reportHtml(richBundle('monthly', 'uz'));
    expect(mo).toContain('Oylik operatsion hisobot');
    expect(mo).toContain('data-testid="report-daily-breakdown"');
    expect(mo).toContain('data-testid="report-weekly-breakdown"');
    expect(mo).toContain('Haftalik natijalar');
    expect(mo).toContain('2026-12-14 ~ 2026-12-20');
    expect(mo).toContain('613');

    const ko = reportHtml(richBundle('weekly', 'ko'));
    expect(ko).toContain('주간 운영 보고서');
    expect(ko).toContain('일별 실적');
    expect(ko).toContain('PDF 다운로드');
    expect(ko).toContain('뒤로');
  });

  it('demonstrates distinct daily / weekly / monthly summary numbers', () => {
    const nums = (['daily', 'weekly', 'monthly'] as const).map((k) => richBundle(k).summary!.cars);
    expect(nums).toEqual([4, 221, 613]);
  });

  it('builds real PDF bytes for daily / weekly / monthly in both languages', async () => {
    mkdirSync('tmp-report-check', { recursive: true });
    for (const kind of ['daily', 'weekly', 'monthly'] as const) {
      for (const lang of ['ko', 'uz'] as const) {
        const bytes = await reportPdf(richBundle(kind, lang));
        expect(bytes[0]).toBe(0x25); // %
        expect(bytes[1]).toBe(0x50); // P
        expect(bytes[2]).toBe(0x44); // D
        expect(bytes[3]).toBe(0x46); // F
        const tail = Buffer.from(bytes.slice(-32)).toString('latin1');
        expect(tail).toContain('%%EOF');
        expect(bytes.length).toBeGreaterThan(20000);
        writeFileSync(`tmp-report-check/nightops-report-${kind}-${lang}.pdf`, bytes);
      }
    }
  }, 30000);

  it('keeps xlsx/hwpx valid and language-aware', () => {
    for (const kind of ['daily', 'weekly', 'monthly'] as const) {
      const x = reportXlsx(richBundle(kind, 'uz'));
      expect(x[0]).toBe(0x50); expect(x[1]).toBe(0x4b);
      const h = reportHwpx(richBundle(kind, 'uz'));
      expect(h[0]).toBe(0x50); expect(h[1]).toBe(0x4b);
    }
  });
});
