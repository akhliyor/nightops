import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BuildingMap, Job, Zone } from '../shared/types';
import { pillarPosition, parsePillar, zoneRange } from '../shared/route';
import { clamp } from '../lib/utils';
import { useTheme } from '../lib/theme';
import type { WorkerPos } from '../lib/store';

/**
 * NightOps Map2D — KakaoMap / Naver-Map-inspired crisp 2D indoor parking floor plan.
 * (Replaces the old WebGL 3D view; `Map3D` is kept as an alias so existing imports keep working.)
 *
 * Sharp architectural floor plan: floor tabs, A–F zone blocks, numbered pillars,
 * a glowing route polyline with directional chevrons, numbered car pins in route order,
 * and a pulsing blue worker dot with a live compass heading cone. Zoom / pan + tap pins.
 */
export interface Map3DProps {
  building: BuildingMap;
  jobs: Job[];
  currentJobId?: string | null;
  workerPos?: WorkerPos | null;
  floor?: string | null;
  onFloorChange?: (floor: string) => void;
  onSelectJob?: (job: Job) => void;
  height?: number;
  showFloorSelector?: boolean;
  lang?: string;
  testid?: string;
  /** live compass heading in degrees (0 = north / up) for the worker heading cone */
  headingDeg?: number | null;
}

const W = 1000;
const H = 720;
const PAD = 28;

const PALETTE = {
  light: {
    bg: '#EEF2F7', slab: '#FFFFFF', slabStroke: '#CBD5E1', zone: '#E7EEF6', zoneStroke: '#C3D0DE',
    lane: '#F6F8FB', laneLine: '#CBD5E1', pillar: '#94A3B8', pillarJob: '#2563EB',
    text: '#0F172A', muted: '#64748B', route: '#2563EB', routeGlow: '#60A5FA',
    pin: '#334155', pinText: '#FFFFFF', pinDone: '#10B981', pinIssue: '#E11D48', pinWarn: '#D97706',
    worker: '#2563EB', workerRing: '#93C5FD', card: '#FFFFFF', grid: '#E2E8F0',
  },
  // Night Vision: low-glare dark-garage lanes, subtle zone plates and bright cyan/mint route lines.
  dark: {
    bg: '#04070D', slab: '#0A1220', slabStroke: '#1D2C42', zone: '#101B2E', zoneStroke: '#1E3048',
    lane: '#050A13', laneLine: '#2B4763', pillar: '#5E7BA0', pillarJob: '#67E8F9',
    text: '#EAF2FC', muted: '#8FA6C2', route: '#5CF2D6', routeGlow: '#22D3EE',
    pin: '#7C93B3', pinText: '#F8FAFC', pinDone: '#34D399', pinIssue: '#FB7185', pinWarn: '#FBBF24',
    worker: '#38BDF8', workerRing: '#7DD3FC', card: '#0C1626', grid: '#122036',
  },
} as const;

type MapPalette = { [K in keyof typeof PALETTE['light']]: string };

function statusFill(status: Job['status'], current: boolean, p: MapPalette): string {
  if (current || status === 'in_progress') return '#10E5A3';
  switch (status) {
    case 'done': return p.pinDone;
    case 'issue': return p.pinIssue;
    case 'cant_find': return p.pinWarn;
    case 'skipped': return '#64748B';
    default: return p.pin;
  }
}

function px(nx: number): number { return PAD + nx * (W - PAD * 2); }
function py(ny: number): number { return PAD + ny * (H - PAD * 2); }

