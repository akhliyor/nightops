import React, { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { BUILDING_CATALOG, COMPANY_PRESETS, ZENITH_SLUG, buildingSearchText } from '../shared/catalog';
import type { Lang, Role } from '../shared/types';
import { Logo, OnlinePill, Toast } from '../components/ui';
import { cls } from '../lib/utils';

const LANG_LABELS: Array<{ key: Lang; native: string; sub: string; flag: string }> = [
  { key: 'ko', native: '한국어', sub: 'Korean', flag: '🇰🇷' },
  { key: 'uz', native: 'Oʻzbekcha', sub: 'Uzbek', flag: '🇺🇿' },
  { key: 'en', native: 'English', sub: 'English', flag: '🌐' },
  { key: 'ru', native: 'Русский', sub: 'Russian', flag: '🇷🇺' },
];

type Step = 'lang' | 'role' | 'company' | 'building' | 'name' | 'code';

export function Onboarding() {
  const { lang, setLang, t, onboard, join, startDemo } = useApp();
  const [step, setStep] = useState<Step>('lang');
  const [role, setRole] = useState<Role>('worker');
  const [companyKey, setCompanyKey] = useState<string>('');
  const [companyCustom, setCompanyCustom] = useState('');
  const [buildingSlug, setBuildingSlug] = useState<string>('');
  const [buildingSearch, setBuildingSearch] = useState('');
  const [customName, setCustomName] = useState('');
  const [customLevels, setCustomLevels] = useState(3);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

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

  const demo = async () => {
    setDemoBusy(true); setError(null);
    try { await startDemo(role, name.trim() || 'Demo'); }
    catch (e: any) { setError(e?.message || 'Demo failed'); }
    finally { setDemoBusy(false); }
  };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await onboard({
        role, name: name.trim() || (role === 'manager' ? 'Manager' : 'Worker'), lang,
        company: chosenCompany,
        building: buildingSlug ? { slug: buildingSlug } : { name: customName.trim() || 'My Building', levels: customLevels },
      });
    } catch (e: any) {
      setError(e?.message || 'Could not start. Check connection and try again.');
    } finally { setBusy(false); }
  };

  const submitJoin = async () => {
    if (!code.trim()) return;
    setBusy(true); setError(null);
    try {
      const res = await join(code, name.trim() || 'Worker');
      if (res === 'invalid') setError(t('onb.code_invalid'));
    } catch (e: any) {
      if (e?.status === 404) setError(t('onb.code_invalid'));
      else setError(e?.message || 'Could not join');
    } finally { setBusy(false); }
  };


  return (
    <div className="min-h-full bg-garage flex flex-col">
      <header className="px-5 pt-5 pb-2 flex items-center justify-between safe-top">
        <div className="flex items-center gap-2.5">
          <Logo size={36} />
          <div>
            <div className="text-lg font-extrabold tracking-tight leading-none">NightOps</div>
            <div className="text-[11px] text-muted leading-tight">{t('app.tagline')}</div>
          </div>
        </div>
        <OnlinePill />
      </header>

      <main className="flex-1 w-full max-w-xl mx-auto px-5 pb-24">
        {step === 'lang' && (
          <div className="pt-8 animate-riseIn">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan mb-2">NightOps · B1–B5</div>
            <h1 className="text-4xl font-extrabold tracking-tight leading-tight mb-2">Choose your language</h1>
            <p className="text-muted mb-8">한국어 · Oʻzbekcha · English · Русский</p>
            <div className="grid grid-cols-1 gap-3">
              {LANG_LABELS.map((l) => (
                <button
                  key={l.key}
                  data-testid={`onb-lang-${l.key}`}
                  onClick={() => { setLang(l.key); setStep('role'); }}
                  className={cls(
                    'card p-4 flex items-center gap-4 text-left transition active:scale-[0.99] border-2',
                    lang === l.key ? 'border-cyan/70 bg-cyan/10' : 'border-line hover:border-cyan/40',
                  )}
                >
                  <span className="text-3xl" aria-hidden>{l.flag}</span>
                  <span className="flex-1">
                    <span className="block text-xl font-extrabold">{l.native}</span>
                    <span className="block text-xs text-muted">{l.sub}</span>
                  </span>
                  <span className="text-cyan text-xl">→</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted mt-6 leading-relaxed">{t('onb.offline_note')}</p>
          </div>
        )}

        {step === 'role' && (
          <div className="pt-6 animate-riseIn">
            <button className="text-sm text-muted mb-4" onClick={() => setStep('lang')}>← {t('onb.change_lang')}</button>
            <h1 className="text-3xl font-extrabold tracking-tight mb-2">{t('onb.role_title')}</h1>
            <p className="text-muted mb-6">{t('onb.role_sub')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                data-testid="onb-role-manager"
                onClick={() => setRole('manager')}
                className={cls('card p-5 text-left border-2 transition active:scale-[0.99]', role === 'manager' ? 'border-cyan/80 bg-cyan/10' : 'border-line')}
              >
                <div className="text-3xl mb-2">📋</div>
                <div className="text-xl font-extrabold">{t('onb.role_manager')}</div>
                <div className="text-sm text-muted mt-1 leading-snug">{t('onb.role_manager_desc')}</div>
              </button>
              <button
                data-testid="onb-role-worker"
                onClick={() => setRole('worker')}
                className={cls('card p-5 text-left border-2 transition active:scale-[0.99]', role === 'worker' ? 'border-emerald/80 bg-emerald/10' : 'border-line')}
              >
                <div className="text-3xl mb-2">🎯</div>
                <div className="text-xl font-extrabold">{t('onb.role_worker')}</div>
                <div className="text-sm text-muted mt-1 leading-snug">{t('onb.role_worker_desc')}</div>
              </button>
            </div>

            <button
              data-testid="onb-demo"
              onClick={demo}
              disabled={demoBusy}
              className="mt-4 w-full card p-4 border-2 border-emerald/50 bg-emerald/10 text-left flex items-center gap-3 active:scale-[0.99]"
            >
              <span className="w-11 h-11 rounded-2xl bg-emerald text-obsidian flex items-center justify-center text-xl font-black">⚡</span>
              <span className="flex-1">
                <span className="block font-extrabold">{demoBusy ? t('common.loading') : t('onb.demo')}</span>
                <span className="block text-xs text-muted">{t('onb.demo_desc')}</span>
              </span>
              <span className="text-emerald text-xl">→</span>
            </button>

            <button className="btn-primary w-full mt-4" data-testid="onb-role-next" onClick={() => setStep(role === 'worker' ? 'code' : 'company')}>
              {t('common.next')} →
            </button>
            {error && <p className="text-danger text-sm mt-3">{error}</p>}
          </div>
        )}

        {step === 'code' && (
          <div className="pt-6 animate-riseIn">
            <button className="text-sm text-muted mb-4" onClick={() => setStep('role')}>← {t('common.back')}</button>
            <h1 className="text-3xl font-extrabold tracking-tight mb-2">{t('onb.code_title')}</h1>
            <p className="text-muted mb-5">{t('onb.code_sub')}</p>
            <div className="card p-4">
              <label className="label block mb-1.5">{t('onb.name_title')}</label>
              <input className="input mb-3" data-testid="onb-code-name" placeholder={t('onb.name_ph')} value={name} onChange={(e) => setName(e.target.value)} />
              <label className="label block mb-1.5">{t('team.invite_code')}</label>
              <input
                className="input uppercase tracking-[0.25em] font-extrabold text-center text-xl"
                data-testid="onb-code-input"
                placeholder={t('onb.code_ph')}
                value={code}
                maxLength={8}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitJoin(); }}
              />
              <button className="btn-primary w-full mt-3" data-testid="onb-code-join" disabled={busy || code.trim().length < 4} onClick={submitJoin}>
                {busy ? t('common.loading') : t('onb.code_join')}
              </button>
              {error && <p className="text-danger text-sm mt-3">{error}</p>}
            </div>
            <button className="btn-soft w-full mt-3" data-testid="onb-no-code" onClick={() => { setError(null); setStep('company'); }}>
              {t('common.next')} — {t('onb.company_title')}
            </button>
          </div>
        )}

        {step === 'company' && (
          <div className="pt-6 animate-riseIn">
            <button className="text-sm text-muted mb-4" onClick={() => setStep(role === 'worker' ? 'code' : 'role')}>← {t('common.back')}</button>
            <h1 className="text-3xl font-extrabold tracking-tight mb-2">{t('onb.company_title')}</h1>
            <p className="text-muted mb-5">{t('onb.company_sub')}</p>
            <div className="label mb-2">{t('onb.company_preset')}</div>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {COMPANY_PRESETS.map((c) => (
                <button
                  key={c.key}
                  data-testid={`onb-company-${c.key}`}
                  onClick={() => { setCompanyKey(c.key); setCompanyCustom(''); }}
                  className={cls('card-flat p-3.5 text-left border-2 transition', companyKey === c.key && !companyCustom ? 'border-cyan/80 bg-cyan/10' : 'border-line')}
                >
                  <div className="font-extrabold text-base">{c.name_ko}</div>
                  <div className="text-[11px] text-muted">{c.name}</div>
                </button>
              ))}
            </div>
            <div className="label mb-2">{t('onb.company_custom')}</div>
            <input
              className="input"
              data-testid="onb-company-input"
              placeholder={t('onb.company_custom_ph')}
              value={companyCustom}
              onChange={(e) => { setCompanyCustom(e.target.value); if (e.target.value) setCompanyKey(''); }}
            />
            <button
              className="btn-primary w-full mt-5"
              data-testid="onb-company-next"
              disabled={!companyKey && !companyCustom.trim()}
              onClick={() => setStep('building')}
            >
              {t('common.next')} →
            </button>
          </div>
        )}

        {step === 'building' && (
          <div className="pt-6 animate-riseIn">
            <button className="text-sm text-muted mb-4" onClick={() => setStep('company')}>← {t('common.back')}</button>
            <h1 className="text-3xl font-extrabold tracking-tight mb-2">{t('onb.building_title')}</h1>
            <p className="text-muted mb-4">{t('onb.building_sub')}</p>
            <input
              className="input mb-3"
              placeholder={t('common.search')}
              value={buildingSearch}
              onChange={(e) => setBuildingSearch(e.target.value)}
            />
            <div className="grid grid-cols-1 gap-2 mb-5">
              {buildings.map((b) => (
                <button
                  key={b.slug}
                  data-testid={`onb-building-${b.slug}`}
                  onClick={() => { setBuildingSlug(b.slug); setCustomName(''); }}
                  className={cls(
                    'card-flat p-3.5 text-left border-2 transition flex items-center gap-3',
                    buildingSlug === b.slug ? 'border-emerald/80 bg-emerald/10' : 'border-line',
                  )}
                >
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold">{b.name_ko}</span>
                      {b.slug === ZENITH_SLUG && (
                        <span className="chip bg-cyan/15 text-cyan border border-cyan/40">{t('onb.building_flagship')}</span>
                      )}
                    </span>
                    <span className="block text-[11px] text-muted mt-0.5 truncate">{b.name} · {b.region}</span>
                    {b.slug === ZENITH_SLUG ? (
                      <span className="block text-[11px] text-emerald/90 mt-0.5">{t('onb.zenith_scale')}</span>
                    ) : (
                      <span className="block text-[11px] text-muted/80 mt-0.5">{b.underground_levels} · {t('onb.building_spaces', { n: b.total_spaces.toLocaleString() })}</span>
                    )}
                  </span>
                  <span className="text-xs font-bold text-muted">{b.underground_levels}</span>
                </button>
              ))}
            </div>
            <div className="card p-4">
              <div className="label mb-2">{t('onb.building_add')}</div>
              <input
                className="input mb-2"
                data-testid="onb-building-custom-name"
                placeholder={t('onb.building_add_ph')}
                value={customName}
                onChange={(e) => { setCustomName(e.target.value); if (e.target.value) setBuildingSlug(''); }}
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">{t('onb.building_levels')}</span>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      onClick={() => setCustomLevels(n)}
                      className={cls('w-9 h-9 rounded-xl text-sm font-bold border', customLevels === n ? 'bg-cyan text-obsidian border-cyan' : 'bg-surface2 border-line text-ink')}
                    >{n}</button>
                  ))}
                </div>
              </div>
            </div>
            <button
              className="btn-primary w-full mt-5"
              data-testid="onb-building-next"
              disabled={!buildingSlug && !customName.trim()}
              onClick={() => setStep('name')}
            >
              {t('common.next')} →
            </button>
          </div>
        )}

        {step === 'name' && (
          <div className="pt-6 animate-riseIn">
            <button className="text-sm text-muted mb-4" onClick={() => setStep('building')}>← {t('common.back')}</button>
            <h1 className="text-3xl font-extrabold tracking-tight mb-2">{t('onb.name_title')}</h1>
            <p className="text-muted mb-5">{t('onb.name_sub')}</p>
            <input
              className="input mb-5"
              data-testid="onb-name-input"
              placeholder={t('onb.name_ph')}
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
            />
            <div className="card-flat p-4 mb-5 text-sm">
              <div className="flex justify-between py-1"><span className="text-muted">{t('me.role')}</span><span className="font-bold">{role === 'manager' ? t('onb.role_manager') : t('onb.role_worker')}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">{t('me.company')}</span><span className="font-bold">{companyCustom.trim() || COMPANY_PRESETS.find((c) => c.key === companyKey)?.name_ko || '—'}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">{t('me.building')}</span><span className="font-bold">{buildingSlug ? BUILDING_CATALOG.find((b) => b.slug === buildingSlug)?.name_ko : customName}</span></div>
            </div>
            <button className="btn-primary w-full !min-h-[56px] text-base" data-testid="onb-start" disabled={busy} onClick={submit}>
              {busy ? t('common.loading') : role === 'manager' ? t('onb.start_manager') : t('onb.start_worker')}
            </button>
            {error && <p className="text-danger text-sm mt-3">{error}</p>}
          </div>
        )}
      </main>
      <Toast />
    </div>
  );
}
