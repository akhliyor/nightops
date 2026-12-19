import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { teamApi } from '../../lib/api';
import { Empty } from '../../components/ui';
import { cls, copyText, csvEscape, downloadText, fmtDateISO, minutes } from '../../lib/utils';

interface Member {
  id: string; name: string; role: string; lang: string; last_seen_at?: number | null;
  done: number; total: number; skipped: number; issues: number; avg_sec: number | null; wash_seconds: number;
}

export function TeamTab() {
  const { t, lang, session, jobs, shift, rotateInvite, showToast } = useApp();
  const [members, setMembers] = useState<Member[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [rotating, setRotating] = useState(false);

  const fetchTeam = useCallback(async () => {
    if (!session || session.token === 'local') return;
    try {
      const data = await teamApi(session.token);
      if (Array.isArray(data?.members)) setMembers(data.members);
      setLoaded(true);
    } catch { setLoaded(true); }
  }, [session]);

  useEffect(() => { void fetchTeam(); }, [fetchTeam]);

  // fallback roster when offline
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

  const totals = useMemo(() => ({
    cars: roster.reduce((a, m) => a + m.done, 0),
    sec: roster.reduce((a, m) => a + m.wash_seconds, 0),
  }), [roster]);

  const inviteCode = session?.invite_code || '—';

  const shareText = () => t('team.share_text', { code: inviteCode });

  const copyCsv = () => {
    const header = ['name', 'role', 'done', 'skipped', 'issues', 'avg_min', 'wash_min', 'last_active'];
    const rows = roster.map((m) => [
      m.name, m.role, m.done, m.skipped, m.issues,
      m.avg_sec ? (m.avg_sec / 60).toFixed(1) : '',
      Math.round(m.wash_seconds / 60),
      m.last_seen_at ? new Date(m.last_seen_at).toISOString() : '',
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
    downloadText(`nightops-settlement-${fmtDateISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(t('team.exported'));
  };

  const settlementKo = () => {
    const lines = [
      `📊 NightOps 정산 요약 · ${shift?.date || fmtDateISO()}`,
      ...roster.map((m) => `• ${m.name} (${m.role === 'manager' ? '팀장' : '작업자'}): ${m.done}대 · 평균 ${m.avg_sec ? minutes(m.avg_sec) : '—'}분/대 · 문제 ${m.issues}`),
      `총 ${totals.cars}대 · 총 작업 ${Math.round(totals.sec / 60)}분`,
    ];
    return lines.join('\n');
  };

  const doRotate = async () => {
    if (rotating) return;
    setRotating(true);
    const code = await rotateInvite();
    setRotating(false);
    if (code) { showToast(`${t('team.rotated')} · ${code}`); }
  };

  if (!session) return null;

  return (
    <div className="px-4 pt-2 pb-6 max-w-4xl mx-auto">
      <h1 className="text-xl font-extrabold tracking-tight">{t('team.title')}</h1>
      <p className="text-[11px] text-ink2 mb-4">{t('team.sub')}</p>

      <div className="card p-4 mb-4 border-accent/30">
        <div className="label mb-1">{t('team.invite_code')}</div>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-4xl font-black tracking-[0.18em] text-route tabular" data-testid="team-invite-code">{inviteCode}</span>
          <div className="flex gap-2 ml-auto">
            <button className="btn-quiet !min-h-[44px] !px-3 text-xs" onClick={async () => { await copyText(inviteCode); showToast(t('team.code_copied')); }}>📋 {t('team.copy_code')}</button>
            <button className="btn-quiet !min-h-[44px] !px-3 text-xs" onClick={async () => { await copyText(shareText()); showToast(t('common.copied')); }}>🔗 {t('team.share')}</button>
            <button className="btn-quiet !min-h-[44px] !px-3 text-xs" data-testid="team-rotate" onClick={doRotate} disabled={rotating}>↻ {t('team.rotate')}</button>
          </div>
        </div>
        <p className="text-[11px] text-ink2 mt-2">{t('team.join_hint')}</p>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-4">
        <div className="card-inset p-3">
          <div className="label">{t('team.total_cars')}</div>
          <div className="text-2xl font-black tabular mt-1 text-accent">{totals.cars}</div>
        </div>
        <div className="card-inset p-3">
          <div className="label">{t('team.total_time')}</div>
          <div className="text-2xl font-black tabular mt-1">{Math.round(totals.sec / 60)}<span className="text-xs text-ink2 font-bold"> {t('common.min')}</span></div>
        </div>
      </div>

      <h2 className="label mb-2">{t('team.roster')} · {roster.length}</h2>
      {roster.length === 0 ? (
        <Empty icon="👥" title={t('team.no_members')} />
      ) : (
        <div className="card overflow-hidden mb-4">
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left text-sm min-w-[560px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-ink2 border-b border-hairline">
                  <th className="px-3 py-2.5">{t('team.name')}</th>
                  <th className="px-3 py-2.5">{t('team.role')}</th>
                  <th className="px-3 py-2.5 text-right">{t('team.done')}</th>
                  <th className="px-3 py-2.5 text-right">{t('team.avg')}</th>
                  <th className="px-3 py-2.5 text-right">{t('team.issues')}</th>
                  <th className="px-3 py-2.5 text-right">{t('team.last_active')}</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((m) => (
                  <tr key={m.id} className="border-b border-hairline/50 last:border-0" data-testid="team-member-row">
                    <td className="px-3 py-3 font-extrabold">
                      {m.name}
                      {m.id === session.id ? <span className="ml-1.5 text-[10px] text-route">({t('common.you')})</span> : null}
                    </td>
                    <td className="px-3 py-3">
                      <span className={cls('chip border', m.role === 'manager' ? 'bg-routeSoft text-route border-route/30' : 'bg-accentSoft text-accent border-accentEdge')}>
                        {m.role === 'manager' ? t('team.manager') : t('team.worker')}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-bold tabular">{m.done} / {m.total}</td>
                    <td className="px-3 py-3 text-right tabular">{m.avg_sec ? `${minutes(m.avg_sec)} ${t('common.min')}` : '—'}</td>
                    <td className="px-3 py-3 text-right tabular text-bad">{m.issues}</td>
                    <td className="px-3 py-3 text-right text-xs text-ink2 tabular">{m.last_seen_at ? new Date(m.last_seen_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h2 className="label mb-2">{t('team.settlement')}</h2>
      <div className="card p-4">
        <p className="text-[11px] text-ink2 mb-3">{t('team.settlement_sub')}</p>
        <pre className="text-xs text-ink/85 whitespace-pre-wrap font-sans leading-relaxed bg-inset rounded-[14px] p-3 mb-3">{settlementKo()}</pre>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-primary flex-1 !min-h-[48px] text-sm" data-testid="team-export-csv" onClick={copyCsv} disabled={roster.length === 0}>⬇ {t('team.export_csv')}</button>
          <button className="btn-quiet flex-1 !min-h-[48px] text-sm" data-testid="team-export-text" onClick={async () => { await copyText(settlementKo()); showToast(t('team.settlement_copied')); }} disabled={roster.length === 0}>📋 {t('team.export_text')}</button>
        </div>
      </div>
    </div>
  );
}
