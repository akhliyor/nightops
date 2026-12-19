import { describe, expect, it } from 'vitest';
import { optimizeRoute, pillarPosition, metersBetween, nextHint, parsePillar } from '../src/shared/route';
import { getCatalogBuilding, zonesByFloor, ZENITH_SLUG } from '../src/shared/catalog';
import type { Job } from '../src/shared/types';

function mkJob(id: string, floor: string, pillar: string): Job {
  return {
    id, shift_id: 's', floor_code: floor, pillar_code: pillar, plate: id, plate_key: id,
    model_text: null, tags: [], note_original: null, route_order: 0, status: 'queued', source: 'dispatch_parse',
  };
}

const building = getCatalogBuilding(ZENITH_SLUG)!;
const zones = zonesByFloor(building);

describe('route optimizer — zero-backtrack serpentine B5→B1', () => {
  const jobs = [
    mkJob('a04', 'B5', 'A04'), mkJob('b19', 'B5', 'B19'),
    mkJob('c23', 'B4', 'C23'), mkJob('f60', 'B4', 'F60'), mkJob('f69', 'B4', 'F69'),
  ];

  it('orders floor B5 then B4; zone/pillar serpentine (descending on odd floor)', () => {
    const res = optimizeRoute({ jobs, floorOrder: building.floor_order!, zonesByFloor: zones, serpentine: true });
    expect(res.floor_sequence).toEqual(['B5', 'B4']);
    expect(res.ordered.map((o) => o.job.id)).toEqual(['a04', 'b19', 'f69', 'f60', 'c23']);
    expect(res.ordered.map((o) => o.route_order)).toEqual([1, 2, 3, 4, 5]);
    expect(res.ordered[0].route_section).toBe('B5-A');
    expect(res.ordered[2].route_section).toBe('B4-F');
    expect(res.ordered[4].route_section).toBe('B4-C');
  });

  it('starts from the worker floor with nearest-neighbor and re-sorts from here', () => {
    const res = optimizeRoute({
      jobs, floorOrder: building.floor_order!, zonesByFloor: zones, serpentine: true,
      workerStart: { floor_code: 'B4', pillar_code: 'F69' }, startFromMyFloor: true,
    });
    expect(res.floor_sequence[0]).toBe('B4');
    expect(res.ordered[0].job.id).toBe('f69');
    expect(res.ordered[1].job.id).toBe('f60'); // nearest neighbor on B4
    expect(res.ordered.slice(3).map((o) => o.job.id).sort()).toEqual(['a04', 'b19']);
  });

  it('adds a floor-transition walk estimate (20 s) and non-negative walk times', () => {
    const res = optimizeRoute({ jobs, floorOrder: building.floor_order!, zonesByFloor: zones });
    expect(res.total_walk_sec).toBeGreaterThan(0);
    const b4First = res.ordered.find((o) => o.job.floor_code === 'B4')!;
    expect(b4First.walk_seconds_est).toBeGreaterThanOrEqual(20);
    expect(res.ordered.every((o) => o.walk_seconds_est >= 1)).toBe(true);
  });

  it('is deterministic and handles empty input', () => {
    const r1 = optimizeRoute({ jobs, floorOrder: building.floor_order!, zonesByFloor: zones });
    const r2 = optimizeRoute({ jobs, floorOrder: building.floor_order!, zonesByFloor: zones });
    expect(r1.ordered.map((o) => o.job.id)).toEqual(r2.ordered.map((o) => o.job.id));
    expect(optimizeRoute({ jobs: [], floorOrder: building.floor_order!, zonesByFloor: zones }).ordered).toEqual([]);
  });

  it('computes pillar positions inside zone bounds and metric distances', () => {
    const p1 = pillarPosition(zones.B4, 'A04');
    const p2 = pillarPosition(zones.B4, 'A30');
    expect(p1.x).toBeGreaterThanOrEqual(0);
    expect(p1.x).toBeLessThanOrEqual(1);
    expect(p1.y).toBeGreaterThanOrEqual(0);
    expect(p1.y).toBeLessThanOrEqual(1);
    expect(metersBetween(p1, p2)).toBeGreaterThan(5);
    expect(parsePillar('F69')).toEqual({ zone: 'F', num: 69 });
    expect(pillarPosition(zones.B4, 'F69').zone).toBe('F');
  });

  it('gives human next hints across zones and floors', () => {
    expect(nextHint(null, { floor_code: 'B5', pillar_code: 'A04' })).toBe('start');
    expect(nextHint({ floor_code: 'B5', pillar_code: 'A04' }, { floor_code: 'B5', pillar_code: 'A19' })).toBe('same_zone');
    expect(nextHint({ floor_code: 'B5', pillar_code: 'A04' }, { floor_code: 'B5', pillar_code: 'B19' })).toBe('same_floor');
    expect(nextHint({ floor_code: 'B5', pillar_code: 'A04' }, { floor_code: 'B4', pillar_code: 'F69' })).toBe('floor_change');
  });

  it('handles every floor of Zenith without losing jobs', () => {
    const many = [
      mkJob('1', 'B5', 'A04'), mkJob('2', 'B5', 'F69'), mkJob('3', 'B4', 'C23'),
      mkJob('4', 'B3', 'D15'), mkJob('5', 'B2', 'E03'), mkJob('6', 'B1', 'B19'),
    ];
    const res = optimizeRoute({ jobs: many, floorOrder: building.floor_order!, zonesByFloor: zones });
    expect(res.ordered).toHaveLength(6);
    expect(res.floor_sequence).toEqual(['B5', 'B4', 'B3', 'B2', 'B1']);
  });
});
