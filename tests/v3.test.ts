import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { KOREAN_HOLIDAYS, nightOffFor, upcomingHolidays, nightOffCalendar, holidayName } from '../src/shared/holidays';
import { SIZE_CLASSES, jobTargetSec, workloadEstimateSec, inferSizeClass, fmtTimer, fmtEstimate } from '../src/shared/workload';
import { reportXlsx, reportHwpx, reportHtml, type ReportBundle } from '../worker/src/reports';
import { parseCarsFromText, parseCarsFromRows, parseCsvText } from '../worker/src/extract';
import type { Job, Vehicle } from '../src/shared/types';

function sampleJob(partial: Partial<Job>): Job {
  return {
    id: 'j1', shift_id: 's1', floor_code: 'B5', pillar_code: 'A04', plate: '4483', plate_key: '4483',
    model_text: 'BMW 5', tags: [], note_original: null, route_order: 1, status: 'queued', source: 'dispatch_parse',
    ...partial,
  };
}

function sampleBundle(kind: 'daily' | 'weekly' | 'monthly' = 'daily'): ReportBundle {
  const job = (i: number, status: Job['status'], dur: number | null, floor: string) => ({
    floor_code: floor, pillar_code: `A0${i}`, plate: `448${i}`, model: 'BMW 5', tags: ['wax'], status,
    worker: '작업자A', started_at: 1000, done_at: dur ? 1000 + dur * 1000 : null, duration_sec: dur,
  });
  const jobs = [job(1, 'done', 600, 'B5'), job(2, 'done', 720, 'B5'), job(3, 'queued', null, 'B4')];
  return {
    kind, date: '2026-12-19', month: '2026-12',
    company_name: 'NightOps Demo Crew', company_name_ko: '나이트옵스 데모팀', building_name: '해운대 두산위브더제니스',
    generated_at: Date.UTC(2026, 11, 19, 12, 0, 0),
    shift: { date: '2026-12-19', status: 'dispatched', starts_at: 1000, ends_at: 2000 },
    jobs,
    workers_today: [{ session_id: 'w1', name: '작업자A', role: 'worker', done: 2, total: 3, skipped: 0, issues: 0, cant_find: 0, avg_sec: 660, wash_seconds: 1320, issue_rate: 0 }],
    workers_month: [{ session_id: 'w1', name: '작업자A', role: 'worker', done: 22, total: 30, skipped: 1, issues: 1, cant_find: 0, avg_sec: 700, wash_seconds: 15400, issue_rate: 4.3 }],
    floors_today: [{ floor: 'B5', total: 2, done: 2, remaining: 0, avg_sec: 660 }, { floor: 'B4', total: 1, done: 0, remaining: 1, avg_sec: null }],
    floors_month: [{ floor: 'B5', total: 22, done: 22, remaining: 0, avg_sec: 700 }],
    attendance_today: [{ session_id: 'w1', name: '작업자A', date: '2026-12-19', status: 'sick', note: null }],
    attendance_month: [
      { session_id: 'w1', name: '작업자A', date: '2026-12-18', status: 'present', note: null },
      { session_id: 'w1', name: '작업자A', date: '2026-12-19', status: 'sick', note: null },
    ],
    payroll: [{ session_id: 'w1', name: '작업자A', present_days: 1, sick_days: 1, absent_days: 0, monthly_rate: 3_000_000, daily_rate: 115_385, deduction: 115_385, net: 2_884_615 }],
    month_days: [{ date: '2026-12-18', total: 10, done: 10, avg_sec: 700, hours: 1.9 }, { date: '2026-12-19', total: 3, done: 2, avg_sec: 660, hours: 0.4 }],
    month_jobs_count: 13,
    month_totals: { days: 2, cars: 13, done: 12, avg_sec: 680, hours: 2.3 },
    payroll_settings: { monthly_rate: 3_000_000, daily_rate: 115_385 },
    holiday_note: '2026-12-25 성탄절 → 2026-12-24 야간 휴무',
  };
}

describe('v3 — Korean holiday calendar', () => {
  it('flags 2026-12-25 성탄절 with 2026-12-24 (Thursday) night off', () => {
    const h = KOREAN_HOLIDAYS.find((x) => x.date === '2026-12-25');
    expect(h?.name_ko).toBe('성탄절');
    expect(h?.night_off_date).toBe('2026-12-24');
    expect(new Date('2026-12-24T00:00:00Z').getUTCDay()).toBe(4); // Thursday
    expect(nightOffFor('2026-12-24')?.date).toBe('2026-12-25');
  });

  it('has a complete 2026–2027 list with night-off dates and KO/UZ names', () => {
    expect(KOREAN_HOLIDAYS.length).toBeGreaterThanOrEqual(35);
    expect(KOREAN_HOLIDAYS.some((h) => h.date.startsWith('2027-'))).toBe(true);
    for (const h of KOREAN_HOLIDAYS) {
      expect(h.name_ko.trim()).toBeTruthy();
      expect(h.name_uz.trim()).toBeTruthy();
      expect(h.night_off_date < h.date).toBe(true);
    }
    const up = upcomingHolidays('2026-12-19', 3);
    expect(up[0].date).toBe('2026-12-25');
    expect(nightOffCalendar()[0].night_off_date <= nightOffCalendar()[1].night_off_date).toBe(true);
    expect(holidayName(KOREAN_HOLIDAYS.find((h) => h.date === '2026-12-25')!, 'uz')).toBe('Rojdestvo');
  });
});

