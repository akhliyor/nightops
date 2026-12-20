import type { Zone } from './types';

export interface RouteJobLike {
  id: string;
  floor_code: string;
  pillar_code: string;
  zone?: string;
}

export interface RouteInput<T extends RouteJobLike = RouteJobLike> {
  jobs: T[];
  floorOrder: string[];
  zonesByFloor: Record<string, Zone[]>;
  serpentine?: boolean;
  workerStart?: { floor_code: string; pillar_code: string } | null;
  startFromMyFloor?: boolean;
}

export interface RoutedJob<T extends RouteJobLike = RouteJobLike> {
  job: T;
  route_order: number;
  route_section: string;
  walk_seconds_est: number;
  x: number; // normalized floor coord 0..1
  y: number;
}

export interface RouteResult<T extends RouteJobLike = RouteJobLike> {
  ordered: RoutedJob<T>[];
  total_walk_sec: number;
  floor_sequence: string[];
}

// Virtual floor plane in meters (normalized 0..1 maps to this)
export const FLOOR_W_M = 96;
export const FLOOR_H_M = 64;
export const WALK_M_PER_SEC = 75 / 60; // 75 m/min
export const FLOOR_TRANSITION_SEC = 20;

export function parsePillar(pillar: string): { zone: string; num: number } {
  const m = /^([A-Za-z])\s*-?\s*(\d{1,3})$/.exec((pillar || '').trim());
  if (!m) return { zone: '', num: 999 };
  return { zone: m[1].toUpperCase(), num: parseInt(m[2], 10) };
}

export function zoneCodeFor(pillar: string): string {
  return parsePillar(pillar).zone;
}

export function zoneRange(z: Zone): [number, number] {
  const a = parsePillar(z.pillar_start).num;
  const b = parsePillar(z.pillar_end).num;
  return [Math.min(a, b), Math.max(a, b)];
}

/** Normalized 0..1 position of a pillar inside its zone rectangle. */
export function pillarPosition(zones: Zone[], pillar: string): { x: number; y: number; zone: string } {
  const { zone, num } = parsePillar(pillar);
  const z = zones.find((zz) => zz.code.toUpperCase() === zone);
  if (!z) {
    // deterministic fallback grid when zone is unknown
    const idx = zone ? zone.charCodeAt(0) - 65 : 0;
    const col = Math.max(0, idx) % 3;
    const row = Math.floor(Math.max(0, idx) / 3) % 2;
    return { x: 0.18 + col * 0.32, y: 0.27 + row * 0.46, zone };
  }
  const [lo, hi] = zoneRange(z);
  const span = Math.max(1, hi - lo);
  const t = Math.min(1, Math.max(0, (num - lo) / span));
  const horizontal = z.w >= z.h;
  // Pillars line the long axis in a row (visual center lane offset)
  if (horizontal) {
    return { x: z.x + z.w * (0.08 + 0.84 * t), y: z.y + z.h * 0.5, zone };
  }
  return { x: z.x + z.w * 0.5, y: z.y + z.h * (0.08 + 0.84 * t), zone };
}

export function metersBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot((a.x - b.x) * FLOOR_W_M, (a.y - b.y) * FLOOR_H_M);
}

export function manhattanMeters(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.abs(a.x - b.x) * FLOOR_W_M + Math.abs(a.y - b.y) * FLOOR_H_M;
}

function walkSeconds(distMeters: number): number {
  return Math.max(1, Math.round(distMeters / WALK_M_PER_SEC));
}

function pathLength(pts: Array<{ x: number; y: number }>): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += manhattanMeters(pts[i - 1], pts[i]);
  return d;
}

/** 2-opt local pass on a floor segment (open path). Keeps order if no meaningful improvement. */
function twoOpt<T extends RouteJobLike>(items: Array<{ job: T; x: number; y: number }>, start: { x: number; y: number } | null): Array<{ job: T; x: number; y: number }> {
  if (items.length < 3) return items;
  const arr = [...items];
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => manhattanMeters(a, b);
  let best = arr;
  const score = (a: Array<{ x: number; y: number }>) => pathLength(start ? [start, ...a] : a);
  let bestScore = score(best);
  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    for (let i = 1; i < best.length - 1; i++) {
      for (let k = i + 1; k < best.length; k++) {
        const cand = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
        const s = score(cand);
        if (s + 4 < bestScore) { // require >4 m improvement to avoid churn
          best = cand;
          bestScore = s;
          improved = true;
        }
      }
    }
  }
  void dist;
  return best;
}

