import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Check, ChevronRight, Compass, CornerDownLeft, Crosshair, List, LocateFixed, Map as MapIcon, Navigation, Pencil, Plus, RotateCcw, TriangleAlert } from 'lucide-react';
import { useApp } from '../../lib/store';
import { useCompass, useGeolocation } from '../../lib/hooks';
import { Map3D } from '../../components/Map3D';
import { JobEditor } from '../../components/JobEditor';
import { AddCarsSheet } from '../../components/AddCarsSheet';
import { Segmented, Sheet, TagPill } from '../../components/ui';
import { optimizeRoute, pillarPosition, metersBetween, parsePillar, isReturnTailJob } from '../../shared/route';
import { zonesByFloor } from '../../shared/catalog';
import type { Job } from '../../shared/types';
import { cls } from '../../lib/utils';

export function RouteTab() {
  const { t, lang, building, buildings, switchBuilding, jobs, vehicles, workerPos, setWorkerPos, resortFromHere, jobEvent, showToast, shift } = useApp();
  const [view, setView] = useState<'map' | 'list'>('map');
  const [activeFloor, setActiveFloor] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [scratchConfirmFor, setScratchConfirmFor] = useState<Job | null>(null);
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapFloor, setSnapFloor] = useState('B5');
  const [snapZone, setSnapZone] = useState('A');
  const [snapNum, setSnapNum] = useState('01');
  const gps = useGeolocation();
  const compass = useCompass();

  useEffect(() => { gps.start(); /* best-effort live GPS */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ordered = useMemo(() => [...jobs].sort((a, b) => a.route_order - b.route_order), [jobs]);
  const current = ordered.find((j) => j.status === 'in_progress') || ordered.find((j) => j.status === 'queued') || null;
  const upcoming = ordered.filter((j) => j.status === 'queued' || j.status === 'in_progress');

  const floorsSorted = building ? [...building.floors].sort((a, b) => b.level_order - a.level_order) : [];
  const floorZones = building ? zonesByFloor(building) : {};

  const walkMin = useMemo(() => {
    if (!building) return 0;
    const res = optimizeRoute({
      jobs: upcoming.map((j) => ({ ...j })),
      floorOrder: building.floor_order ?? floorsSorted.map((f) => f.code).reverse(),
      zonesByFloor: floorZones, serpentine: true,
      workerStart: workerPos ? { floor_code: workerPos.floor_code, pillar_code: workerPos.pillar_code } : null,
      startFromMyFloor: !!workerPos,
    });
    return Math.round(res.total_walk_sec / 60);
  }, [building, upcoming, floorZones, workerPos, floorsSorted]);

  const nav = useMemo(() => {
    if (!building || !current) return null;
    const targetZones = floorZones[current.floor_code] || [];
    const target = pillarPosition(targetZones, current.pillar_code);
    if (!workerPos) return { noPos: true as const, target };
    const fromZones = floorZones[workerPos.floor_code] || [];
    const from = pillarPosition(fromZones, workerPos.pillar_code);
    if (workerPos.floor_code !== current.floor_code) return { floorChange: true as const, target, floor: current.floor_code };
    const dist = Math.max(1.5, Math.round(metersBetween(from, target)));
    const dx = (target.x - from.x) * 96;
    const dy = (target.y - from.y) * 64;
    const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const rel = compass.heading != null ? bearing - compass.heading : bearing;
    return { dist, bearing, rel, target };
  }, [building, current, workerPos, floorZones, compass.heading]);

  // Compact bottom Route HUD pill (2D map view): walk distance/time to the next car
  const hudWalk = useMemo(() => {
    if (!current) return null;
    if (nav && !nav.noPos && !nav.floorChange) {
      const dist = Math.max(3, Math.round(nav.dist ?? 0));
      return { dist, mins: Math.max(1, Math.round(dist / 75)), floorChange: false, floor: current.floor_code };
    }
    if (nav && nav.floorChange) return { dist: null, mins: 1, floorChange: true, floor: current.floor_code };
    const sec = current.walk_seconds_est || 30;
    return { dist: Math.max(5, Math.round((sec / 60) * 75)), mins: Math.max(1, Math.round(sec / 60)), floorChange: false, floor: current.floor_code };
  }, [current, nav]);

  const openSnap = () => {
    setSnapFloor(workerPos?.floor_code || current?.floor_code || floorsSorted[floorsSorted.length - 1]?.code || 'B1');
    setSnapZone(parsePillar(workerPos?.pillar_code || current?.pillar_code || 'A01').zone || 'A');
    setSnapNum(String(parsePillar(workerPos?.pillar_code || current?.pillar_code || 'A01').num).padStart(2, '0'));
    setSnapOpen(true);
  };

  const applySnap = async () => {
    const pillar = `${snapZone.toUpperCase()}${snapNum.padStart(2, '0')}`;
    await setWorkerPos({
      floor_code: snapFloor, pillar_code: pillar, ts: Date.now(), source: 'snap',
      gps: gps.gps ? { lat: gps.gps.lat, lng: gps.gps.lng, accuracy: gps.gps.accuracy } : undefined,
    });
    setSnapOpen(false);
    setActiveFloor(snapFloor);
    showToast(`${t('route.saved_position')} · ${snapFloor} ${pillar}`);
  };

  const snapZoneDef = floorZones[snapFloor]?.find((z) => z.code === snapZone);
  const snapRange = snapZoneDef ? [parsePillar(snapZoneDef.pillar_start).num, parsePillar(snapZoneDef.pillar_end).num] : [1, 30];
  const pillarOptions = useMemo(() => {
    const [lo, hi] = snapRange;
    const out: string[] = [];
    for (let n = Math.min(lo, hi); n <= Math.max(lo, hi); n++) out.push(String(n).padStart(2, '0'));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapRange[0], snapRange[1]]);

  if (!building) return null;

  const completeJob = async (jobId: string) => {
    await jobEvent(jobId, { status: 'done', done_at: Date.now() });
    showToast(t('today.done_toast'));
  };
  // Plate-confirm hard stop for 기스주의 cars (same guard as the Today HUD).
  const requestDone = (job: Job) => {
    if (job.tags.includes('scratch_caution')) { setScratchConfirmFor(job); return; }
    void completeJob(job.id);
  };

  const legend = [
    ['bg-ink3', t('route.legend_queued')],
    ['bg-accent', t('route.legend_next')],
    ['bg-good', t('route.legend_done')],
    ['bg-bad', t('route.legend_issue')],
    ['bg-route', t('route.legend_you')],
  ] as const;

  const nextMem = current ? vehicles.find((v) => v.plate_key === (current.plate_key || (current.plate || '').replace(/[^0-9]/g, ''))) : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
      <div className="mb-3 flex items-end justify-between gap-2">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.03em]">{t('route.title')}</h1>
          <p className="t-caption text-ink2">{t('route.est_walk', { n: walkMin })} · {t('route.stops', { n: upcoming.length })}</p>
        </div>
        <Segmented
          value={view}
          onChange={setView}
          testidPrefix="route-view"
          options={[
            { value: 'map', label: <span className="inline-flex items-center gap-1"><MapIcon size={12} /> {t('route.map3d')}</span> },
            { value: 'list', label: <span className="inline-flex items-center gap-1"><List size={12} /> {t('route.list')}</span> },
          ]}
        />
      </div>

      {buildings.length > 1 && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none" data-testid="route-building-switch">          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-ink3"><Building2 size={12} /> {t('bld.quick_switch')}</span>
          {buildings.map((b) => {
            const on = b.slug === building.slug;
            return (
              <button key={b.slug} type="button" data-testid={`route-building-${b.slug}`} onClick={() => { if (!on) void switchBuilding(b.slug); }} className={cls('tap min-h-[44px] shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-bold', on ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}>
                {b.name_ko || b.name}
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-card border border-dashed border-accent/55 bg-accentSoft/60 px-4 text-[14px] font-bold text-accent tap"
        style={{ minHeight: 52 }}
        data-testid="route-add-cars"
        onClick={() => setAddOpen(true)}
      >
        <Plus size={16} /> {t('today.add_cars')}
        <span className="text-[11.5px] font-semibold text-ink2">· {t('today.paste_append')}</span>
      </button>

      {view === 'map' ? (
        <div className="card mb-5 p-4 sm:p-5">
          <Map3D
            building={building}
            jobs={ordered}
            currentJobId={current?.id}
            workerPos={workerPos}
            floor={activeFloor}
            onFloorChange={setActiveFloor}
            onSelectJob={(j) => setSelectedJob(j)}
            height={400}
            lang={lang}
            headingDeg={compass.heading}
            testid="route-map"
          />
          {/* Compact bottom Route HUD pill — Next Pillar + walk estimate + 1-tap Done / Snap Pillar */}
          {current && (
            <div className="mt-2.5 flex flex-col gap-2 rounded-[14px] border border-hairline bg-card/90 p-2.5 sm:flex-row sm:items-center" data-testid="map-route-hud">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accentSoft text-accent"><Navigation size={16} /></span>
                <div className="min-w-0 flex-1">
                  <div className="t-micro text-ink3">{t('today.next')}</div>
                  <div className="num truncate text-[15px] font-bold leading-tight text-route" data-testid="map-hud-next">
                    {current.floor_code} · {current.pillar_code} <span className="ml-1 text-ink" data-testid="map-hud-plate">{current.plate || ''}</span>
                  </div>
                </div>
                {hudWalk && (
                  <span className="num chip shrink-0 bg-inset text-[11.5px] font-bold text-ink2" data-testid="map-hud-walk">
                    {hudWalk.floorChange
                      ? `${t('route.floor_change_short', { floor: hudWalk.floor })} · ${hudWalk.mins} ${t('common.min')}`
                      : t('route.walk_est', { m: hudWalk.dist ?? 0, t: hudWalk.mins })}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  className="btn-primary !min-h-[44px] !w-auto flex-1 !px-4 !text-[13px] sm:flex-none"
                  data-testid="map-hud-done"
                  onClick={() => requestDone(current)}
                >
                  <Check size={14} /> {t('common.done')}
                </button>
                <button
                  type="button"
                  className="btn-quiet !min-h-[44px] !w-auto flex-1 !px-3.5 !text-[12.5px] sm:flex-none"
                  data-testid="map-hud-snap"
                  onClick={openSnap}
                >
                  <Crosshair size={14} /> {t('route.snap_short')}
                </button>
              </div>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1">
            {legend.map(([c, label]) => (
              <span key={label} className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-ink2">
                <span className={cls('h-2 w-2 rounded-full', c)} />{label}
              </span>
            ))}
            <span className="ml-auto text-[10.5px] text-ink3">{t('floor.tap_pin')}</span>
          </div>
        </div>
      ) : (
        <div className="mb-3 space-y-4">
          {floorsSorted.map((f) => {
            const fj = ordered.filter((j) => j.floor_code === f.code);
            if (!fj.length) return null;
            return (
              <div key={f.code}>
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-[13px] font-bold text-route">{f.code}</span>
                  <span className="t-caption text-ink3">{t('route.stops', { n: fj.length })}</span>
                </div>
                <div className="space-y-1.5">
                  {fj.map((j) => (
                    <button
                      key={j.id}
                      data-testid="route-list-item"
                      onClick={() => setSelectedJob(j)}
                      className={cls('card flex w-full items-center gap-3 px-3 py-2.5 text-left tap', j.id === current?.id && 'border-accent bg-accentSoft')}
                    >
                      <span className="num w-5 text-[11px] font-bold text-ink3">{j.route_order}</span>
                      <span className={cls('h-2.5 w-2.5 shrink-0 rounded-full', j.status === 'done' ? 'bg-good' : j.status === 'issue' ? 'bg-bad' : j.status === 'cant_find' ? 'bg-warn' : j.id === current?.id ? 'bg-accent' : 'bg-ink3')} />
                      <span className="num w-12 text-[13px] font-bold text-route">{j.pillar_code || '—'}</span>
                      <span className="num flex-1 truncate text-[17px] font-bold">{j.plate || (j.needs_review ? <TriangleAlert size={14} className="inline text-warn" aria-label={t('today.review_needed')} /> : '—')}</span>
                      {isReturnTailJob(j) && <span className="chip chip-warn shrink-0 px-1.5 py-0 text-[9px] leading-[13px]" data-testid="tail-chip"><CornerDownLeft size={12} /> {t('route.tail_label')}</span>}
                      <span className="flex gap-1">
                        {j.tags.slice(0, 3).map((tg) => (
                          <span key={tg} className={cls('h-2 w-2 rounded-full', tg === 'scratch_caution' ? 'bg-bad' : tg === 'wax' ? 'bg-warn' : 'bg-route')} />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* hybrid underground positioning bar */}
      <div className="card mb-5 p-4 sm:p-5" data-testid="hybrid-location-bar">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink3"><LocateFixed size={12} /> {t('route.pillar_snap')}</div>
          <button className="btn-primary !min-h-[44px] !w-auto !px-4 !text-[13px]" data-testid="pillar-snap-open" onClick={openSnap}>
            <Crosshair size={14} /> {workerPos ? t('route.at_pillar', { code: workerPos.pillar_code }) : t('route.set_location')}
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-[14px] bg-inset p-2.5">
            <div className="t-micro text-ink3">GPS</div>
            <div className={cls('mt-0.5 text-[12px] font-bold', gps.gps ? 'text-good' : 'text-warn')}>{gps.gps ? t('route.gps_live') : t('route.gps_unavailable')}</div>
            {gps.gps ? <div className="text-[10px] text-ink3">{t('route.gps_accuracy', { n: Math.round(gps.gps.accuracy ?? 0) })}</div> : <div className="text-[10px] text-ink3">B2–B5</div>}
          </div>
          <button className="tap rounded-[14px] bg-inset p-2.5" onClick={() => compass.enable()} data-allow-wrap="true">
            <div className="t-micro text-ink3">{t('route.heading')}</div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[12px] font-bold text-route">
              {compass.heading != null ? `${Math.round(compass.heading)}° ${dirName(compass.heading, t)}` : compass.enabled ? '—' : <><Compass size={14} /> {t('route.heading')}</>}
            </div>
          </button>
          <div className="rounded-[14px] bg-inset p-2.5">
            <div className="t-micro text-ink3">{t('route.here_floor')}</div>
            <div className="mt-0.5 text-[12px] font-bold">{workerPos ? `${workerPos.floor_code} · ${workerPos.pillar_code}` : t('route.no_location')}</div>
          </div>
        </div>
      </div>

      {current && (
        <div className="card mb-5 p-4 sm:p-5" data-testid="route-next-card">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="t-micro text-ink3">{t('route.next_car')}</span>
            <span className="flex items-center gap-1.5">
              <button type="button" className="tap inline-flex min-h-[44px] items-center gap-1 rounded-full border border-hairline bg-card px-2.5 text-[11.5px] font-bold text-ink2" data-testid="route-next-edit" onClick={() => setEditJob(current)}>
                <Pencil size={12} /> {t('common.edit')}
              </button>
              {isReturnTailJob(current) && <span className="chip chip-warn" data-testid="tail-chip"><CornerDownLeft size={12} /> {t('route.tail_label')}</span>}
              <span className="num t-caption text-ink3">#{current.route_order}</span>
            </span>
          </div>
          <div className="flex items-center gap-3.5">
            <div className="relative grid h-[74px] w-[74px] shrink-0 place-items-center rounded-full border border-route/35 bg-routeSoft" data-testid="nav-arrow">
              {!nav?.noPos && !nav?.floorChange ? (
                <Navigation size={24} className="text-route transition-transform" style={{ transform: `rotate(${Math.round(((nav?.rel as number) || 0) - 0)}deg)` }} />
              ) : (
                <Compass size={24} className="text-route" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="num text-[22px] font-bold text-route">{current.floor_code} · {current.pillar_code}</div>
              <div className="num text-[30px] font-bold leading-tight">{current.plate || '—'}</div>
              <div className="t-caption leading-snug text-ink2">{nextMem ? [nextMem.model, nextMem.color, nextMem.notes].filter(Boolean).join(' · ') : (current.model_text || '')}</div>
            </div>
            <div className="shrink-0 text-right">
              {!nav ? null : nav.noPos ? (
                <div className="max-w-[104px] text-[11px] font-semibold text-warn">{t('route.no_location')}</div>
              ) : nav.floorChange ? (
                <div className="text-[13px] font-bold text-warn">{t('route.floor_change_hint', { floor: nav.floor || '' })}</div>
              ) : (
                <>
                  <div className="num text-[24px] font-bold text-accent" data-testid="nav-distance">{t('route.meters', { n: nav.dist ?? 0 })}</div>
                  <div className="t-caption text-ink3">{t('route.distance_to_next')}</div>
                </>
              )}
            </div>
          </div>
          {current.tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">{current.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
          )}
          <div className="mt-3.5 flex gap-2">
            {workerPos && (
              <button className="btn-quiet flex-1 !min-h-[48px] text-[13px]" data-testid="resort-here" onClick={async () => { await resortFromHere(); showToast(t('route.resort')); }}>
                <RotateCcw size={14} /> {t('route.start_from_here')}
              </button>
            )}
            <button className="btn-primary flex-1 !min-h-[48px] !w-auto text-[14px]" data-testid="route-done" onClick={() => requestDone(current)}>
              <Check size={16} /> {t('today.done_next')}
            </button>
          </div>
          {isReturnTailJob(current) && <div className="mt-2 text-[11.5px] font-semibold text-warn">{t('route.tail_hint')}</div>}
        </div>
      )}

      <Sheet open={snapOpen} onClose={() => setSnapOpen(false)} title={t('route.snap_title')}>
        <p className="t-secondary mb-4 text-ink2">{t('route.snap_sub')}</p>
        <div className="mb-4">
          <div className="t-micro mb-1.5 text-ink3">{t('route.select_floor')}</div>
          <div className="flex flex-wrap gap-1.5">
            {floorsSorted.map((f) => (
              <button key={f.code} onClick={() => setSnapFloor(f.code)} className={cls('tap num min-h-[44px] rounded-[13px] border px-4 text-[14px] font-bold', snapFloor === f.code ? 'border-accent bg-accent text-white' : 'border-hairline bg-card')}>{f.code}</button>
            ))}
          </div>
        </div>
        <div className="mb-4">
          <div className="t-micro mb-1.5 text-ink3">{t('route.select_zone')}</div>
          <div className="flex flex-wrap gap-1.5">
            {(floorZones[snapFloor] || []).map((z) => (
              <button key={z.code} onClick={() => { setSnapZone(z.code); const lo = parsePillar(z.pillar_start).num; setSnapNum(String(lo).padStart(2, '0')); }} className={cls('tap h-11 w-11 rounded-[13px] text-[15px] font-bold', snapZone === z.code ? 'bg-route text-white' : 'bg-inset text-ink')}>{z.code}</button>
            ))}
          </div>
        </div>
        <div className="mb-4">
          <div className="t-micro mb-1.5 text-ink3">{t('route.select_pillar')}</div>
          <div className="mb-2 flex items-center gap-3">
            <span className="num text-[30px] font-bold text-accent" data-testid="snap-pillar-preview">{snapZone}{snapNum}</span>
            <input type="range" className="flex-1" min={Math.min(...snapRange)} max={Math.max(...snapRange)} value={Number(snapNum) || snapRange[0]} onChange={(e) => setSnapNum(String(Number(e.target.value)).padStart(2, '0'))} data-testid="snap-pillar-range" />
          </div>
          <div className="grid max-h-44 grid-cols-6 gap-1.5 overflow-y-auto scrollbar-none sm:grid-cols-8">
            {pillarOptions.map((n) => (
              <button key={n} onClick={() => setSnapNum(n)} aria-pressed={snapNum === n} className={cls('num h-11 rounded-[11px] text-[12px] font-bold', snapNum === n ? 'bg-accent text-white' : 'bg-inset text-ink')}>{n}</button>
            ))}
          </div>
        </div>
        <button className="btn-primary" data-testid="snap-apply" onClick={applySnap}><Crosshair size={16} /> {t('route.snap_apply')}</button>
      </Sheet>

      <Sheet open={!!scratchConfirmFor} onClose={() => setScratchConfirmFor(null)} title={t('today.scratch_confirm_title')}>
        {scratchConfirmFor && (
          <div data-testid="scratch-confirm-sheet">
            <div className="num text-[46px] font-bold leading-none text-bad" data-testid="scratch-confirm-plate">
              {scratchConfirmFor.plate || scratchConfirmFor.pillar_code}
            </div>
            <p className="t-secondary pretty mt-2 text-ink2">
              {t('today.scratch_confirm_body', { plate: scratchConfirmFor.plate || scratchConfirmFor.pillar_code })}
            </p>
            <div className="num mt-2 text-[14px] font-bold text-route">{scratchConfirmFor.floor_code} · {scratchConfirmFor.pillar_code}</div>
            {scratchConfirmFor.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">{scratchConfirmFor.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
            )}
            <button
              type="button"
              className="btn-primary mt-4 min-h-[64px] text-[17px] font-bold"
              data-testid="scratch-confirm-ok"
              onClick={async () => { const j = scratchConfirmFor; setScratchConfirmFor(null); await completeJob(j.id); }}
            >
              <Check size={18} /> {t('today.scratch_confirm_ok')}
            </button>
            <button type="button" className="btn-quiet mt-2 w-full" data-testid="scratch-confirm-cancel" onClick={() => setScratchConfirmFor(null)}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </Sheet>

      <Sheet open={!!selectedJob} onClose={() => setSelectedJob(null)} title={selectedJob ? `${selectedJob.floor_code} · ${selectedJob.pillar_code}` : ''}>
        {selectedJob && (
          <div>
            <div className="num mb-1 text-[44px] font-bold leading-none">{selectedJob.plate || '—'}</div>
            <div className="t-secondary mb-3 text-ink2">{selectedJob.model_text || vehicles.find((v) => v.plate_key === selectedJob.plate_key)?.model || ''}</div>
            <div className="mb-3 flex flex-wrap gap-1.5">{selectedJob.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}</div>
            {selectedJob.note_original && <div className="card-inset mb-3 flex items-start gap-1.5 p-3 text-[14px]" lang="ko"><Pencil size={12} className="mt-1 shrink-0 text-ink3" /> <span>{selectedJob.note_original}</span></div>}
            <div className="t-caption mb-3 text-ink3">#{selectedJob.route_order} · {t(`job.st_${selectedJob.status}` as any)}{selectedJob.duration_sec ? ` · ${Math.round(selectedJob.duration_sec / 60)} ${t('common.min')}` : ''}</div>
            <div className="flex gap-2">
              <button className="btn-quiet flex-1 !min-h-[48px] text-[13px]" data-testid="route-edit-job" onClick={() => { const j = selectedJob; setSelectedJob(null); setEditJob(j); }}>
                <Pencil size={14} /> {t('route.edit_job')}
              </button>
              {selectedJob.status !== 'done' && (
                <button className="btn-primary flex-1 !min-h-[48px] !w-auto text-[14px]" data-testid="route-selected-done" onClick={() => { const j = selectedJob; setSelectedJob(null); requestDone(j); }}>
                  <Check size={16} /> {t('today.done_next')}
                </button>
              )}
            </div>
          </div>
        )}
      </Sheet>

      <JobEditor open={!!editJob} onClose={() => setEditJob(null)} job={editJob} />
      <AddCarsSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

function dirName(deg: number, t: (k: any) => string): string {
  const d = ((deg % 360) + 360) % 360;
  if (d >= 315 || d < 45) return t('route.compass_n');
  if (d < 135) return t('route.compass_e');
  if (d < 225) return t('route.compass_s');
  return t('route.compass_w');
}