describe('v3 — worker workload, size chips & live timer helpers', () => {
  const vehicles: Vehicle[] = [{ id: 'v1', plate_key: '4483', plate_display: '4483', model: 'GV80', color: '검은색', size_class: 'suv', notes: '', scratch_notes: [], seen_count: 1 }];

  it('maps size chips to 5–10m / 10–15m / 15–20m targets', () => {
    expect(SIZE_CLASSES.map((s) => s.range)).toEqual(['5–10m', '10–15m', '15–20m']);
    expect(SIZE_CLASSES.map((s) => s.key)).toEqual(['small', 'sedan', 'suv']);
    expect(inferSizeClass('GV80')).toBe('suv');
    expect(inferSizeClass('BMW 5')).toBe('sedan');
    expect(inferSizeClass('모닝')).toBe('small');
  });

  it('computes per-car target from saved size class + tag extras', () => {
    const job = sampleJob({ tags: ['wax'] }); // SUV 17m + wax 4m = 21m
    expect(jobTargetSec(job, vehicles)).toBe(17 * 60 + 240);
    expect(jobTargetSec(sampleJob({ plate_key: '9999', plate: '9999', tags: [] }), vehicles)).toBe(12 * 60);
  });

  it('estimates remaining workload for queued + in-progress cars', () => {
    const jobs = [
      sampleJob({ id: 'a', status: 'done', plate_key: '4483' }),
      sampleJob({ id: 'b', status: 'queued', plate_key: '9999', tags: [] }),
      sampleJob({ id: 'c', status: 'queued', plate_key: '8888', tags: ['wax'] }),
    ];
    const est = workloadEstimateSec(jobs, vehicles);
    expect(est.remaining).toBe(2);
    expect(est.seconds).toBeGreaterThan(15 * 60);
    expect(fmtTimer(252)).toBe('04:12');
    expect(fmtEstimate(3 * 3600 + 40 * 60, 'ko')).toContain('3시간 40분');
    expect(fmtEstimate(3 * 3600 + 40 * 60, 'uz')).toContain('3 soat 40');
  });
});

describe('v3 — HQ report builders (.xlsx / .hwpx / printable HTML)', () => {
  it('builds a real xlsx zip for daily, weekly and monthly', () => {
    for (const kind of ['daily', 'weekly', 'monthly'] as const) {
      const bytes = reportXlsx(sampleBundle(kind));
      expect(bytes[0]).toBe(0x50); expect(bytes[1]).toBe(0x4b); // PK
      expect(bytes.length).toBeGreaterThan(3000);
    }
    mkdirSync('tmp-report-check', { recursive: true });
    writeFileSync('tmp-report-check/NightOps_Report_2026-12-19.xlsx', reportXlsx(sampleBundle('daily')));
    writeFileSync('tmp-report-check/NightOps_Weekly_2026-12-14.xlsx', reportXlsx(sampleBundle('weekly')));
    writeFileSync('tmp-report-check/NightOps_Monthly_2026-12.xlsx', reportXlsx(sampleBundle('monthly')));
  });

  it('builds a real hwpx package with mimetype first', () => {
    const bytes = reportHwpx(sampleBundle('daily'));
    expect(bytes[0]).toBe(0x50); expect(bytes[1]).toBe(0x4b);
    const head = Buffer.from(bytes.slice(0, 120)).toString('utf8');
    expect(head).toContain('mimetype');
    expect(head).toContain('application/hwp+zip');
    mkdirSync('tmp-report-check', { recursive: true });
    writeFileSync('tmp-report-check/NightOps_Report_2026-12-19.hwpx', bytes);
    writeFileSync('tmp-report-check/NightOps_Weekly_2026-12-14.hwpx', reportHwpx(sampleBundle('weekly')));
    writeFileSync('tmp-report-check/NightOps_Monthly_2026-12.hwpx', reportHwpx(sampleBundle('monthly')));
  });

  it('renders printable HTML with data + autoprint support', () => {
    const html = reportHtml(sampleBundle('daily'));
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('해운대 두산위브더제니스');
    expect(html).toContain('@media print');
    expect(html).toContain('autoprint');
    expect(html).toContain('성탄절');
  });
});

describe('v3 — AI file extraction helpers', () => {
  it('parses Korean dispatch text and CSV rows into cars', () => {
    const cars = parseCarsFromText('B5 A04 4483 기스주의\nB4 C12 5512 Wax 세차');
    expect(cars.map((c) => `${c.floor} ${c.pillar} ${c.plate}`)).toEqual(['B5 A04 4483', 'B4 C12 5512']);
    expect(cars[0].tags).toContain('scratch_caution');
    const csv = '층,기둥,번호,메모\nB3,D07,9090,전체유리\n2층,B19,7000,하단 신경';
    const { cars: csvCars } = parseCsvText(csv);
    expect(csvCars.map((c) => `${c.floor} ${c.pillar} ${c.plate}`)).toEqual(['B3 D07 9090', 'B2 B19 7000']);
    const rows = parseCarsFromRows([['B1', 'A01', '1234', '']]);
    expect(rows[0].floor).toBe('B1');
  });
});
