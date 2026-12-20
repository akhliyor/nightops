import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Copy, FileSpreadsheet, FileText, Link2, ListChecks, LogOut, Printer, RefreshCw, Settings, Share2, TrendingUp, Users } from 'lucide-react';
import { useApp } from '../../lib/store';
import { attendanceApi, managerInviteApi, reportUrl, shareBonusApi, teamApi, teamSettingsApi } from '../../lib/api';
import { CrossfadeIcon, Empty, Sheet } from '../../components/ui';
import { AccountSettings } from '../../components/AccountSettings';
import { WorkerBadge } from '../../components/WorkerBadge';
import { HolidayCalendar } from '../../components/HolidayCalendar';
import { cls, copyText, downloadText, fmtDateISO, minutes } from '../../lib/utils';

interface Member {
  id: string; name: string; role: string; lang: string; last_seen_at?: number | null;
  done: number; total: number; skipped: number; issues: number; cant_find?: number; avg_sec: number | null; wash_seconds: number;
  issue_rate?: number; attendance?: string;
  history30?: { nights: number; cars: number; avg_sec: number | null; issues: number; issue_rate: number; weekly: Array<{ week_start: string; cars: number; avg_sec: number | null }> } | null;
}

interface AttendanceRow { session_id: string; name?: string; date: string; status: 'present' | 'sick' | 'absent' | 'none' | string; note?: string | null }

const todayKST = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const STATUS_KO: Record<string, string> = { present: '출근', sick: '병가', absent: '결근', none: '미기록' };

