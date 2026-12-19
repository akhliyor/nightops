// NightOps v3.0.7 — Calendar sync (.ics) builder: Korean holiday night-offs + upcoming shifts.
// RFC 5545 VCALENDAR with Asia/Seoul VTIMEZONE, CRLF endings, 75-octet line folding and TEXT escaping.
import { type KoreanHoliday, holidayName, upcomingHolidays } from '../../src/shared/holidays';

export interface CalEvent {
  uid: string;
  /** DTSTART in Asia/Seoul local time: YYYYMMDDTHHMMSS */
  start: string;
  /** DTEND in Asia/Seoul local time: YYYYMMDDTHHMMSS */
  end: string;
  summary: string;
  description?: string;
  location?: string;
  transp?: 'OPAQUE' | 'TRANSPARENT';
}

const KST_OFFSET_MS = 9 * 3600_000;
const CRLF = '\r\n';

/** ms epoch → Asia/Seoul local ICS stamp (YYYYMMDDTHHMMSS). */
export function kstStamp(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().replace(/[-:]/g, '').slice(0, 15);
}

/** ms epoch → UTC ICS stamp (YYYYMMDDTHHMMSSZ). */
export function utcStamp(ms: number): string {
  return `${new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

function addDaysISO(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const compactDate = (date: string) => date.replace(/-/g, '');

/** Korean holiday night-off (the evening before a public holiday, 21:00–03:00 KST). */
export function nightOffEvent(h: KoreanHoliday, lang: 'ko' | 'uz'): CalEvent {
  const name = holidayName(h, lang);
  const nightDate = h.night_off_date;
  const start = `${compactDate(nightDate)}T210000`;
  const end = `${compactDate(addDaysISO(nightDate, 1))}T030000`;
  const summary = lang === 'ko' ? `야간 휴무 · ${name}` : `Tungi dam · ${name}`;
  const description = lang === 'ko'
    ? `공휴일 전날 밤은 야간 휴무입니다 (21:00–03:00).\n다음 날 ${h.date} ${name} (${h.name_en}).`
    : `Bayramdan oldingi tun dam olish (21:00–03:00).\nErtaga ${h.date} ${name} (${h.name_en}).`;
  return {
    uid: `nightoff-${nightDate}@nightops.useclasspilot.com`,
    start, end, summary, description, transp: 'TRANSPARENT',
  };
}

export interface ShiftEventInput {
  id: string; date: string; starts_at?: number | null; ends_at?: number | null;
}

/** A night shift block (21:00–03:00 KST, or the shift's stored start/end timestamps). */
export function shiftEvent(s: ShiftEventInput, lang: 'ko' | 'uz', names: { building?: string; company?: string } = {}): CalEvent {
  const startMs = Number(s.starts_at) > 0 ? Number(s.starts_at) : Date.parse(`${s.date}T21:00:00+09:00`);
  const endMs = Number(s.ends_at) > startMs ? Number(s.ends_at) : startMs + 6 * 3600_000;
  const summary = lang === 'ko' ? `야간 근무 · ${s.date}` : `Tungi smena · ${s.date}`;
  const place = [names.company, names.building].filter(Boolean).join(' · ');
  const description = lang === 'ko'
    ? `${names.building || '건물'}${names.company ? ` · ${names.company}` : ''} 야간 근무조 (21:00–03:00).`
    : `${names.building || 'Bino'}${names.company ? ` · ${names.company}` : ''} tungi smena (21:00–03:00).`;
  return {
    uid: `shift-${s.id}@nightops.useclasspilot.com`,
    start: kstStamp(startMs), end: kstStamp(endMs), summary, description,
    location: place || undefined, transp: 'OPAQUE',
  };
}

/** RFC 5545 TEXT escaping (backslash, newline, semicolon, comma). */
export function escapeIcsText(v: string): string {
  return String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** Fold an unfolded content line at 75 octets (CRLF + single space continuation). */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  const limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit && cur.length > 0) {
      out.push(cur);
      cur = ` ${ch}`; // continuation lines start with one space (counts toward the 75-octet limit)
      bytes = 1 + n;
    } else {
      cur += ch;
      bytes += n;
    }
  }
  if (cur) out.push(cur);
  return out.join(CRLF);
}

export function buildCalendarIcs(events: CalEvent[], opts: { calName: string; now?: Date }): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NightOps//NightOps Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(opts.calName)}`,
    'X-WR-TIMEZONE:Asia/Seoul',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  const stamp = utcStamp((opts.now || new Date()).getTime());
  const sorted = [...events].sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid));
  for (const e of sorted) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Asia/Seoul:${e.start}`,
      `DTEND;TZID=Asia/Seoul:${e.end}`,
      `SUMMARY:${escapeIcsText(e.summary)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeIcsText(e.location)}`);
    lines.push(`TRANSP:${e.transp || 'OPAQUE'}`, 'STATUS:CONFIRMED', 'SEQUENCE:0', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}

/** Upcoming Korean holiday night-offs as calendar events. */
export function holidayEvents(fromDate: string, lang: 'ko' | 'uz', limit = 12): CalEvent[] {
  return upcomingHolidays(fromDate, limit).map((h) => nightOffEvent(h, lang));
}
