import { describe, expect, it } from 'vitest';
import { buildCalendarIcs, escapeIcsText, foldIcsLine, holidayEvents, kstStamp, nightOffEvent, shiftEvent, utcStamp } from '../worker/src/calendar';
import { upcomingHolidays, weekdayLong } from '../src/shared/holidays';

describe('v3.0.7 — calendar .ics builder (Korean holiday night-offs + shifts)', () => {
  it('builds a valid VCALENDAR with Asia/Seoul VTIMEZONE, CRLF endings and wrapped BEGIN/END', () => {
    const events = holidayEvents('2026-12-19', 'uz', 3);
    const ics = buildCalendarIcs(events, { calName: 'NightOps Koreya bayramlari', now: new Date('2026-12-19T12:00:00Z') });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('PRODID:-//NightOps//NightOps Calendar//EN');
    expect(ics).toContain('TZID:Asia/Seoul');
    expect(ics).toContain('DTSTAMP:20261219T120000Z');
    // No bare LF without CR
    expect(/(?<!\r)\n/.test(ics)).toBe(false);
    expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(3);
  });

  it('includes 2026-12-24 (Christmas Eve night-off), 2026-12-31 (New Year) and Seollal night-offs', () => {
    const events = holidayEvents('2026-12-19', 'uz', 8);
    const xmas = events.find((e) => e.uid.startsWith('nightoff-2026-12-24@'));
    expect(xmas).toBeTruthy();
    expect(xmas!.start).toBe('20261224T210000');
    expect(xmas!.end).toBe('20261225T030000');
    expect(xmas!.summary).toBe('Tungi dam · Rojdestvo');
    expect(xmas!.description).toContain('2026-12-25');
    expect(events.find((e) => e.uid.startsWith('nightoff-2026-12-31@'))).toBeTruthy();
    expect(events.some((e) => e.summary.includes('Seollal'))).toBe(true);
  });

  it('uses Korean summaries/descriptions when lang=ko', () => {
    const xmas = upcomingHolidays('2026-12-19', 1)[0];
    const ev = nightOffEvent(xmas, 'ko');
    expect(ev.summary).toBe('야간 휴무 · 성탄절');
    expect(ev.description).toContain('21:00–03:00');
    expect(ev.description).toContain('성탄절');
  });

  it('builds a shift event from stored timestamps or the 21:00–03:00 KST default', () => {
    const ev = shiftEvent({ id: 'sh1', date: '2026-12-20', starts_at: Date.parse('2026-12-20T21:00:00+09:00'), ends_at: Date.parse('2026-12-21T03:00:00+09:00') }, 'uz', { building: 'Zenith', company: 'Demo' });
    expect(ev.uid).toBe('shift-sh1@nightops.useclasspilot.com');
    expect(ev.start).toBe('20261220T210000');
    expect(ev.end).toBe('20261221T030000');
    expect(ev.summary).toBe('Tungi smena · 2026-12-20');
    expect(ev.location).toBe('Demo · Zenith');
    const fallback = shiftEvent({ id: 'sh2', date: '2026-12-21' }, 'ko');
    expect(fallback.start).toBe('20261221T210000');
    expect(fallback.end).toBe('20261222T030000');
    expect(fallback.summary).toBe('야간 근무 · 2026-12-21');
  });

  it('formats KST/UTC stamps and full Uzbek weekdays', () => {
    expect(kstStamp(Date.parse('2026-12-24T12:00:00Z'))).toBe('20261224T210000');
    expect(utcStamp(Date.parse('2026-12-24T12:00:00Z'))).toBe('20261224T120000Z');
    expect(weekdayLong('2026-12-24', 'uz')).toBe('Payshanba');
    expect(weekdayLong('2026-12-24', 'ko')).toBe('목요일');
  });

  it('escapes TEXT values and folds lines at 75 octets', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const long = 'SUMMARY:' + '가나다라마바사 '.repeat(12);
    const folded = foldIcsLine(long);
    const lines = folded.split('\r\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((l) => l.startsWith(' '))).toBe(true);
    // Unfold gives back the original
    expect(lines.map((l, i) => (i === 0 ? l : l.slice(1))).join('')).toBe(long);
  });

  it('round-trips non-ASCII folded lines through buildCalendarIcs', () => {
    const ics = buildCalendarIcs([
      { uid: 'u1@nightops.useclasspilot.com', start: '20261224T210000', end: '20261225T030000', summary: 'Tungi dam · Rojdestvo (Christmas Day)', description: 'Bayramdan oldingi tun dam olish. Uzun izoh: ' + '한국어 설명 '.repeat(10) },
    ], { calName: 'NightOps 테스트 캘린더' });
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('END:VEVENT');
  });
});
