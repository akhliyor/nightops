import React, { useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { Map3D } from '../../components/Map3D';
import { Calibrator } from '../../components/Calibrator';
import { Sheet } from '../../components/ui';
import { Plus, Info, MapPin, Settings2 } from 'lucide-react';
import { cls } from '../../lib/utils';

export function BuildingsTab() {
  const { t, lang, building, buildings, session, jobs, switchBuilding, addBuilding, showToast } = useApp();
  const [focusFloor, setFocusFloor] = useState<string | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLevels, setNewLevels] = useState(3);
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => {
    const list = [...buildings];
    list.sort((a, b) => (a.slug === building?.slug ? -1 : b.slug === building?.slug ? 1 : a.name.localeCompare(b.name)));
    return list;
  }, [buildings, building?.slug]);

  const submitAdd = async () => {
    if (!newName.trim() || busy) return;
    setBusy(true);
    try {
      await addBuilding(newName.trim(), newLevels);
      setAddOpen(false);
      setNewName('');
      setNewLevels(3);
    } catch {
      showToast(t('bld.save_error'));
    } finally {
      setBusy(false);
    }
  };

  if (!building) return null;

  return (
    <div className="px-4 pt-2 pb-6 max-w-4xl mx-auto">
      <div className="flex items-end justify-between gap-2 mb-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('bld.title')}</h1>
          <p className="text-[11px] text-ink2">{t('bld.sub')}</p>
        </div>
        <button className="btn-quiet !min-h-[44px] !px-4 text-sm" data-testid="bld-add-open" onClick={() => setAddOpen(true)}><Plus size={14} /> {t('bld.add')}</button>
      </div>

      <div className="card p-4 sm:p-5 mb-5">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <div className="label">{t('bld.active')}</div>
            <h2 className="text-2xl font-bold tracking-tight">{building.name_ko || building.name}</h2>
            <div className="text-xs text-ink2">{building.name} · {building.region}</div>
            {building.address ? <div className="mt-0.5 flex items-center gap-1 text-xs text-ink2"><MapPin size={12} className="shrink-0" /> {building.address}</div> : null}
          </div>
          <div className="flex gap-2">
            <span className={cls('chip border', building.source === 'catalog' ? 'bg-routeSoft text-route border-route/30' : 'bg-routeSoft text-route border-route/30')}>
              {building.source === 'catalog' ? t('bld.catalog') : t('bld.custom')}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
          <div className="rounded-[14px] bg-inset border border-hairline p-3">
            <div className="label">{t('bld.floors')}</div>
            <div className="text-lg font-bold mt-0.5">{building.underground_levels}</div>
          </div>
          <div className="rounded-[14px] bg-inset border border-hairline p-3">
            <div className="label">{t('bld.spaces')}</div>
            <div className="text-lg font-bold mt-0.5 tabular">{building.total_spaces?.toLocaleString()}</div>
          </div>
          <div className="rounded-[14px] bg-inset border border-hairline p-3">
            <div className="label">{t('bld.window')}</div>
            <div className="text-lg font-bold mt-0.5">{building.wash_window || '21:00–03:00'}</div>
          </div>
          <div className="rounded-[14px] bg-inset border border-hairline p-3">
            <div className="label">{t('bld.zones')}</div>
            <div className="text-lg font-bold mt-0.5">{building.floors[0]?.zones.map((z) => z.code).join(' ') || 'A–F'}</div>
          </div>
        </div>

        {building.area_residential || building.area_commercial ? (
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-ink2">
            <span className="chip bg-inset border border-hairline text-ink/80">{t('bld.residential')} {building.area_residential?.toLocaleString()}㎡</span>
            <span className="chip bg-inset border border-hairline text-ink/80">{t('bld.commercial')} {building.area_commercial?.toLocaleString()}㎡</span>
          </div>
        ) : null}
        {building.access_notes ? <p className="mt-2 flex items-start gap-1.5 text-xs text-ink2"><Info size={12} className="mt-0.5 shrink-0" /> <span>{building.access_notes}</span></p> : null}

        <div className="mt-4">
          <Map3D
            building={building}
            jobs={jobs}
            currentJobId={null}
            workerPos={null}
            floor={focusFloor}
            onFloorChange={setFocusFloor}
            height={300}
            lang={lang}
            testid="building-map"
          />
        </div>
        <button className="btn-primary mt-3 w-full !min-h-[52px]" data-testid="bld-calibrate" onClick={() => setCalibrating(true)}>
          <Settings2 size={16} /> {t('bld.calibrate')}
        </button>
        <p className="text-[11px] text-ink2 mt-2">{t('bld.calibration_note')}</p>
      </div>

      <h2 className="label mb-2">{t('bld.portfolio')} · {sorted.length}</h2>
      {sorted.length === 0 ? (
        <div className="card p-4 sm:p-5 text-sm text-ink2">{t('bld.no_buildings')}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {sorted.map((b) => {
            const active = b.slug === building.slug;
            return (
              <div key={b.slug} className={cls('card p-4', active && 'border-accent/50')} data-testid="building-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold leading-snug">{b.name_ko || b.name}</div>
                    <div className="text-[11px] text-ink2 leading-snug">{b.name} · {b.region}</div>
                  </div>
                  {active ? (
                    <span className="chip bg-routeSoft text-route border border-route/30 shrink-0">{t('bld.active')}</span>
                  ) : (
                    <button
                      className="btn-quiet !min-h-[44px] !px-3 text-[11px] shrink-0"
                      data-testid={`bld-switch-${b.slug}`}
                      onClick={() => switchBuilding(b.slug)}
                    >{t('bld.set_active')}</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink2 mt-2">
                  <span>{b.underground_levels}</span>
                  <span>{t('bld.spaces')} {b.total_spaces?.toLocaleString()}</span>
                  <span>{t('bld.floors_count', { n: b.floors.length })}</span>
                  <span>{b.source === 'catalog' ? t('bld.catalog') : t('bld.custom')}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title={t('bld.add_title')}>
        <div className="space-y-4">
          <div>
            <label className="label block mb-1.5" htmlFor="bld-add-name">{t('bld.add_title')}</label>
            <input id="bld-add-name" className="field" aria-label={t('bld.add_title')} data-testid="bld-add-name" placeholder={t('bld.add_name_ph')} value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div>
            <label className="label block mb-1.5">{t('bld.add_levels')}</label>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} onClick={() => setNewLevels(n)} className={cls('w-11 h-11 rounded-[14px] font-bold border', newLevels === n ? 'bg-accent text-white border-accent' : 'bg-inset border-hairline')}>{n}</button>
              ))}
            </div>
          </div>
          <button className="btn-primary w-full !min-h-[52px]" data-testid="bld-add-submit" onClick={submitAdd} disabled={!newName.trim() || busy}>
            {busy ? t('common.loading') : t('bld.add_submit')}
          </button>
        </div>
      </Sheet>

      {calibrating && <Calibrator building={building} onClose={() => setCalibrating(false)} />}
    </div>
  );
}