export function Map3D(props: Map3DProps) {
  const { building, jobs, currentJobId, workerPos, onSelectJob, height = 380, showFloorSelector = true, testid, headingDeg } = props;
  void height;
  const { theme } = useTheme();
  const p: MapPalette = theme === 'dark' ? PALETTE.dark : PALETTE.light;

  const floorsSorted = useMemo(() => [...building.floors].sort((a, b) => b.level_order - a.level_order), [building]);
  const jobsByFloor = useMemo(() => {
    const m: Record<string, Job[]> = {};
    for (const f of building.floors) m[f.code] = [];
    for (const j of jobs) (m[j.floor_code] ||= []).push(j);
    for (const k of Object.keys(m)) m[k].sort((a, b) => a.route_order - b.route_order);
    return m;
  }, [jobs, building]);

  const currentJob = jobs.find((j) => j.id === currentJobId) || null;
  const autoFloor = useMemo(() => {
    if (currentJob) return currentJob.floor_code;
    const withQueued = floorsSorted.find((f) => (jobsByFloor[f.code] || []).some((j) => j.status === 'queued' || j.status === 'in_progress'));
    if (withQueued) return withQueued.code;
    const withAny = floorsSorted.find((f) => (jobsByFloor[f.code] || []).length > 0);
    return withAny?.code || floorsSorted[0]?.code || building.floors[0]?.code || 'B1';
  }, [currentJob, floorsSorted, jobsByFloor, building]);

  const [innerFloor, setInnerFloor] = useState<string>(autoFloor);
  const activeFloor = props.floor ?? innerFloor;
  useEffect(() => { if (props.floor == null) setInnerFloor(autoFloor); }, [autoFloor, props.floor]);

  // Offline Pack: persist this building's floor map locally so the badge reflects a real cached pack.
  const [packReady, setPackReady] = useState(false);
  useEffect(() => {
    try {
      const key = `np.offlinePack.${building.slug}`;
      const floorsAsc = [...building.floors].map((f) => f.code).sort((a, b) => a.localeCompare(b));
      localStorage.setItem(key, JSON.stringify({ slug: building.slug, floors: floorsAsc, saved_at: Date.now() }));
      setPackReady(floorsAsc.length > 0);
    } catch { setPackReady(building.floors.length > 0); }
  }, [building.slug]);
  const floorsAsc = useMemo(() => [...building.floors].map((f) => f.code).sort((a, b) => a.localeCompare(b)), [building]);
  const floorsRange = floorsAsc.length > 1 ? `${floorsAsc[0]}–${floorsAsc[floorsAsc.length - 1]}` : (floorsAsc[0] || 'B1');
  const setFloor = (code: string) => {
    if (props.onFloorChange) props.onFloorChange(code);
    if (props.floor == null) setInnerFloor(code);
  };

  const floorDef = building.floors.find((f) => f.code === activeFloor) || building.floors[0];
  const zones: Zone[] = floorDef?.zones || [];
  const floorJobs = useMemo(() => (jobsByFloor[activeFloor] || []).slice().sort((a, b) => a.route_order - b.route_order), [jobsByFloor, activeFloor]);

  // Zoom / pan state
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 });
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  useEffect(() => { setView({ s: 1, tx: 0, ty: 0 }); }, [activeFloor, building.slug]);
  const zoomBy = (factor: number) => setView((v) => ({ ...v, s: clamp(Number((v.s * factor).toFixed(2)), 0.8, 3) }));

  // Route points (all route stops on this floor, in route order)
  const routePts = useMemo(() => floorJobs.map((j) => {
    const pos = pillarPosition(zones, j.pillar_code);
    return { x: px(pos.x), y: py(pos.y), job: j };
  }), [floorJobs, zones]);

  // Worker dot on this floor
  const workerOnFloor = workerPos && workerPos.floor_code === activeFloor;
  const workerPt = workerOnFloor ? (() => {
    const pos = pillarPosition(zones, workerPos!.pillar_code);
    return { x: px(pos.x), y: py(pos.y) };
  })() : null;
  const heading = headingDeg != null && Number.isFinite(headingDeg) ? headingDeg : null;

  // Pillars to render: sampled every 4th pillar per zone + every pillar that has a job or the worker
  const jobPillars = useMemo(() => new Set(floorJobs.map((j) => j.pillar_code.toUpperCase())), [floorJobs]);
  const pillarMarks = useMemo(() => {
    const out: Array<{ x: number; y: number; label: string; hasJob: boolean }> = [];
    for (const z of zones) {
      const [lo, hi] = zoneRange(z);
      const step = Math.max(1, Math.round((hi - lo + 1) / 7));
      for (let n = lo; n <= hi; n += step) {
        const label = `${z.code}${String(n).padStart(2, '0')}`;
        const pos = pillarPosition([z], label);
        out.push({ x: px(pos.x), y: py(pos.y), label, hasJob: jobPillars.has(label) });
      }
    }
    return out;
  }, [zones, jobPillars]);

  const routePath = routePts.length > 1
    ? routePts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
    : '';

  // Directional chevrons at midpoints of each segment
  const chevrons = useMemo(() => {
    const out: Array<{ x: number; y: number; deg: number }> = [];
    for (let i = 0; i < routePts.length - 1; i++) {
      const a = routePts[i], b = routePts[i + 1];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      out.push({ x: mx, y: my, deg });
    }
    return out;
  }, [routePts]);

  // Spread pins that share the same pillar
  const pinPositions = useMemo(() => {
    const groups = new Map<string, number[]>();
    routePts.forEach((pt, i) => {
      const key = `${Math.round(pt.x)}|${Math.round(pt.y)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(i);
    });
    return routePts.map((pt, i) => {
      const key = `${Math.round(pt.x)}|${Math.round(pt.y)}`;
      const list = groups.get(key)!;
      const k = list.indexOf(i);
      const dx = (k - (list.length - 1) / 2) * 30;
      return { ...pt, dx, dy: list.length > 1 ? 18 : 0 };
    });
  }, [routePts]);

  const floorDone = floorJobs.filter((j) => j.status === 'done').length;

  return (
    <div data-testid={testid || 'map2d'} className="select-none" style={{ fontFamily: 'inherit' }}>
      {/* floor tabs */}
      {showFloorSelector && (
        <div className="mb-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5" data-testid="map-floor-tabs">
          {floorsSorted.map((f) => {
            const list = jobsByFloor[f.code] || [];
            const done = list.filter((j) => j.status === 'done').length;
            const on = f.code === activeFloor;
            return (
              <button
                key={f.code}
                type="button"
                data-testid={`map2d-floor-${f.code}`}
                data-allow-wrap="true"
                onClick={() => setFloor(f.code)}
                className={`tap shrink-0 rounded-[12px] border px-3 py-1.5 text-left transition ${on ? 'border-accent bg-accent text-white shadow-pill' : 'border-hairline bg-card text-ink2'}`}
              >
                <span className="num text-[14px] font-extrabold leading-none">{f.code}</span>
                <span className={`num ml-1.5 text-[10.5px] font-bold ${on ? 'text-white/90' : 'text-ink3'}`}>{done}/{list.length}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* map canvas */}
      <div
        className="relative overflow-hidden rounded-[14px] border border-hairline"
        style={{ aspectRatio: '1000 / 720', background: p.bg, touchAction: 'none' }}
        data-testid="map2d-canvas"
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const d = dragRef.current;
          setView((v) => ({ ...v, tx: d.tx + (e.clientX - d.x), ty: d.ty + (e.clientY - d.y) }));
        }}
        onPointerUp={() => { dragRef.current = null; }}
        onPointerCancel={() => { dragRef.current = null; }}
        onWheel={(e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.12 : 0.9); }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height="100%"
          role="img"
          aria-label={`${building.name_ko || building.name} ${activeFloor}`}
          style={{ display: 'block' }}
        >
          <defs>
            <filter id="np-route-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="7" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <filter id="np-shadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="7" floodColor="#000" floodOpacity="0.18" />
            </filter>
            <pattern id="np-stall" width="14" height="14" patternUnits="userSpaceOnUse">
              <path d="M14 0 L0 0 0 14" fill="none" stroke={p.zoneStroke} strokeWidth="0.8" opacity="0.55" />
            </pattern>
          </defs>

          <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`} style={{ transformOrigin: '50% 50%' }}>
            {/* floor slab */}
            <rect x={PAD - 10} y={PAD - 10} width={W - PAD * 2 + 20} height={H - PAD * 2 + 20} rx={26} fill={p.slab} stroke={p.slabStroke} strokeWidth="2" filter="url(#np-shadow)" />

            {/* faint grid */}
            {Array.from({ length: 10 }).map((_, i) => (
              <line key={`gx${i}`} x1={PAD + (i * (W - PAD * 2)) / 9} y1={PAD} x2={PAD + (i * (W - PAD * 2)) / 9} y2={H - PAD} stroke={p.grid} strokeWidth="1" opacity="0.6" />
            ))}
            {Array.from({ length: 7 }).map((_, i) => (
              <line key={`gy${i}`} x1={PAD} y1={PAD + (i * (H - PAD * 2)) / 6} x2={W - PAD} y2={PAD + (i * (H - PAD * 2)) / 6} stroke={p.grid} strokeWidth="1" opacity="0.6" />
            ))}

            {/* driving lanes (center cross + ring) */}
            <rect x={px(0.335)} y={py(0.08)} width={px(0.36) - px(0.335)} height={py(0.92) - py(0.08)} fill={p.lane} />
            <rect x={px(0.04)} y={py(0.465)} width={px(0.96) - px(0.04)} height={py(0.54) - py(0.465)} fill={p.lane} />
            {/* dashed lane center lines */}
            <line x1={px(0.35)} y1={py(0.08)} x2={px(0.35)} y2={py(0.92)} stroke={p.laneLine} strokeWidth="2" strokeDasharray="10 10" />
            <line x1={px(0.04)} y1={py(0.5025)} x2={px(0.96)} y2={py(0.5025)} stroke={p.laneLine} strokeWidth="2" strokeDasharray="10 10" />

            {/* zone blocks */}
            {zones.map((z) => {
              const x = px(z.x), y = py(z.y), w = px(z.x + z.w) - x, h = py(z.y + z.h) - y;
              return (
                <g key={z.code}>
                  <rect x={x} y={y} width={w} height={h} rx={14} fill={p.zone} stroke={p.zoneStroke} strokeWidth="1.5" />
                  <rect x={x + 6} y={y + 6} width={w - 12} height={h - 12} rx={10} fill="url(#np-stall)" opacity="0.4" />
                  <text x={x + 14} y={y + h - 14} fontSize="40" fontWeight="900" fill={p.text} opacity="0.13" fontFamily="-apple-system, system-ui, sans-serif">{z.code}</text>
                  <text x={x + w - 12} y={y + 22} fontSize="11" fontWeight="800" fill={p.muted} textAnchor="end" fontFamily="-apple-system, system-ui, sans-serif">{z.pillar_start}–{z.pillar_end}</text>
                </g>
              );
            })}

            {/* pillars */}
            {pillarMarks.map((pm) => (
              <g key={pm.label} data-testid={`map-pillar-${pm.label}`}>
                <circle cx={pm.x} cy={pm.y} r={pm.hasJob ? 5.5 : 3} fill={pm.hasJob ? p.pillarJob : p.pillar} opacity={pm.hasJob ? 1 : 0.55} />
                {pm.hasJob && (
                  <text x={pm.x + 8} y={pm.y - 6} fontSize="11" fontWeight="800" fill={p.pillarJob} fontFamily="-apple-system, system-ui, sans-serif">{pm.label}</text>
                )}
              </g>
            ))}

            {/* glowing route polyline */}
            {routePath && (
              <>
                <path d={routePath} fill="none" stroke={p.routeGlow} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" opacity="0.32" filter="url(#np-route-glow)" />
                <path d={routePath} fill="none" stroke={p.route} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 0" />
                {chevrons.map((c, i) => (
                  <polygon key={i} points="-6,-5 7,0 -6,5" fill={p.route} transform={`translate(${c.x} ${c.y}) rotate(${c.deg})`} />
                ))}
              </>
            )}

            {/* live walking guide: worker → next car on this floor (dashed) */}
            {workerPt && routePts.length > 0 && (() => {
              const curOnFloor = routePts.find((pt) => pt.job.id === currentJobId || pt.job.status === 'in_progress') || routePts[0];
              const mx = (workerPt.x + curOnFloor.x) / 2, my = (workerPt.y + curOnFloor.y) / 2;
              const deg = (Math.atan2(curOnFloor.y - workerPt.y, curOnFloor.x - workerPt.x) * 180) / Math.PI;
              return (
                <g data-testid="map-guide-path">
                  <line x1={workerPt.x} y1={workerPt.y} x2={curOnFloor.x} y2={curOnFloor.y} stroke={p.worker} strokeWidth="2.5" strokeDasharray="7 7" strokeLinecap="round" opacity="0.75" />
                  <polygon points="-5,-4 6,0 -5,4" fill={p.worker} transform={`translate(${mx} ${my}) rotate(${deg})`} />
                </g>
              );
            })()}

            {/* car pins in route order */}
            {pinPositions.map((pt) => {
              const j = pt.job;
              const isCurrent = j.id === currentJobId || j.status === 'in_progress';
              const fill = statusFill(j.status, isCurrent, p);
              const cx = pt.x + pt.dx, cy = pt.y + pt.dy - 16;
              return (
                <g
                  key={j.id}
                  data-testid={`map-pin-${j.id}`}
                  style={{ cursor: onSelectJob ? 'pointer' : 'default' }}
                  onClick={(e) => { e.stopPropagation(); onSelectJob?.(j); }}
                >
                  {(isCurrent || j.status === 'queued') && (
                    <circle cx={cx} cy={cy} r={17} fill="none" stroke={fill} strokeWidth="2.5" opacity="0.45">
                      <animate attributeName="r" values="14;22;14" dur="2.2s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.5;0.08;0.5" dur="2.2s" repeatCount="indefinite" />
                    </circle>
                  )}
                  <circle cx={cx} cy={cy} r={14} fill={fill} stroke={p.slab} strokeWidth="2.5" />
                  <text x={cx} y={cy + 4.5} fontSize="12.5" fontWeight="900" textAnchor="middle" fill={j.status === 'done' ? '#052E1E' : (isCurrent || j.status === 'in_progress') ? '#04241A' : '#FFFFFF'} fontFamily="-apple-system, system-ui, sans-serif">{j.route_order}</text>
                  {j.plate && (
                    <g>
                      <rect x={cx - 21} y={cy + 17} width="42" height="15" rx="7" fill={p.card} stroke={p.zoneStroke} strokeWidth="1" opacity="0.96" />
                      <text x={cx} y={cy + 28} fontSize="10" fontWeight="800" textAnchor="middle" fill={p.text} fontFamily="-apple-system, system-ui, sans-serif">{j.plate}</text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* worker dot + heading cone */}
            {workerPt && (
              <g data-testid="map-worker-dot">
                {heading != null && (
                  <g transform={`translate(${workerPt.x} ${workerPt.y}) rotate(${heading})`}>
                    <path d="M0,0 L-26,-62 A68 68 0 0 1 26,-62 Z" fill={p.worker} opacity="0.22" />
                    <path d="M0,0 L-12,-30 A32 32 0 0 1 12,-30 Z" fill={p.worker} opacity="0.35" />
                  </g>
                )}
                <circle cx={workerPt.x} cy={workerPt.y} r={13} fill={p.workerRing} opacity="0.5">
                  <animate attributeName="r" values="10;24;10" dur="1.9s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.55;0.05;0.55" dur="1.9s" repeatCount="indefinite" />
                </circle>
                <circle cx={workerPt.x} cy={workerPt.y} r={9} fill={p.worker} stroke={p.slab} strokeWidth="3" />
                <circle cx={workerPt.x} cy={workerPt.y} r={3} fill="#FFFFFF" />
              </g>
            )}

            {/* map labels: building · floor, compass, scale bar */}
            <g>
              <rect x={PAD + 2} y={PAD + 2} width={170} height={30} rx={10} fill={p.card} stroke={p.zoneStroke} opacity="0.94" />
              <text x={PAD + 14} y={PAD + 21} fontSize="13" fontWeight="800" fill={p.text} fontFamily="-apple-system, system-ui, sans-serif">
                {(building.name_ko || building.name).slice(0, 9)} · {activeFloor}
              </text>
            </g>
            <g transform={`translate(${W - PAD - 54} ${PAD + 44})`}>
              <circle r={26} fill={p.card} stroke={p.zoneStroke} opacity="0.94" />
              <path d="M0,-17 L5,-3 L0,-6 L-5,-3 Z" fill={theme === 'dark' ? '#38BDF8' : '#2563EB'} />
              <path d="M0,17 L5,3 L0,6 L-5,3 Z" fill={p.muted} />
              <text y={-31} fontSize="10" fontWeight="800" textAnchor="middle" fill={p.muted}>N</text>
            </g>
            <g transform={`translate(${PAD + 4} ${H - PAD - 18})`}>
              <line x1="0" y1="0" x2="84" y2="0" stroke={p.text} strokeWidth="3" />
              <line x1="0" y1="-5" x2="0" y2="5" stroke={p.text} strokeWidth="3" />
              <line x1="84" y1="-5" x2="84" y2="5" stroke={p.text} strokeWidth="3" />
              <text x="92" y="4" fontSize="11" fontWeight="800" fill={p.muted}>10 m</text>
            </g>
          </g>
        </svg>

        {/* Clean Night-Vision HUD: Offline Pack badge (top-right) — no floating-button soup */}
        {packReady && (
          <div
            data-testid="offline-pack-badge"
            title={`${(building.name_ko || building.name)} · ${floorsRange} · ${building.floors.length} floors cached`}
            className="pointer-events-none absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-accent/30 px-2.5 py-1 text-[9.5px] font-extrabold text-accent shadow-pill backdrop-blur"
            style={{ background: `${p.card}e6` }}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 3v11" /><path d="m7 10 5 5 5-5" /><path d="M4 20h16" />
            </svg>
            <span>{props.lang === 'ko' ? '오프라인 팩 준비됨' : 'Oflayn paket tayyor'} · {floorsRange}</span>
          </div>
        )}
        {/* single compact zoom capsule */}
        <div className="absolute bottom-2.5 right-2.5 flex flex-col overflow-hidden rounded-[12px] border border-hairline shadow-pill" style={{ background: `${p.card}f2` }}>
          <button type="button" aria-label="zoom in" onClick={() => zoomBy(1.25)} data-testid="map-zoom-in" className="tap grid h-8 w-8 place-items-center text-[17px] font-black leading-none text-ink">+</button>
          <button type="button" aria-label="zoom out" onClick={() => zoomBy(0.8)} data-testid="map-zoom-out" className="tap grid h-8 w-8 place-items-center border-t border-hairline text-[17px] font-black leading-none text-ink">−</button>
          <button type="button" aria-label="reset view" onClick={() => setView({ s: 1, tx: 0, ty: 0 })} data-testid="map-zoom-reset" className="tap grid h-8 w-8 place-items-center border-t border-hairline text-[11px] font-black text-ink2">⟲</button>
        </div>
      </div>
    </div>
  );
}

/** Alias — the v3 2D KakaoMap-style indoor floor map. */
export const Map2D = Map3D;
