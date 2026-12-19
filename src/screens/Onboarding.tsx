import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Check, ChevronRight, ClipboardList, Crosshair, Search, ShieldAlert } from 'lucide-react';
import { useApp } from '../lib/store';
import { BUILDING_CATALOG, COMPANY_PRESETS, ZENITH_SLUG, buildingSearchText } from '../shared/catalog';
import type { Role } from '../shared/types';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { BrandMark, LangPill, ThemeToggle, Toast } from '../components/ui';
import { cls } from '../lib/utils';
import { clearSignupPrefs, readSignupPrefs } from '../lib/signup';

type Step = 'join' | 'company' | 'building' | 'role' | 'name';
const STEPS: Step[] = ['company', 'building', 'role', 'name'];

export function Onboarding({ inviteMode = false }: { inviteMode?: boolean }) {
  const { t, lang, onboard, join, authUser, logoutAuth, showToast } = useApp();
  // Sign-up role picked on the Auth screen (persisted across OAuth) → land directly in that setup.
  const pref = useMemo(() => readSignupPrefs(), []);
  const prefRole: Role | null = pref?.role ?? null;
  const prefCode = (pref?.code || '').trim().toUpperCase();
  const flowSteps: Step[] = inviteMode
    ? STEPS
    : prefRole === 'worker' && prefCode
      ? ['join', 'company', 'building', 'name']
      : prefRole
        ? ['company', 'building', 'name']
        : STEPS;
  const [step, setStep] = useState<Step>(inviteMode ? 'name' : prefRole === 'worker' && prefCode ? 'join' : 'company');
  const [role, setRole] = useState<Role>(prefRole || 'worker');
  const [companyKey, setCompanyKey] = useState<string>('');
  const [companyCustom, setCompanyCustom] = useState('');
  const [buildingSlug, setBuildingSlug] = useState<string>('');
  const [buildingSearch, setBuildingSearch] = useState('');
  const [customName, setCustomName] = useState('');
  const [customLevels, setCustomLevels] = useState(3);
  const [name, setName] = useState(authUser?.name || '');
  const [code, setCode] = useState(prefCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildings = useMemo(() => {
    const q = buildingSearch.trim().toLowerCase();
    const list = q ? BUILDING_CATALOG.filter((b) => buildingSearchText(b).includes(q)) : BUILDING_CATALOG;
    return [...list].sort((a, b) => (a.slug === ZENITH_SLUG ? -1 : b.slug === ZENITH_SLUG ? 1 : 0));
  }, [buildingSearch]);

  const chosenCompany = useMemo(() => {
    if (companyCustom.trim()) return { presetKey: undefined, name: companyCustom.trim() };
    const p = COMPANY_PRESETS.find((c) => c.key === companyKey);
    if (p) return { presetKey: p.key, name: undefined };
    return { presetKey: undefined, name: undefined };
  }, [companyKey, companyCustom]);

  const stepIdx = flowSteps.indexOf(step);

  const next = () => setStep(flowSteps[Math.min(flowSteps.length - 1, stepIdx + 1)]);
  const back = () => setStep(flowSteps[Math.max(0, stepIdx - 1)]);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await onboard({
        role, name: name.trim() || (role === 'manager' ? '팀장님' : 'Ishchi'), lang,
        company: chosenCompany,
        building: buildingSlug ? { slug: buildingSlug } : { name: customName.trim() || 'Bizning bino', levels: customLevels },
      });
      clearSignupPrefs();
    } catch (e: any) {
      setError(e?.message || t('auth.error'));
    } finally { setBusy(false); }
  };

  const submitJoin = async () => {
    if (!code.trim()) return;
    setBusy(true); setError(null);
    try {
      const res = await join(code, name.trim() || 'Ishchi');
      if (res === 'invalid') setError(t('onb.code_invalid'));
      else clearSignupPrefs();
    } catch (e: any) {
      setError(e?.status === 404 ? t('onb.code_invalid') : (e?.message || t('auth.error')));
    } finally { setBusy(false); }
  };

  const canNextCompany = !!companyKey || !!companyCustom.trim();
  const canNextBuilding = !!buildingSlug || !!customName.trim();
  const isJoinView = inviteMode || step === 'join';
  const stepTitle = isJoinView
    ? t('onb.name_title')
    : step === 'company' ? t('onb.company_title')
      : step === 'building' ? t('onb.building_title')
        : step === 'role' ? t('onb.role_title')
          : t('onb.name_title');
  const stepKicker = inviteMode
    ? t('onb.code_title')
    : step === 'join' ? t('onb.code_title')
      : `${t(step === 'company' ? 'onb.step_company' : step === 'building' ? 'onb.step_building' : step === 'role' ? 'onb.step_role' : 'onb.step_name')} · ${stepIdx + 1}/${flowSteps.length}`;

  return (
    <div className="appframe" data-testid="onboarding">
      <header className="glassbar sticky top-0 z-20 border-b px-4 pb-2.5 pt-3" style={{ paddingTop: 'max(env(safe-area-inset-top), 12px)' }}>
        <div className="mx-auto flex w-full max-w-xl items-center gap-2">
          {stepIdx > 0 && !inviteMode ? (
            <button type="button" data-testid="onb-back" onClick={back} aria-label={t('auth.back')} className="tap icon-btn"><ArrowLeft size={18} /></button>
          ) : authUser ? (
            <button type="button" onClick={() => void logoutAuth()} aria-label={t('me.leave')} className="tap icon-btn"><ArrowLeft size={18} /></button>
          ) : null}
          <div className="min-w-0 flex-1"><BrandMark size={30} /></div>
          <LangPill />
          <ThemeToggle />
        </div>
      </header>

      <main className="appscroll">
        <div className="mx-auto w-full max-w-xl px-5 pb-24 pt-5">
          {/* step dots */}
          <div className="mb-4 flex items-center gap-1.5" aria-hidden>
            {flowSteps.map((s, i) => (
              <span key={s} className={cls('h-[3px] flex-1 rounded-full transition-colors', i < stepIdx ? 'bg-accent' : i === stepIdx ? 'bg-accent/70' : 'bg-hairline')} />
            ))}
          </div>

          <p className="t-micro text-accent">{stepKicker}</p>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.03em]">{stepTitle}</h1>

          {isJoinView ? (
            <div className="animate-riseIn">
              <p className="t-secondary mt-1 text-ink2">{t('onb.code_sub')}</p>
              {!inviteMode && prefCode ? <p className="t-caption mt-1 font-semibold text-accent">{t('auth.join_prefilled')}</p> : null}
              <div className="card mt-4 space-y-3 p-4">
                <input className="field" aria-label={t('onb.name_ph')} data-testid="onb-code-name" placeholder={t('onb.name_ph')} value={name} onChange={(e) => setName(e.target.value)} />
                <input
                  className="field num text-center text-[22px] font-bold uppercase tracking-[0.22em]"
                  data-testid="onb-code-input"
                  aria-label={t('onb.code_ph')}
                  placeholder={t('onb.code_ph')}
                  value={code}
                  maxLength={8}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === 'Enter') void submitJoin(); }}
                />
                {error && <p className="text-[13px] font-semibold text-bad">{error}</p>}
                <button className="btn-primary" data-testid="onb-code-join" disabled={busy || code.trim().length < 4} onClick={submitJoin}>
                  {busy ? t('common.loading') : t('onb.code_join')}
                </button>
                <button className="btn-quiet w-full" data-testid="onb-no-code" onClick={() => { setError(null); if (!inviteMode && prefRole) setStep('company'); else { window.location.hash = ''; window.dispatchEvent(new CustomEvent('np:onboard-new')); } }}>
                  {!inviteMode && prefRole ? t('auth.join_skip') : `${t('onb.company_title')} →`}
                </button>
              </div>
            </div>
          ) : null}

          {!inviteMode && step === 'company' && (
            <div className="animate-riseIn" data-testid="onb-step-company">
              <p className="t-secondary mt-1 text-ink2">{t('onb.company_sub')}</p>

              <p className="t-micro mt-4 text-ink3">{t('onb.big_company')}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {COMPANY_PRESETS.map((c) => {
                  const on = companyKey === c.key && !companyCustom;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      data-testid={`onb-company-${c.key}`}
                      onClick={() => { setCompanyKey(c.key); setCompanyCustom(''); }}
                      className={cls('tap flex min-h-[68px] items-center gap-2 rounded-[18px] border p-3 text-left transition', on ? 'border-accent bg-accentSoft' : 'border-hairline bg-card')}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold" lang="ko">{c.name_ko}</span>
                        <span className="t-caption block truncate text-ink3">{c.name}</span>
                      </span>
                      {on && <Check size={16} className="shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>
              {companyKey && !companyCustom.trim() ? (
                <p className="t-caption mt-2 flex items-start gap-1.5 text-ink2" data-testid="trust-hint">
                  <ShieldAlert size={12} className="mt-0.5 shrink-0 text-ink3" /> {t('trust.unverified_hint')}
                </p>
              ) : null}

              <p className="t-micro mt-4 text-ink3">{t('onb.small_crew')}</p>
              <input
                className="field mt-2"
                data-testid="onb-company-input"
                aria-label={t('onb.company_custom_ph')}
                placeholder={t('onb.company_custom_ph')}
                value={companyCustom}
                onChange={(e) => { setCompanyCustom(e.target.value); if (e.target.value) setCompanyKey(''); }}
              />

              <button type="button" className="btn-primary mt-5" data-testid="onb-company-next" disabled={!canNextCompany} onClick={next}>
                {t('common.next')} <ArrowRight size={16} />
              </button>
            </div>
          )}

          {!inviteMode && step === 'building' && (
            <div className="animate-riseIn" data-testid="onb-step-building">
              <p className="t-secondary mt-1 text-ink2">{t('onb.building_sub')}</p>

              <div className="relative mt-3">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" />
                <input className="field pl-10" aria-label={t('common.search')} placeholder={t('common.search')} value={buildingSearch} onChange={(e) => setBuildingSearch(e.target.value)} />
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2">
                {buildings.map((b) => {
                  const on = buildingSlug === b.slug;
                  return (
                    <button
                      key={b.slug}
                      type="button"
                      data-testid={`onb-building-${b.slug}`}
                      onClick={() => { setBuildingSlug(b.slug); setCustomName(''); }}
                      className={cls('tap flex items-center gap-3 rounded-[18px] border p-3.5 text-left transition', on ? 'border-accent bg-accentSoft' : 'border-hairline bg-card')}
                    >
                      <span className={cls('grid h-10 w-10 shrink-0 place-items-center rounded-[12px]', on ? 'bg-accent text-white' : 'bg-inset text-ink2')}><Building2 size={18} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[15px] font-bold" lang="ko">{b.name_ko}</span>
                          {b.slug === ZENITH_SLUG && <span className="chip chip-blue text-[10px]">{t('onb.building_flagship')}</span>}
                        </span>
                        <span className="t-caption block truncate text-ink3">{b.name} · {b.region}</span>
                        <span className="t-caption block text-ink2">{b.underground_levels} · {t('onb.building_spaces', { n: b.total_spaces.toLocaleString() })}</span>
                      </span>
                      {on && <Check size={16} className="shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>

              <div className="card mt-3 p-4">
                <div className="t-micro text-ink3">{t('onb.building_add')}</div>
                <input
                  className="field mt-2"
                  data-testid="onb-building-custom-name"
                  aria-label={t('onb.building_add_ph')}
                  placeholder={t('onb.building_add_ph')}
                  value={customName}
                  onChange={(e) => { setCustomName(e.target.value); if (e.target.value) setBuildingSlug(''); }}
                />
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="t-secondary text-ink2">{t('onb.building_levels')}</span>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCustomLevels(n)}
                        aria-pressed={customLevels === n}
                        className={cls('num h-11 w-11 rounded-[11px] text-[13px] font-bold', customLevels === n ? 'bg-accent text-white' : 'bg-inset text-ink2')}
                      >{n}</button>
                    ))}
                  </div>
                </div>
              </div>

              <button type="button" className="btn-primary mt-5" data-testid="onb-building-next" disabled={!canNextBuilding} onClick={next}>
                {t('common.next')} <ArrowRight size={16} />
              </button>
            </div>
          )}

          {!inviteMode && step === 'role' && (
            <div className="animate-riseIn" data-testid="onb-step-role">
              <p className="t-secondary mt-1 text-ink2">{t('onb.role_sub')}</p>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="onb-role-manager"
                  aria-pressed={role === 'manager'}
                  onClick={() => setRole('manager')}
                  className={cls('tap rounded-card border p-4 text-left transition', role === 'manager' ? 'border-route bg-routeSoft' : 'border-hairline bg-card')}
                >
                  <span className={cls('mb-2 grid h-11 w-11 place-items-center rounded-[14px]', role === 'manager' ? 'bg-route text-white' : 'bg-inset text-ink2')}><ClipboardList size={20} /></span>
                  <span className="block text-[18px] font-bold">{t('onb.role_manager')}</span>
                  <span className="t-secondary mt-1 block text-ink2">{t('onb.role_manager_desc')}</span>
                </button>
                <button
                  type="button"
                  data-testid="onb-role-worker"
                  aria-pressed={role === 'worker'}
                  onClick={() => setRole('worker')}
                  className={cls('tap rounded-card border p-4 text-left transition', role === 'worker' ? 'border-accent bg-accentSoft' : 'border-hairline bg-card')}
                >
                  <span className={cls('mb-2 grid h-11 w-11 place-items-center rounded-[14px]', role === 'worker' ? 'bg-accent text-white' : 'bg-inset text-ink2')}><Crosshair size={20} /></span>
                  <span className="block text-[18px] font-bold">{t('onb.role_worker')}</span>
                  <span className="t-secondary mt-1 block text-ink2">{t('onb.role_worker_desc')}</span>
                </button>
              </div>

              <button type="button" className="btn-primary mt-5" data-testid="onb-role-next" onClick={next}>
                {t('common.next')} <ArrowRight size={16} />
              </button>
            </div>
          )}

          {!inviteMode && step === 'name' && (
            <div className="animate-riseIn" data-testid="onb-step-name">
              <p className="t-secondary mt-1 text-ink2">{t('onb.name_sub')}</p>

              <input
                className="field mt-4 min-h-[54px] text-[17px] font-semibold"
                data-testid="onb-name-input"
                aria-label={t('onb.name_ph')}
                placeholder={t('onb.name_ph')}
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
              />

              <div className="card mt-4 p-4">
                <div className="flex items-center justify-between py-1.5 text-[14px]"><span className="text-ink2">{t('me.role')}</span><span className="font-bold">{role === 'manager' ? t('onb.role_manager') : t('onb.role_worker')}</span></div>
                <div className="hairline my-1" />
                <div className="flex items-center justify-between py-1.5 text-[14px]"><span className="text-ink2">{t('me.company')}</span><span className="font-bold">{companyCustom.trim() || COMPANY_PRESETS.find((c) => c.key === companyKey)?.name_ko || '—'}</span></div>
                <div className="hairline my-1" />
                <div className="flex items-center justify-between py-1.5 text-[14px]"><span className="text-ink2">{t('me.building')}</span><span className="max-w-[60%] truncate text-right font-bold">{buildingSlug ? BUILDING_CATALOG.find((b) => b.slug === buildingSlug)?.name_ko : customName}</span></div>
              </div>

              {error && <p className="mt-3 text-[13px] font-semibold text-bad">{error}</p>}
              <button type="button" className="btn-primary mt-5 min-h-[56px] text-[17px]" data-testid="onb-start" disabled={busy} onClick={submit}>
                {busy ? t('common.loading') : role === 'manager' ? t('onb.start_manager') : t('onb.start_worker')} <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="btn-quiet mt-2.5 w-full"
                onClick={() => { const c = window.prompt(t('onb.code_ph')); if (c) { setCode(c.toUpperCase()); void join(c.toUpperCase(), name.trim() || 'Ishchi').then((r) => { if (r === 'invalid') showToast(t('onb.code_invalid')); }); } }}
              >
                {t('onb.have_code')} <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      </main>
      <Toast />
    </div>
  );
}