export function optimizeRoute<T extends RouteJobLike>(input: RouteInput<T>): RouteResult<T> {
  const { jobs, floorOrder, zonesByFloor, serpentine = true } = input;
  if (jobs.length === 0) return { ordered: [], total_walk_sec: 0, floor_sequence: [] };

  const orderBase = floorOrder.length ? floorOrder : [...new Set(jobs.map((j) => j.floor_code))];
  const present = new Set(jobs.map((j) => j.floor_code));
  let seq = orderBase.filter((f) => present.has(f));
  for (const f of present) if (!seq.includes(f)) seq.push(f);

  if (input.startFromMyFloor && input.workerStart && seq.includes(input.workerStart.floor_code)) {
    const idx = seq.indexOf(input.workerStart.floor_code);
    seq = [...seq.slice(idx), ...seq.slice(0, idx)];
  }

  const result: RoutedJob<T>[] = [];
  let prevPos: { x: number; y: number } | null = null;
  let prevFloor: string | null = null;
  let totalWalk = 0;
  let order = 0;

  const workerStartPos = input.workerStart
    ? pillarPosition(zonesByFloor[input.workerStart.floor_code] ?? [], input.workerStart.pillar_code)
    : null;

  seq.forEach((floor, floorIdx) => {
    const zones = zonesByFloor[floor] ?? [];
    const floorJobs = jobs.filter((j) => j.floor_code === floor);

    const posOf = (j: T) => {
      const p = pillarPosition(zones, j.pillar_code);
      return { job: j, x: p.x, y: p.y, zone: p.zone || zoneCodeFor(j.pillar_code) };
    };

    // Serpentine baseline: alternate zone + pillar direction per floor sequence index
    const rev = serpentine && floorIdx % 2 === 1;
    const sortedZones = [...zones].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const zoneRank = (code: string) => {
      const i = sortedZones.findIndex((z) => z.code.toUpperCase() === code.toUpperCase());
      return i >= 0 ? i : code.charCodeAt(0);
    };
    let items = floorJobs.map(posOf).map((it) => ({ ...it, zr: zoneRank(it.zone), pn: parsePillar(it.job.pillar_code).num }));
    items.sort((a, b) => {
      if (a.zr !== b.zr) return rev ? b.zr - a.zr : a.zr - b.zr;
      return rev ? b.pn - a.pn : a.pn - b.pn;
    });
    let arr: Array<{ job: T; x: number; y: number }> = items.map(({ job, x, y }) => ({ job, x, y }));

    // Nearest-neighbor from the worker's current position on the worker's floor
    const isWorkerFloor = !!input.workerStart && input.workerStart.floor_code === floor;
    let startPos: { x: number; y: number } | null = null;
    if (isWorkerFloor && workerStartPos) {
      startPos = { x: workerStartPos.x, y: workerStartPos.y };
      const remaining = [...arr];
      const nn: Array<{ job: T; x: number; y: number }> = [];
      let cur = startPos;
      while (remaining.length) {
        let bi = 0;
        let bd = Infinity;
        remaining.forEach((r, i) => {
          const d = manhattanMeters(cur, r);
          if (d < bd) { bd = d; bi = i; }
        });
        const pick = remaining.splice(bi, 1)[0];
        nn.push(pick);
        cur = pick;
      }
      arr = nn;
    }

    arr = twoOpt(arr, startPos ?? (prevPos && prevFloor === floor ? prevPos : null));

    for (const it of arr) {
      const from = prevPos && prevFloor === floor ? prevPos : (it === arr[0] && startPos ? startPos : prevPos);
      let sec = 0;
      if (from) sec = walkSeconds(manhattanMeters(from, it));
      else sec = 10; // startup walk from elevator/ramp to the first car
      if (prevFloor && prevFloor !== floor) sec += FLOOR_TRANSITION_SEC;
      totalWalk += sec;
      order += 1;
      const zone = zoneCodeFor(it.job.pillar_code) || zoneCodeFor(it.job.pillar_code);
      result.push({
        job: it.job,
        route_order: order,
        route_section: `${floor}-${zone}`,
        walk_seconds_est: sec,
        x: it.x,
        y: it.y,
      });
      prevPos = { x: it.x, y: it.y };
      prevFloor = floor;
    }
  });

  return { ordered: result, total_walk_sec: totalWalk, floor_sequence: seq };
}

/** Human next-step hint: same zone / next zone / change floor via ramp. */
export function nextHint(prev: { floor_code: string; pillar_code: string } | null, next: { floor_code: string; pillar_code: string }): 'same_floor' | 'same_zone' | 'floor_change' | 'start' {
  if (!prev) return 'start';
  if (prev.floor_code !== next.floor_code) return 'floor_change';
  if (zoneCodeFor(prev.pillar_code) === zoneCodeFor(next.pillar_code)) return 'same_zone';
  return 'same_floor';
}

