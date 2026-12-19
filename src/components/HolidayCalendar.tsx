import React, { useMemo } from 'react';
import { CalendarDays, CalendarPlus, Download, Moon } from 'lucide-react';
import { useApp } from '../lib/store';
import { calendarUrls } from '../lib/api';
import { holidayName, KOREAN_HOLIDAYS, nightOffFor, type KoreanHoliday, upcomingHolidays, weekdayLong } from '../shared/holidays';
import { displayCompanyName } from '../lib/utils';

const todayKST = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

function addDaysISO(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** UTC stamp for Google Calendar `dates=` (YYYYMMDDTHHMMSSZ). */
function utcCompact(ms: number): string {
  return `${new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

/** 1-tap Google Calendar template URL for a 21:00–03:00 KST night event. */
function googleTemplate(opts: { text: string; startMs: number; endMs: number; details: string; location?: string }): string {
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: opts.text,
    dates: `${utcCompact(opts.startMs)}/${utcCompact(opts.endMs)}`,
    details: opts.details,
    ctz: 'Asia/Seoul',
  });
  if (opts.location) q.set('location', opts.location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Korean holiday night-offs + shift calendar, shared by Manager (Jamoa) and Worker (Profilim). */
export function HolidayCalendar({ prefix = 'team' }: { prefix?: 'team' | 'me' }) {
  const { t, lang, session, company, building, shift, showToast } = useApp();
  const today = todayKST();
  const holidays = useMemo(() => upcomingHolidays(today, 5), [today]);
  const offTonight = nightOffFor(today);
  const christmas = KOREAN_HOLIDAYS.find((h) => h.date === '2026-12-25');
  const urls = calendarUrls(session?.token || '', lang);
  const companyName = displayCompanyName(company, lang);
  const buildingName = building?.name_ko || building?.name || '';
  const place = [companyName, buildingName].filter(Boolean).join(' · ');

  const nightOffGoogle = (h: KoreanHoliday) => {
    const startMs = Date.parse(`${h.night_off_date}T21:00:00+09:00`);
    const endMs = Date.parse(`${addDaysISO(h.night_off_date, 1)}T03:00:00+09:00`);
    const name = holidayName(h, lang);
    const text = lang === 'ko' ? `${t('team.night_off')} · ${name}` : `${t('team.night_off')} · ${name}`;
    const details = lang === 'ko'
      ? `${h.date} ${name} 전날 야간 휴무 (21:00–03:00)`
      : `${h.date} ${name} oldingi tun dam olish (21:00–03:00)`;
    return googleTemplate({ text, startMs, endMs, details, location: place || undefined });
  };

  const shiftGoogle = (date: string) => {
    const startMs = Date.parse(`${date}T21:00:00+09:00`);
    const endMs = Date.parse(`${addDaysISO(date, 1)}T03:00:00+09:00`);
    const details = lang === 'ko'
      ? `${place} 야간 근무조 (21:00–03:00)`
      : `${place} tungi smena (21:00–03:00)`;
    return googleTemplate({ text: `${t('cal.shift_title')} · ${date}`, startMs, endMs, details, location: place || undefined });
  };

  return (
    <>
      <h2 className="label mb-2">{t('team.holidays')}</h2>
      <div className="card p-4 sm:p-5 mb-5" data-testid={`${prefix}-holidays`}>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] font-bold">
          <CalendarDays size={14} className="shrink-0 text-warn" />
          <span>{t('team.holidays_sub')}</span>
          <span className="num whitespace-nowrap text-ink2">({t('team.holidays_time')})</span>
        </div>
        <p className="t-caption mt-1 text-ink2">{t('cal.sync_hint')}</p>

        {/* 1-tap calendar sync: download .ics or subscribe in Apple Calendar (webcal) */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <a
            href={urls.ics}
            download={`nightops-calendar-${lang === 'ko' ? 'ko' : 'uz'}.ics`}
            className="btn-primary whitespace-nowrap !min-h-[46px] !px-3 !text-[13px]"
            data-testid="cal-download-ics"
            onClick={() => showToast(t('cal.downloading'))}
          >
            <Download size={15} className="shrink-0" /> {t('cal.download_ics')}
          </a>
          <a
            href={urls.webcal}
            className="btn-quiet w-full whitespace-nowrap !min-h-[46px] !px-3 !text-[13px]"
            data-testid="cal-apple"
            onClick={() => showToast(t('cal.sub_open'))}
          >
            <CalendarDays size={15} className="shrink-0" /> {t('cal.apple_subscribe')}
          </a>
        </div>

        {offTonight && (
          <div className="mt-2 rounded-[12px] border border-warn/40 bg-warn/10 px-3 py-2 text-[12px] font-bold text-warn" data-testid="holiday-today-off">
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Moon size={12} /> {t('team.today_off')}</span>
              <span className="num whitespace-nowrap">{offTonight.night_off_date} → {offTonight.date}</span>
              <span className="whitespace-nowrap">{holidayName(offTonight, lang)}</span>
            </span>
          </div>
        )}

        {/* tonight's shift → 1-tap Google Calendar */}
        {shift?.date && (
          <div className="mt-3 flex items-center gap-1.5 rounded-[12px] border border-hairline bg-inset py-1 pl-3 pr-1" data-testid="cal-shift-row">
            <span className="chip shrink-0 whitespace-nowrap bg-accentSoft px-1.5 py-0 text-[10px] text-accent">{t('cal.shift')}</span>
            <span className="num shrink-0 whitespace-nowrap text-[12px] font-bold text-ink">{shift.date}</span>
            <span className="num min-w-0 flex-1 whitespace-nowrap text-[12px] text-ink2">{t('team.holidays_time')}</span>
            <a
              href={shiftGoogle(shift.date)}
              target="_blank"
              rel="noreferrer"
              aria-label={`${t('cal.google_add')} · ${shift.date}`}
              title={t('cal.google_add')}
              data-testid="cal-shift-google"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:text-accent"
            >
              <CalendarPlus size={16} />
            </a>
          </div>
        )}

        {christmas && (
          <div className="mt-3 flex items-start gap-2 rounded-[14px] border border-bad/30 bg-badSoft py-2 pl-3 pr-1" data-testid="holiday-2026-12-25">
            <CalendarDays size={18} className="mt-1 shrink-0 text-bad" />
            <div className="min-w-0 flex-1 py-0.5">
              <div className="text-[13px] font-bold leading-[19px]">{christmas.date} {holidayName(christmas, lang)} <span className="text-ink2">({christmas.name_en})</span></div>
              <div className="t-caption mt-0.5 flex flex-wrap items-center gap-x-1 font-bold text-bad" data-testid="holiday-2026-12-24">
                <span className="num whitespace-nowrap">→ {christmas.night_off_date}</span>
                <span aria-hidden>·</span>
                <span className="whitespace-nowrap">{weekdayLong(christmas.night_off_date, lang)}</span>
                <span aria-hidden>·</span>
                <span className="whitespace-nowrap">{t('team.night_off')}</span>
              </div>
            </div>
            <a
              href={nightOffGoogle(christmas)}
              target="_blank"
              rel="noreferrer"
              aria-label={`${t('cal.google_add')} · ${christmas.date} ${holidayName(christmas, lang)}`}
              title={t('cal.google_add')}
              data-testid="cal-google-2026-12-24"
              className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-bad hover:bg-badSoft"
            >
              <CalendarPlus size={17} />
            </a>
          </div>
        )}

        <div className="mt-2 space-y-1.5" data-testid="holiday-list">
          {holidays.map((h) => (
            <div key={h.date + h.name_ko} className="flex items-center gap-1.5 rounded-[12px] bg-inset py-1 pl-3 pr-1 text-[12px]" data-testid={`holiday-item-${h.night_off_date}`}>
              <span className="num shrink-0 whitespace-nowrap font-bold text-route">{h.date}</span>
              <span className="min-w-0 flex-1 font-bold leading-[16px]">{holidayName(h, lang)}</span>
              <span className="chip chip-warn shrink-0 whitespace-nowrap px-1.5 py-0 text-[10px]">{h.night_off_date.slice(5)} {t('team.night_off')}</span>
              <a
                href={nightOffGoogle(h)}
                target="_blank"
                rel="noreferrer"
                aria-label={`${t('cal.google_add')} · ${holidayName(h, lang)}`}
                title={t('cal.google_add')}
                data-testid={`cal-google-${h.night_off_date}`}
                className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink2 hover:text-accent"
              >
                <CalendarPlus size={16} />
              </a>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