export function TeamTab() {
  const { t, lang, session, building, jobs, shift, rotateInvite, showToast, leaveAll, refresh } = useApp();
  const [data, setData] = useState<any | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [monthlyRate, setMonthlyRate] = useState('');
  const [dailyRate, setDailyRate] = useState('');
  const [savingRate, setSavingRate] = useState(false);
  const [reportKind, setReportKind] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [reportDay, setReportDay] = useState(todayKST());
  const [reportMonth, setReportMonth] = useState(todayKST().slice(0, 7));
  const [bonusBusy, setBonusBusy] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [managerInvite, setManagerInvite] = useState<{ code: string; link: string } | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const fetchTeam = useCallback(async () => {
    if (!session || session.token === 'local') return;
    try {
      const res = await teamApi(session.token);
      setData(res);
      if (Array.isArray(res?.members)) setMembers(res.members);
      if (res?.payroll_settings) {
        setMonthlyRate(String(res.payroll_settings.monthly_rate || ''));
        setDailyRate(String(res.payroll_settings.daily_rate || ''));
      }
      setLoaded(true);
    } catch { setLoaded(true); }
  }, [session]);

  useEffect(() => { void fetchTeam(); }, [fetchTeam, shift?.id, jobs.length]);

  const roster: Member[] = useMemo(() => {
    if (members.length) return members;
    if (!session) return [];
    const mine = jobs.filter((j) => j.assigned_worker_id === session.id || !j.assigned_worker_id);
    const done = mine.filter((j) => j.status === 'done');
    const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    return [{
      id: session.id, name: session.name, role: session.role, lang: session.lang, last_seen_at: Date.now(),
      done: done.length, total: mine.length,
      skipped: mine.filter((j) => j.status === 'skipped').length,
      issues: mine.filter((j) => j.status === 'issue').length,
      avg_sec: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
      wash_seconds: durs.reduce((a, b) => a + b, 0),
    }];
  }, [members, session, jobs]);

  const workers = useMemo(() => members.filter((m) => m.role === 'worker'), [members]);
  const workerCountLive = data?.referral?.worker_count ?? workers.length;
  // Zeigarnik #10302 — 3-step manager setup progress (Building ✓ · Shift ✓ · Invite 1st Worker →)
  const setupSteps = [
    { key: 'building', done: !!building && (building.floors?.length || 0) > 0, label: t('team.setup_building') },
    { key: 'shift', done: !!shift, label: t('team.setup_shift') },
    { key: 'invite', done: workerCountLive >= 1, label: t('team.setup_invite') },
  ];
  const setupDoneCount = setupSteps.filter((s) => s.done).length;
  const setupNext = setupSteps.find((s) => !s.done)?.key || null;
  const totals = useMemo(() => ({
    cars: roster.reduce((a, m) => a + m.done, 0),
    sec: roster.reduce((a, m) => a + m.wash_seconds, 0),
  }), [roster]);

  const inviteCode = session?.invite_code || '—';
  const referral = data?.referral || { bonus_slots: 0, max_workers: 5, worker_count: workers.length, free_slots: 5, referral_code: '', referral_link: `https://nightops.useclasspilot.com/?ref=${String(session?.company_id || '').slice(-8).toUpperCase()}` };
  const payrollSettings = data?.payroll_settings || { monthly_rate: 0, daily_rate: 0 };

  // Attendance (today's per-worker status + month rows)
  const attendanceToday: Record<string, string> = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of (data?.attendance?.today || []) as AttendanceRow[]) map[a.session_id] = a.status;
    return map;
  }, [data]);
  const attendanceMonth: AttendanceRow[] = (data?.attendance?.month || []) as AttendanceRow[];

  const payroll = useMemo(() => {
    const monthly = Number(payrollSettings.monthly_rate) || 0;
    const daily = Number(payrollSettings.daily_rate) || (monthly > 0 ? Math.round(monthly / 26) : 0);
    const month = (data?.month?.month || todayKST().slice(0, 7)) + '-';
    return workers.map((w) => {
      const rows = attendanceMonth.filter((a) => a.session_id === w.id && a.date.startsWith(month));
      const present = rows.filter((a) => a.status === 'present').length;
      const sick = rows.filter((a) => a.status === 'sick').length;
      const absent = rows.filter((a) => a.status === 'absent').length;
      const base = monthly > 0 ? monthly : daily * (present + sick + absent);
      const deduction = (sick + absent) * daily;
      return { id: w.id, name: w.name, present, sick, absent, monthly, daily, deduction, net: Math.max(0, base - deduction) };
    });
  }, [workers, attendanceMonth, payrollSettings, data]);

  // Optimistic attendance: flip the status chip + payroll counts in 0 ms on tap, then persist
  // in the background. Only a failed request rolls that worker's row back (latest tap wins).
  const attSeq = useRef<Record<string, number>>({});
  const saveAttendance = (workerId: string, status: 'present' | 'sick' | 'absent') => {
    if (!session) return;
    const date = todayKST();
    const workerName = workers.find((w) => w.id === workerId)?.name || roster.find((m) => m.id === workerId)?.name || 'Crew';
    const todayRows = (data?.attendance?.today || []) as AttendanceRow[];
    const monthRows = (data?.attendance?.month || []) as AttendanceRow[];
    const prevToday = todayRows.find((a) => a.session_id === workerId) || null;
    const prevMonth = monthRows.find((a) => a.session_id === workerId && a.date === date) || null;
    const seq = (attSeq.current[workerId] || 0) + 1;
    attSeq.current[workerId] = seq;
    setData((prev: any) => {
      if (!prev) return prev;
      const att = prev.attendance || {};
      const tRows: AttendanceRow[] = [...(att.today || [])];
      const ti = tRows.findIndex((a) => a.session_id === workerId);
      if (ti >= 0) tRows[ti] = { ...tRows[ti], status };
      else tRows.push({ session_id: workerId, name: workerName, date, status });
      const mRows: AttendanceRow[] = [...(att.month || [])];
      const mi = mRows.findIndex((a) => a.session_id === workerId && a.date === date);
      if (mi >= 0) mRows[mi] = { ...mRows[mi], status };
      else mRows.push({ session_id: workerId, name: workerName, date, status });
      return { ...prev, attendance: { ...att, today: tRows, month: mRows } };
    });
    void attendanceApi(session.token, { session_id: workerId, date, status })
      .then(() => {
        if (attSeq.current[workerId] === seq) showToast(`${t('team.attendance')} · ${STATUS_KO[status]}`);
      })
      .catch((e: any) => {
        if (attSeq.current[workerId] === seq) {
          setData((prev: any) => {
            if (!prev) return prev;
            const att = prev.attendance || {};
            let tRows: AttendanceRow[] = [...(att.today || [])];
            if (prevToday) tRows = tRows.map((a) => (a.session_id === workerId ? { ...prevToday } : a));
            else tRows = tRows.filter((a) => a.session_id !== workerId);
            let mRows: AttendanceRow[] = [...(att.month || [])];
            if (prevMonth) mRows = mRows.map((a) => ((a.session_id === workerId && a.date === date) ? { ...prevMonth } : a));
            else mRows = mRows.filter((a) => !(a.session_id === workerId && a.date === date));
            return { ...prev, attendance: { ...att, today: tRows, month: mRows } };
          });
        }
        showToast(e?.message || t('auth.error'));
      });
  };

  const saveRates = async () => {
    if (!session || savingRate) return;
    setSavingRate(true);
    try {
      await teamSettingsApi(session.token, { monthly_rate: Number(monthlyRate) || 0, daily_rate: Number(dailyRate) || 0 });
      showToast(t('team.rate_saved'));
      await fetchTeam();
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally { setSavingRate(false); }
  };

  const shareBonus = async () => {
    if (!session || bonusBusy) return;
    setBonusBusy(true);
    try {
      const res = await shareBonusApi(session.token);
      await copyText(referral.referral_link);
      showToast(res.newly_granted ? t('team.share_unlocked') : t('team.referral_copied'));
      await fetchTeam();
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally { setBonusBusy(false); }
  };

  const createManagerInvite = async () => {
    if (!session || inviteBusy) return;
    setInviteBusy(true);
    try {
      const res = await managerInviteApi(session.token);
      setManagerInvite({ code: res.code, link: res.link });
      await copyText(res.link);
      showToast(t('common.copied'));
      await fetchTeam();
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally { setInviteBusy(false); }
  };

  const doRotate = async () => {
    if (rotating) return;
    setRotating(true);
    const code = await rotateInvite();
    setRotating(false);
    if (code) { showToast(`${t('team.rotated')} · ${code}`); void fetchTeam(); }
  };

  const copyCsv = () => {
    const header = ['name', 'role', 'done', 'skipped', 'issues', 'avg_min', 'wash_min', 'last_active'];
    const rows = roster.map((m) => [
      m.name, m.role, m.done, m.skipped, m.issues,
      m.avg_sec ? (m.avg_sec / 60).toFixed(1) : '',
      Math.round(m.wash_seconds / 60),
      m.last_seen_at ? new Date(m.last_seen_at).toISOString() : '',
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadText(`NightOps_Report_${fmtDateISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(t('team.exported'));
  };

  const reportPeriod = reportKind === 'daily' ? reportDay : reportKind === 'weekly' ? weekStartOf(reportDay) : reportMonth;
  const shiftReportDay = (delta: number) => {
    if (reportKind === 'monthly') {
      const [y, m] = reportMonth.split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 1 + delta, 1));
      setReportMonth(d.toISOString().slice(0, 7));
      return;
    }
    const step = reportKind === 'weekly' ? 7 : 1;
    const d = new Date(`${reportDay}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta * step);
    setReportDay(d.toISOString().slice(0, 10));
  };

  if (!session) return null;

  const trendDays = (data?.history30?.days || []) as Array<{ date: string; total: number; done: number; avg_sec: number | null }>;
  const last30 = trendDays.slice(-30);
  const maxCars = Math.max(1, ...last30.map((d) => d.total || 0));

  return (
    <div className="px-4 pt-2 pb-6 max-w-4xl mx-auto">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('team.title')}</h1>
          <p className="text-[11px] text-ink2">{t('team.sub')}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn-quiet whitespace-nowrap !min-h-[44px] !px-3 text-[12px]" data-testid="team-open-settings" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} /> {t('team.open_settings')}
          </button>
          <button type="button" className="btn-danger !min-h-[44px] !px-3 text-[12px]" data-testid="team-logout" onClick={() => void leaveAll()}>
            <LogOut size={14} /> {t('team.logout')}
          </button>
        </div>
      </div>

      {/* Zeigarnik #10302 — clean 3-step setup progress bar */}
      <div className="card p-4 sm:p-5 mb-5" data-testid="team-setup-progress" data-done={setupDoneCount} data-total={3}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[12.5px] font-bold"><ListChecks size={14} className="text-accent" /> {t('team.setup_progress')}</div>
          <span className="num chip bg-inset text-[10.5px] font-bold text-ink2" data-testid="setup-count">
            {setupDoneCount}/3{setupDoneCount === 3 ? ` · ${t('team.setup_ready')}` : ''}
          </span>
        </div>
        <div className="bar mb-2.5"><i style={{ width: `${Math.round((setupDoneCount / 3) * 100)}%` }} /></div>
        <div className="flex flex-wrap items-center gap-1.5">
          {setupSteps.map((s, i) => {
            const isNext = s.key === setupNext;
            const canTap = isNext && s.key === 'invite';
            return (
              <React.Fragment key={s.key}>
                {i > 0 && <span className="text-[11px] font-bold text-ink3" aria-hidden>·</span>}
                <button
                  type="button"
                  data-testid={`setup-step-${s.key}`}
                  data-state={s.done ? 'done' : isNext ? 'next' : 'todo'}
                  onClick={canTap ? async () => { await copyText(inviteCode); showToast(t('team.code_copied')); } : undefined}
                  className={cls(
                    'inline-flex min-h-[44px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-bold',
                    s.done ? 'border-accent/30 bg-accentSoft text-accent' : isNext ? 'border-accent bg-accent text-white tap' : 'border-hairline bg-inset text-ink2',
                    !canTap && 'cursor-default',
                  )}
                >
                  {s.label} {s.done ? <Check size={12} /> : isNext ? <span aria-hidden>→</span> : null}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        {setupDoneCount < 3 && <p className="mt-2 text-[10.5px] text-ink3">{t('team.setup_sub')}</p>}
      </div>

      {/* invite code */}
      <div className="card p-4 sm:p-5 mb-5 border-accent/30">
        <div className="label mb-1">{t('team.invite_code')}</div>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-4xl font-bold tracking-[0.18em] text-route tabular" data-testid="team-invite-code">{inviteCode}</span>
          <div className="flex gap-2 ml-auto flex-wrap">
            <button className="btn-quiet !min-h-[44px] whitespace-nowrap !px-3 text-xs" data-testid="team-copy-code" data-allow-wrap="true" onClick={async () => { await copyText(inviteCode); showToast(t('team.code_copied')); setCodeCopied(true); setTimeout(() => setCodeCopied(false), 1500); }}><CrossfadeIcon on={codeCopied} from={<Copy size={14} />} to={<Check size={14} className="text-accent" />} /> {t('team.copy_code')}</button>
            <button className="btn-quiet !min-h-[44px] !px-3 text-xs" onClick={async () => { await copyText(t('team.share_text', { code: inviteCode })); showToast(t('common.copied')); }}><Link2 size={12} /> {t('team.share')}</button>
            <button className="btn-quiet !min-h-[44px] !px-3 text-xs" data-testid="team-rotate" onClick={doRotate} disabled={rotating}><RefreshCw size={12} /> {t('team.rotate')}</button>
          </div>
        </div>
        <p className="text-[11px] text-ink2 mt-2">{t('team.join_hint')}</p>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-4">
        <div className="card-inset p-3">
          <div className="label">{t('team.total_cars')}</div>
          <div className="text-2xl font-bold tabular mt-1 text-accent">{totals.cars}</div>
        </div>
        <div className="card-inset p-3">
          <div className="label">{t('team.total_time')}</div>
          <div className="text-2xl font-bold tabular mt-1">{Math.round(totals.sec / 60)}<span className="text-xs text-ink2 font-bold"> {t('common.min')}</span></div>
        </div>
      </div>

      {/* ── 5 FREE + 3 AFFILIATE SLOTS ── */}
      <h2 className="label mb-2">{t('team.affiliate')}</h2>
      <div className="card p-4 sm:p-5 mb-5" data-testid="team-affiliate" data-bonus-slots={referral.bonus_slots} data-max-workers={referral.max_workers}>
        <p className="text-[12px] text-ink2 mb-3">{t('team.affiliate_sub')}</p>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div className="card-inset p-3 text-center">
            <div className="t-micro text-ink3">{t('team.free_plan')}</div>
            <div className="num text-[22px] font-bold mt-0.5">{referral.free_slots ?? 5}</div>
          </div>
          <div className="card-inset p-3 text-center">
            <div className="t-micro text-ink3">{t('team.slots_used')}</div>
            <div className="num text-[22px] font-bold mt-0.5 text-route" data-testid="team-workers-used">{referral.worker_count ?? workers.length} <span className="text-xs text-ink3">/ {referral.max_workers ?? 5}</span></div>
          </div>
          <div className="card-inset p-3 text-center">
            <div className="t-micro text-ink3">{t('team.bonus_slots')}</div>
            <div className="num text-[22px] font-bold mt-0.5 text-accent" data-testid="team-bonus-slots">+{referral.bonus_slots ?? 0}</div>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className="btn-primary whitespace-nowrap !min-h-[46px] w-full sm:flex-1 !px-3 !text-[13px]" data-testid="team-share-bonus" onClick={shareBonus} disabled={bonusBusy}>
            <Share2 size={14} className="shrink-0" /> {(referral.bonus_slots ?? 0) >= 3 ? t('team.copy_referral') : t('team.share_unlock')}
          </button>
          <button type="button" className="btn-quiet whitespace-nowrap !min-h-[46px] w-full sm:flex-1 !px-3 !text-[13px]" data-testid="team-manager-invite" onClick={createManagerInvite} disabled={inviteBusy}>
            <Users size={14} className="shrink-0" /> {t('team.invite_manager')}
          </button>
        </div>
        {managerInvite && (
          <div className="mt-2 rounded-[12px] border border-route/30 bg-routeSoft px-3 py-2 text-[11.5px]" data-testid="team-manager-invite-link">
            <span className="font-bold text-route">{managerInvite.code}</span> · <span className="break-all text-ink2">{managerInvite.link}</span>
          </div>
        )}
        <p className="text-[10.5px] text-ink3 mt-2">{t('team.referral_hint', { code: referral.referral_code || '—' })}</p>
      </div>

      {/* ── REPORTS (Daily / Weekly / Monthly × Excel / HWPX / PDF) ── */}
      <h2 className="label mb-2">{t('team.reports')}</h2>
      <div className="card p-4 sm:p-5 mb-5" data-testid="team-reports">
        <p className="text-[12px] text-ink2 mb-3">{t('team.reports_sub')}</p>
        <div className="mb-3 grid grid-cols-3 gap-1.5">
          {(['daily', 'weekly', 'monthly'] as const).map((k) => (
            <button
              key={k}
              type="button"
              data-testid={`report-kind-${k}`}
              onClick={() => setReportKind(k)}
              aria-pressed={reportKind === k}
              className={cls('min-h-[44px] rounded-[13px] border text-[12.5px] font-bold', reportKind === k ? 'border-accent bg-accent text-white' : 'border-hairline bg-inset text-ink2')}
            >
              {k === 'daily' ? t('team.report_daily') : k === 'weekly' ? t('team.report_weekly') : t('team.report_monthly')}
            </button>
          ))}
        </div>
        <div className="mb-3 flex items-center gap-2">
          <button type="button" className="btn-quiet !min-h-[44px] !min-w-[44px] !px-3" onClick={() => shiftReportDay(-1)} aria-label={lang === 'ko' ? '이전 기간' : 'Oldingi davr'}><ChevronLeft size={14} /></button>
          {reportKind === 'monthly' ? (
            <input type="month" className="field flex-1 text-center font-bold" aria-label={t('team.reports')} data-testid="report-period" value={reportMonth} onChange={(e) => setReportMonth(e.target.value || todayKST().slice(0, 7))} />
          ) : (
            <input type="date" className="field flex-1 text-center font-bold" aria-label={t('team.reports')} data-testid="report-period" value={reportKind === 'weekly' ? weekStartOf(reportDay) : reportDay} onChange={(e) => setReportDay(e.target.value || todayKST())} />
          )}
          <button type="button" className="btn-quiet !min-h-[44px] !min-w-[44px] !px-3" onClick={() => shiftReportDay(1)} aria-label={lang === 'ko' ? '다음 기간' : 'Keyingi davr'}><ChevronRight size={14} /></button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <a
            className="btn-primary whitespace-nowrap !min-h-[50px] !px-3 !text-[13px]"
            data-testid="report-xlsx"
            href={reportUrl(session.token, reportKind, 'xlsx', reportPeriod, false, lang)}
            download
            onClick={() => showToast(t('team.report_ready'))}
          >
            <FileSpreadsheet size={16} /> {t('team.dl_excel')}
          </a>
          <a
            className="btn-primary whitespace-nowrap !min-h-[50px] !px-3 !text-[13px]"
            data-testid="report-hwpx"
            href={reportUrl(session.token, reportKind, 'hwpx', reportPeriod, false, lang)}
            download
            onClick={() => showToast(t('team.report_ready'))}
          >
            <FileText size={16} /> {t('team.dl_hwpx')}
          </a>
          <a
            className="btn-primary whitespace-nowrap !min-h-[50px] !px-3 !text-[13px]"
            data-testid="report-pdf"
            href={reportUrl(session.token, reportKind, 'pdf', reportPeriod, false, lang)}
            download
            onClick={() => showToast(t('team.report_ready'))}
          >
            <FileText size={16} /> {t('team.dl_pdf')}
          </a>
          <a
            className="btn-quiet whitespace-nowrap !min-h-[50px] !px-3 !text-[13px]"
            data-testid="report-print"
            href={reportUrl(session.token, reportKind, 'html', reportPeriod, true, lang)}
            target="_blank"
            rel="noreferrer"
            onClick={() => showToast(t('team.report_ready'))}
          >
            <Printer size={16} /> {t('team.dl_print')}
          </a>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-ink3"><CalendarDays size={12} /> {reportKind === 'daily' ? reportPeriod : reportKind === 'weekly' ? `${reportPeriod} – ${addDaysISO(reportPeriod, 6)}` : reportPeriod}</p>
      </div>

      {/* ── WORKER KPI DASHBOARD ── */}
      <h2 className="label mb-2">{t('team.kpi')} · {roster.length}</h2>
      {roster.length === 0 ? (
        <Empty icon={<Users size={20} />} title={t('team.no_members')} />
      ) : (
        <>
          {/* mobile (< sm): stacked per-worker KPI cards — 100% width, zero horizontal scroll */}
          <div className="mb-5 space-y-2.5 sm:hidden" data-testid="team-kpi-cards">
            {roster.map((m) => (
              <div key={m.id} className="card p-3.5" data-testid="team-kpi-card" data-kpi-worker={m.id}>
                <div className="flex items-start gap-2.5">
                  <WorkerBadge name={m.name} seed={m.id} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="truncate text-[14px] font-bold leading-[19px]">{m.name}</span>
                      {m.id === session.id ? <span className="text-[10px] text-route">({t('common.you')})</span> : null}
                      <span className={cls('chip border px-1.5 py-0 text-[9.5px]', m.role === 'manager' ? 'bg-routeSoft text-route border-route/30' : 'bg-accentSoft text-accent border-accentEdge')}>
                        {m.role === 'manager' ? t('team.manager') : t('team.worker')}
                      </span>
                    </div>
                    {m.history30 ? (
                      <div className="t-caption mt-0.5 text-ink3">30d · {m.history30.nights} {t('team.nights')} · {m.history30.cars} {t('common.cars')} · {m.history30.avg_sec ? minutes(m.history30.avg_sec) : '—'} {t('common.min')}</div>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-2.5 rounded-[14px] border border-hairline bg-inset px-2.5 py-2.5">
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.cars_night')}</div>
                    <div className="num mt-0.5 text-[15px] font-bold leading-[20px] text-ink" data-testid="kpi-card-cars">{m.done}<span className="text-[11px] font-semibold text-ink3"> / {m.total}</span></div>
                  </div>
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.avg_min')}</div>
                    <div className="num mt-0.5 text-[15px] font-bold leading-[20px] text-ink" data-testid="kpi-card-avg">{m.avg_sec ? `${minutes(m.avg_sec)} ${t('common.min')}` : '—'}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.issue_rate')}</div>
                    <div className="num mt-0.5 text-[15px] font-bold leading-[20px] text-ink" data-testid="kpi-card-rate">{Number(m.issue_rate || 0).toFixed(1)}%</div>
                  </div>
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.issues')}</div>
                    <div className="num mt-0.5 text-[15px] font-bold leading-[20px] text-bad" data-testid="kpi-card-issues">{m.issues}</div>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="t-caption text-ink3">{t('team.trend30')}</span>
                  <WeeklyTrend weekly={m.history30?.weekly || []} />
                </div>
              </div>
            ))}
          </div>
          {/* desktop / tablet: wide KPI table (unchanged) */}
          <div className="card hidden overflow-hidden sm:block mb-5" data-testid="team-kpi-table-wrap">
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full min-w-[min(600px,100%)] text-left text-sm" data-testid="team-kpi-table">
                <caption className="sr-only">{t('team.kpi')}</caption>
                <thead>
                  <tr className="border-b border-hairline text-[11px] font-semibold text-ink2">
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5">{t('team.name')}</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t('team.cars_night')}</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t('team.avg_min')}</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t('team.issue_rate')}</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t('team.issues')}</th>
                    <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t('team.trend30')}</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((m) => (
                    <tr key={m.id} className="border-b border-hairline/50 last:border-0" data-testid="team-member-row">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <WorkerBadge name={m.name} seed={m.id} size="xs" />
                          <span className="font-bold">{m.name}</span>
                          {m.id === session.id ? <span className="text-[10px] text-route">({t('common.you')})</span> : null}
                          <span className={cls('chip border px-1.5 py-0 text-[9.5px]', m.role === 'manager' ? 'bg-routeSoft text-route border-route/30' : 'bg-accentSoft text-accent border-accentEdge')}>
                            {m.role === 'manager' ? t('team.manager') : t('team.worker')}
                          </span>
                        </div>
                        {m.history30 ? (
                          <div className="t-caption mt-1 text-ink3">30d · {m.history30.nights} {t('team.nights')} · {m.history30.cars} {t('common.cars')} · {m.history30.avg_sec ? minutes(m.history30.avg_sec) : '—'} {t('common.min')}</div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular">{m.done}<span className="text-[11px] font-bold text-ink3"> / {m.total}</span></td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular">{m.avg_sec ? `${minutes(m.avg_sec)} ${t('common.min')}` : '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular">{Number(m.issue_rate || 0).toFixed(1)}%</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular text-bad">{m.issues}</td>
                      <td className="px-3 py-3">
                        <WeeklyTrend weekly={m.history30?.weekly || []} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 30-day trend chart */}
      <div className="card p-4 sm:p-5 mb-5" data-testid="team-trend-30">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[13px] font-bold"><TrendingUp size={14} className="text-accent" /> {t('team.trend30')}</div>
          <span className="t-caption text-ink3">{t('team.trend_sub')}</span>
        </div>
        {last30.length === 0 ? (
          <p className="t-caption mt-3 text-ink3">{t('team.trend_empty')}</p>
        ) : (
          <div className="mt-3 flex h-24 items-end gap-1" data-testid="trend-bars">
            {last30.map((d) => (
              <div key={d.date} className="group relative flex-1" title={`${d.date} · ${d.done}/${d.total}`}>
                <div className="w-full rounded-t-[4px] bg-ink3/25" style={{ height: `${Math.max(4, Math.round(((d.total || 0) / maxCars) * 88))}px` }}>
                  <div className="w-full rounded-t-[4px] bg-accent" style={{ height: `${Math.round(((d.done || 0) / Math.max(1, d.total || 0)) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
        {(data?.history30?.worker_totals || []).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(data.history30.worker_totals as any[]).map((w) => (
              <span key={w.id} className="chip bg-inset text-ink2">{w.name} · {w.cars} {t('common.cars')} · {w.avg_sec ? minutes(w.avg_sec) : '—'}{t('common.min')} · {w.issue_rate}%</span>
            ))}
          </div>
        )}
      </div>

      {/* ── ATTENDANCE & SALARY ── */}
      <h2 className="label mb-2">{t('team.attendance')} · {t('team.payroll')}</h2>
      <div className="card p-4 sm:p-5 mb-5" data-testid="team-attendance-card">
        <p className="text-[12px] text-ink2 mb-3">{t('team.attendance_sub')}</p>
        {workers.length === 0 ? (
          <p className="t-caption text-ink3 mb-3">{t('team.no_workers')}</p>
        ) : (
          <div className="space-y-2 mb-4">
            {workers.map((w) => {
              const cur = attendanceToday[w.id] || 'none';
              return (
                <div key={w.id} className="flex flex-wrap items-center gap-2 rounded-[14px] border border-hairline bg-inset p-2.5" data-testid={`attendance-row-${w.id}`}>
                  <WorkerBadge name={w.name} seed={w.id} size="sm" showName />
                  <span className="chip chip-grey px-2 py-0.5 text-[10px]">{cur === 'none' ? t('team.not_recorded') : cur === 'present' ? t('team.present') : cur === 'sick' ? t('team.sick') : t('team.absent')}</span>
                  <div className="ml-auto flex gap-1.5">
                    {(['present', 'sick', 'absent'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        data-testid={`attendance-${w.id}-${st}`}
                        onClick={() => saveAttendance(w.id, st)}
                        className={cls(
                          'tap min-h-[44px] rounded-full border px-3 text-[11.5px] font-bold',
                          cur === st
                            ? st === 'present' ? 'border-accent bg-accent text-white' : st === 'sick' ? 'border-warn bg-warn text-white' : 'border-bad bg-bad text-white'
                            : 'border-hairline bg-card text-ink2',
                        )}
                      >
                        {st === 'present' ? t('team.present') : st === 'sick' ? t('team.sick') : t('team.absent')}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 mb-2">
          <div>
            <label className="label block mb-1" htmlFor="salary-monthly-input">{t('team.monthly_rate')}</label>
            <input id="salary-monthly-input" className="field tabular" aria-label={t('team.monthly_rate')} inputMode="numeric" data-testid="salary-monthly-input" placeholder="3,000,000" value={monthlyRate} onChange={(e) => setMonthlyRate(e.target.value.replace(/[^0-9]/g, ''))} />
          </div>
          <div>
            <label className="label block mb-1" htmlFor="salary-daily-input">{t('team.daily_rate')}</label>
            <input id="salary-daily-input" className="field tabular" aria-label={t('team.daily_rate')} inputMode="numeric" data-testid="salary-daily-input" placeholder={t('team.daily_auto')} value={dailyRate} onChange={(e) => setDailyRate(e.target.value.replace(/[^0-9]/g, ''))} />
          </div>
        </div>
        <button type="button" className="btn-quiet mb-4 w-full !min-h-[44px] text-[13px]" data-testid="salary-save" onClick={saveRates} disabled={savingRate}>
          {savingRate ? t('common.loading') : t('team.save_rate')}
        </button>

        <div className="t-micro mb-1.5 text-ink3">{t('team.payroll_sub')}</div>
        {/* mobile: stacked per-worker cards — salaries & deductions never wrap mid-number */}
        {payroll.length === 0 ? (
          <p className="px-2 py-3 text-center text-[12.5px] text-ink3 sm:hidden">{t('team.no_workers')}</p>
        ) : (
          <div className="space-y-2 sm:hidden" data-testid="payroll-cards">
            {payroll.map((p) => (
              <div key={p.id} className="rounded-[14px] border border-hairline bg-inset p-3" data-testid="payroll-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-bold text-ink">{p.name}</div>
                    <div className="t-caption mt-1 text-ink3">{t('team.monthly_rate')}</div>
                    <div className="num whitespace-nowrap text-[13px] font-semibold text-ink">{p.monthly ? won(p.monthly) : '—'}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="t-caption text-ink2">{t('team.net')}</div>
                    <div className="num whitespace-nowrap text-[18px] font-bold leading-[24px] text-accent" data-testid="payroll-card-net">{won(p.net)}</div>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-hairline pt-2.5">
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.present')}</div>
                    <div className="num mt-0.5 whitespace-nowrap text-[14px] font-bold text-ink">{p.present}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.sick')}</div>
                    <div className="num mt-0.5 whitespace-nowrap text-[14px] font-bold text-warn">{p.sick}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="t-caption text-ink3">{t('team.absent')}</div>
                    <div className="num mt-0.5 whitespace-nowrap text-[14px] font-bold text-bad">{p.absent}</div>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-hairline/60 pt-2">
                  <span className="t-caption whitespace-nowrap text-ink3">{t('team.deduction')}</span>
                  <span className="num whitespace-nowrap text-[13px] font-bold text-bad" data-testid="payroll-card-deduction">-{won(p.deduction)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {/* desktop / tablet: full table in a horizontal scroller; every cell stays on one line */}
        <div className="hidden overflow-x-auto scrollbar-none sm:block">
          <table className="w-full min-w-[min(620px,100%)] text-left text-[12.5px]" data-testid="payroll-table">
            <caption className="sr-only">{t('team.payroll_sub')}</caption>
            <thead>
              <tr className="border-b border-hairline text-[11px] font-semibold text-ink2">
                <th scope="col" className="whitespace-nowrap px-2 py-2">{t('team.name')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.monthly_rate')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.present')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.sick')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.absent')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.deduction')}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{t('team.net')}</th>
              </tr>
            </thead>
            <tbody>
              {payroll.length === 0 ? (
                <tr><td colSpan={7} className="px-2 py-3 text-center text-ink3">{t('team.no_workers')}</td></tr>
              ) : payroll.map((p) => (
                <tr key={p.id} className="border-b border-hairline/50 last:border-0" data-testid="payroll-row">
                  <td className="whitespace-nowrap px-2 py-2.5 font-bold">{p.name}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right">{p.monthly ? won(p.monthly) : '—'}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right">{p.present}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right text-warn">{p.sick}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right text-bad">{p.absent}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right text-bad" data-testid="payroll-deduction">-{won(p.deduction)}</td>
                  <td className="num whitespace-nowrap px-2 py-2.5 text-right font-bold text-accent" data-testid="payroll-net">{won(p.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── KOREAN PUBLIC HOLIDAY CALENDAR + 1-TAP CALENDAR SYNC ── */}
      <HolidayCalendar prefix="team" />

      <div className="mb-4 flex items-center justify-between px-1 text-[11.5px] text-ink3">
        <span>NightOps v3.0.13</span>
        <button className="tap-text font-semibold underline underline-offset-2" onClick={copyCsv}>{t('team.export_csv')}</button>
      </div>

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title={t('settings.title')} maxW="max-w-lg">
        <p className="t-caption -mt-2 mb-3 text-ink2">{t('settings.sub')}</p>
        <AccountSettings onClose={() => setSettingsOpen(false)} />
      </Sheet>
    </div>
  );
}

function weekStartOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

function addDaysISO(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Tiny weekly-rotation sparkline: avg min/car per week (bars) + car counts. */
function WeeklyTrend({ weekly }: { weekly: Array<{ week_start: string; cars: number; avg_sec: number | null }> }) {
  if (!weekly || weekly.length === 0) return <span className="text-[11px] text-ink3">—</span>;
  const maxAvg = Math.max(60, ...weekly.map((w) => w.avg_sec || 0));
  return (
    <div className="flex items-end justify-end gap-1" data-testid="weekly-trend">
      {weekly.slice(-4).map((w) => {
        const h = Math.max(4, Math.round(((w.avg_sec || 0) / maxAvg) * 26));
        const good = (w.avg_sec || 0) > 0 && (w.avg_sec || 0) <= 13.8 * 60;
        return (
          <div key={w.week_start} className="flex flex-col items-center" title={`${w.week_start} · ${w.cars}대 · ${w.avg_sec ? (w.avg_sec / 60).toFixed(1) : '—'}분`}>
            <div className={cls('w-2.5 rounded-t-[3px]', good ? 'bg-accent' : 'bg-warn')} style={{ height: `${h}px` }} />
            <span className="num mt-0.5 text-[8.5px] font-bold text-ink3">{w.cars}</span>
          </div>
        );
      })}
    </div>
  );
}