/* ── v2 incremental merge: reroute ONLY the remaining queued/in-progress jobs ──
 * Completed / skipped / issue / cant_find cars keep their route_order untouched.
 * New cars are appended and the remaining set is re-optimized from the last done car.
 * Drip-feed rule (§7.1): a car dropped on a floor the worker has already finished never
 * reshuffles walked cars — it is flagged as a 복귀 / Qaytish tail item at the end of the route. */
export interface MergeRouteJob extends RouteJobLike {
  id: string;
  route_order: number;
  status?: string;
  done_at?: number | null;
}

/** Marker stored in route_section (and returned as `tail: true`) for a return-trip car. */
export const RETURN_TAIL_SECTION = '복귀 · Qaytish';

export function isReturnTailJob(j: { route_section?: string | null } | null | undefined): boolean {
  const s = j?.route_section || '';
  return s === RETURN_TAIL_SECTION || (s.includes('Qaytish') && s.includes('복귀')) || s.startsWith('복귀');
}

export interface MergeRouteResult {
  remaining: Array<{ id: string; route_order: number; route_section: string; walk_seconds_est: number; tail?: boolean }>;
  untouched_ids: string[];
  remaining_ids: string[];
  tail_ids: string[];
  base_order: number;
}

export function mergeRemainingRoute(
  existing: MergeRouteJob[],
  added: MergeRouteJob[],
  floorOrder: string[],
  zonesByFloor: Record<string, Zone[]>,
): MergeRouteResult {
  const isActive = (j: MergeRouteJob) => j.status === 'queued' || j.status === 'in_progress';
  const activeExisting = existing.filter(isActive);
  const untouched = existing.filter((j) => !isActive(j));
  // Floors the worker has already finished: at least one done/skipped car there and nothing active left.
  const activeFloors = new Set(activeExisting.map((j) => j.floor_code));
  const clearedFloors = new Set(untouched.filter((j) => j.status === 'done' || j.status === 'skipped' || j.status === 'issue' || j.status === 'cant_find').map((j) => j.floor_code));
  // v3.0.14 — a cleared floor is a "return tail" only when the worker has ALREADY moved on to active cars elsewhere.
  // If the whole shift was finished (or nothing else is waiting), a new batch on that floor simply resumes the normal route.
  const finishedFloors = new Set(activeExisting.length > 0 ? [...clearedFloors].filter((f) => !activeFloors.has(f)) : []);
  const tailAdded = added.filter((j) => finishedFloors.has(j.floor_code));
  const normalAdded = added.filter((j) => !finishedFloors.has(j.floor_code));
  const remaining = [...activeExisting, ...normalAdded];
  const base = untouched.reduce((m, j) => Math.max(m, j.route_order || 0), 0);
  const lastDone = [...existing]
    .filter((j) => j.status === 'done' || j.status === 'skipped')
    .sort((a, b) => (b.done_at || 0) - (a.done_at || 0))[0];
  const res = optimizeRoute({
    jobs: remaining,
    floorOrder,
    zonesByFloor,
    serpentine: true,
    workerStart: lastDone ? { floor_code: lastDone.floor_code, pillar_code: lastDone.pillar_code } : null,
    startFromMyFloor: !!lastDone,
  });
  const byId = new Map(res.ordered.map((o) => [o.job.id, o]));
  const out: MergeRouteResult['remaining'] = remaining.map((j) => {
    const r = byId.get(j.id);
    return {
      id: j.id,
      route_order: base + (r?.route_order ?? j.route_order),
      route_section: r?.route_section ?? '',
      walk_seconds_est: r?.walk_seconds_est ?? 0,
    };
  });
  // Return-trip tail: appended after every remaining car, never mixed into the walked route.
  const floorRank = (f: string) => { const i = floorOrder.indexOf(f); return i < 0 ? 999 : i; };
  const tailSorted = [...tailAdded].sort((a, b) => floorRank(a.floor_code) - floorRank(b.floor_code) || (a.pillar_code || '').localeCompare(b.pillar_code || ''));
  let tailOrder = out.reduce((m, r) => Math.max(m, r.route_order), base) + 1;
  for (const j of tailSorted) {
    out.push({ id: j.id, route_order: tailOrder++, route_section: RETURN_TAIL_SECTION, walk_seconds_est: 0, tail: true });
  }
  return {
    remaining: out,
    untouched_ids: untouched.map((j) => j.id),
    remaining_ids: [...remaining.map((j) => j.id), ...tailSorted.map((j) => j.id)],
    tail_ids: tailSorted.map((j) => j.id),
    base_order: base,
  };
}
