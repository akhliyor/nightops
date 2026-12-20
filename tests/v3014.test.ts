import { describe, expect, it } from 'vitest';
import { parseDispatch } from '../src/shared/parser';
import { matchTags, TAG_DEFS } from '../src/shared/glossary';
import { buildSystemPrompt, filterGroundedAddCars, parseAction, parseActions, type AiContext } from '../worker/src/ai';
import { detectCarListCars, opsShiftDateKST, parsedPlausibleCars } from '../worker/src/index';
import { getCatalogBuilding, ZENITH_SLUG, zonesByFloor } from '../src/shared/catalog';
import { mergeRemainingRoute, type MergeRouteJob } from '../src/shared/route';

// The real boss batch Akhliyor pasted into NightOps AI on 2026-12-20 (IMG_9676/9678).
const BOSS_LIST = `5층
4735 B14

6534 A13

2097 B19 기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경!!!!!!!!!!!!!!!

0363 C22

5366 C21 스티커, 세차신경, Wax 세차, 전체유리신경, 하단 신경, 휠 신경

8686 C26 기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경!!!!!!!!!!!!!!!

1960 C31 기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경!!!!!!!!!!!!!!!

5768 E47

8155 A02 세차신경, Wax 세차, 전체유리신경, 하단 신경, 휠 신경
!!!!!!!!!!!! 이 표시 되어있으면 세차 신경써서 작업해야해`;

const building = () => getCatalogBuilding(ZENITH_SLUG)!;

const ctx = (): AiContext => ({
  role: 'worker', name: 'Crew', company: 'Crew Co', building: 'Zenith', today: '2026-12-20', now: 1_800_000_000_000,
  shift: { id: 'sh1', date: '2026-12-20', status: 'active', starts_at: 1_800_000_000_000 },
  jobs: [{ id: 'j1', floor_code: 'B5', pillar_code: 'B14', plate: '4735', model: null, tags: [], status: 'queued', worker_name: 'Crew', route_order: 1, started_at: null, done_at: null, duration_sec: null }],
  current_job: { id: 'j1', floor_code: 'B5', pillar_code: 'B14', plate: '4735', model: null, tags: [], status: 'queued', worker_name: 'Crew', route_order: 1, started_at: null, done_at: null, duration_sec: null },
  vehicles: [], messages: [], team: null,
  history30: { days: [], worker_totals: [], rotation: [] }, history_summary: '', holidays_note: null,
});

describe('v3.0.14 — extra_care badge (!!!! / 세차 신경)', () => {
  it('registers extra_care in the glossary', () => {
    expect(TAG_DEFS.extra_care).toBeTruthy();
    expect(TAG_DEFS.extra_care.ko).toBe('세차 신경');
    expect(TAG_DEFS.extra_care.uz).toMatch(/Diqqat/i);
  });
  it('matches 3+ exclamation marks, 세차신경 and bare 신경, but not part tags alone', () => {
    expect(matchTags('휠 신경!!!!!!!!!!!!')).toEqual(['wheel', 'extra_care']);
    expect(matchTags('스티커, 세차신경, Wax 세차')).toEqual(expect.arrayContaining(['sticker', 'extra_care', 'wax']));
    expect(matchTags('하단 신경')).toEqual(['lower_body']);
    expect(matchTags('하단 신경 · 휠 신경 · 전체유리신경')).toEqual(['all_glass', 'lower_body', 'wheel']);
    expect(matchTags('기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경')).not.toContain('extra_care');
  });
});

describe('v3.0.14 — boss car list parses exactly (plate-first Korean format)', () => {
  it('reads all 9 cars on B5 with pillar, plate, tags and no garbage notes', () => {
    const b = building();
    const res = parseDispatch(BOSS_LIST, { floorAlias: b.floor_alias, floorOrder: b.floor_order, zones: b.floors[0].zones.map((z) => z.code) });
    expect(res.unresolved).toEqual([]);
    expect(res.jobs).toHaveLength(9);
    const byPlate = Object.fromEntries(res.jobs.map((j) => [j.plate, j]));
    expect(Object.keys(byPlate).sort()).toEqual(['0363', '1960', '2097', '4735', '5366', '5768', '6534', '8155', '8686']);
    expect(byPlate['4735']).toMatchObject({ floor: 'B5', pillar: 'B14', tags: [] });
    expect(byPlate['6534']).toMatchObject({ floor: 'B5', pillar: 'A13', tags: [] });
    expect(byPlate['2097']).toMatchObject({ floor: 'B5', pillar: 'B19' });
    expect(byPlate['2097'].tags).toEqual(expect.arrayContaining(['scratch_caution', 'wax', 'all_glass', 'lower_body', 'wheel', 'extra_care']));
    expect(byPlate['5366'].tags).toEqual(expect.arrayContaining(['sticker', 'extra_care', 'wax', 'all_glass', 'lower_body', 'wheel']));
    expect(byPlate['8686'].tags).toEqual(expect.arrayContaining(['scratch_caution', 'extra_care', 'wax', 'all_glass', 'lower_body', 'wheel']));
    expect(byPlate['1960'].tags).toEqual(expect.arrayContaining(['scratch_caution', 'extra_care', 'wax', 'all_glass', 'lower_body', 'wheel']));
    expect(byPlate['8155'].tags).toEqual(expect.arrayContaining(['extra_care', 'wax', 'all_glass', 'lower_body', 'wheel']));
    expect(byPlate['5768']).toMatchObject({ floor: 'B5', pillar: 'E47', tags: [] });
    // the "!!!" legend line must not leak into a car note
    for (const j of res.jobs) expect(j.note_original || '').not.toMatch(/표시|작업해야/);
  });

  it('detectCarListCars accepts the pasted list and rejects questions / edit commands', () => {
    const b = building();
    const cars = detectCarListCars(BOSS_LIST, b);
    expect(cars?.length).toBe(9);
    expect(detectCarListCars('Keyingi mashina qaysi? 5층 4735 B14', b)).toBeNull();
    expect(detectCarListCars("4735 B14 ni o'chir", b)).toBeNull();
    expect(detectCarListCars('delete 2097 B19', b)).toBeNull();
    expect(detectCarListCars('Bugungi holat qanday?', b)).toBeNull();
    expect(detectCarListCars('5층 이거하고 1층 go', b)).toBeNull();
    // prose with lowercase articles / numbers must never be parsed as cars ("a 2" is not pillar A02)
    expect(detectCarListCars('Today a 2 hour window, boss gave a 2 cars 9609', b)).toBeNull();
    expect(detectCarListCars('I will pay 5000 won a 4 hours shift', b)).toBeNull();
    expect(detectCarListCars('Boss gave a 2 cars 9609 and a 3 more', b)).toBeNull();
    expect(parsedPlausibleCars('Boss gave a 2 cars 9609 and a 3 more', b)).toBeNull();
    expect(parsedPlausibleCars(BOSS_LIST, b)?.length).toBe(9);
  });

  it('grounding guard: model add_cars may only add cars whose pillar + plate appear in the user message', () => {
    const acts = [{
      type: 'add_cars' as const,
      cars: [
        { floor: 'B5', pillar: 'B19', plate: '2097', model_text: null, tags: [], note_original: null },
        { floor: 'B5', pillar: 'A02', plate: '9609', model_text: null, tags: [], note_original: null },
      ],
    }];
    const kept = filterGroundedAddCars(acts, '5층\n2097 B19 기스주의');
    expect(kept).toHaveLength(1);
    expect((kept[0] as any).cars.map((c: any) => c.pillar)).toEqual(['B19']);
    expect(filterGroundedAddCars(acts, 'Today a 2 hour window, boss gave a 2 cars 9609')).toEqual([]);
    expect(filterGroundedAddCars([{ type: 'reroute', floor: 'B5', pillar: 'A12' }], 'B5 A12 dan qayta tartibla')).toHaveLength(1);
  });

  it('multi-batch: a second batch parses independently and keeps floor context per message', () => {
    const b = building();
    const batch2 = '5층\n9609 A12\n1429 A12';
    const cars = detectCarListCars(batch2, b);
    expect(cars?.map((c) => `${c.floor} ${c.pillar} ${c.plate}`)).toEqual(['B5 A12 9609', 'B5 A12 1429']);
  });

  it('multi-batch route: 2/2 done on B5 then more B5 cars → normal queue (resumes), not a return tail', () => {
    const b = building();
    const mk = (id: string, floor: string, pillar: string, route_order: number, status: any = 'queued'): MergeRouteJob => ({ id, floor_code: floor, pillar_code: pillar, route_order, status });
    const existing = [mk('d1', 'B5', 'A12', 1, 'done'), mk('d2', 'B5', 'A12', 2, 'done')];
    const added = [mk('n1', 'B5', 'B14', 3), mk('n2', 'B5', 'B19', 4)];
    const res = mergeRemainingRoute(existing, added, b.floor_order!, zonesByFloor(b));
    expect(res.tail_ids).toEqual([]);
    expect(res.remaining.map((r) => r.id).sort()).toEqual(['n1', 'n2']);
    // while the worker already moved to B4, a late B5 car is still a return-tail
    const res2 = mergeRemainingRoute([...existing, mk('q4', 'B4', 'C23', 3)], [mk('late5', 'B5', 'D12', 4)], b.floor_order!, zonesByFloor(b));
    expect(res2.tail_ids).toEqual(['late5']);
  });
});

describe('v3.0.14 — NightOps AI actions (add/edit/complete/delete/shift)', () => {
  it('parses add_cars with Korean tag labels and extra_care', () => {
    const a = parseAction({
      type: 'add_cars',
      cars: [
        { floor: '5층', pillar: 'b19', plate: '2097', tags: ['기스주의', 'Wax 세차', '전체유리신경', '하단 신경', '휠 신경', '세차 신경', 'bogus'] },
        { pillar: 'C22', plate: '0363' },
      ],
    }, ctx(), null);
    expect(a).toEqual({
      type: 'add_cars',
      cars: [
        { floor: 'B5', pillar: 'B19', plate: '2097', model_text: null, tags: ['scratch_caution', 'wax', 'all_glass', 'lower_body', 'wheel', 'extra_care'], note_original: null },
        { floor: 'B5', pillar: 'C22', plate: '0363', model_text: null, tags: [], note_original: null },
      ],
    });
  });

  it('parses update_job / complete_job / delete_job / set_shift', () => {
    expect(parseAction({ type: 'update_job', match: { plate: '4735', pillar: 'B14' }, patch: { floor: '4층', pillar: 'a12', note_original: 'Rampa yonida', tags: ['wax', '우선'] } }, ctx(), null)).toEqual({
      type: 'update_job', job_id: null, match: { plate: '4735', pillar: 'B14', floor: null },
      patch: { floor: 'B4', pillar: 'A12', tags: ['wax'], note_original: 'Rampa yonida' },
    });
    expect(parseAction({ type: 'update_job', job_id: 'j1', patch: { status: 'done' } }, ctx(), null)).toMatchObject({ type: 'update_job', job_id: 'j1', patch: { status: 'done' } });
    expect(parseAction({ type: 'complete_job', match: { plate: '2097' } }, ctx(), null)).toEqual({ type: 'complete_job', job_id: null, match: { plate: '2097', pillar: null, floor: null } });
    expect(parseAction({ type: 'delete_job', job_id: 'jb_123' }, ctx(), null)).toEqual({ type: 'delete_job', job_id: 'jb_123', match: { plate: null, pillar: null, floor: null } });
    expect(parseAction({ type: 'set_shift', starts_at: '22:00', ends_at: '4:00', status: 'active' }, ctx(), null)).toEqual({ type: 'set_shift', date: null, starts_at: '22:00', ends_at: '04:00', status: 'active' });
    expect(parseAction({ type: 'delete_job' }, ctx(), null)).toBeNull();
    expect(parseAction({ type: 'update_job', match: { plate: '4735' }, patch: {} }, ctx(), null)).toBeNull();
  });

  it('parseActions reads actions[] + legacy action and keeps reroute/save_car working', () => {
    const acts = parseActions({
      actions: [
        { type: 'add_cars', cars: [{ floor: 'B5', pillar: 'B14', plate: '4735' }] },
        { type: 'complete_job', match: { plate: '4735' } },
      ],
    }, ctx(), null);
    expect(acts.map((a) => a.type)).toEqual(['add_cars', 'complete_job']);
    expect(parseActions({ action: { type: 'reroute', floor: '5', pillar: 'b19' } }, ctx(), null)[0]).toEqual({ type: 'reroute', floor: 'B5', pillar: 'B19' });
    expect(parseActions({ action: { type: 'save_car', car: { pillar: 'C12', plate: '5678', floor: 'B5', tags: [] } } }, ctx(), null)[0]).toMatchObject({ type: 'save_car', car: { floor: 'B5', pillar: 'C12', plate: '5678' } });
  });

  it('system prompt documents app-control actions + detected cars, and keeps photo rules', () => {
    const sys = buildSystemPrompt(ctx(), 'uz', false, [{ floor: 'B5', pillar: 'B14', plate: '4735', tags: [], note_original: null }]);
    for (const k of ['add_cars', 'update_job', 'delete_job', 'complete_job', 'set_shift', 'PARSER_DETECTED_CARS', 'extra_care']) expect(sys).toContain(k);
    expect(buildSystemPrompt(ctx(), 'ko', true)).toMatch(/CAN see and read photos/i);
  });

  it('night-shift date stays on the starting evening after midnight KST', () => {
    expect(opsShiftDateKST(Date.parse('2026-12-20T22:30:00+09:00'))).toBe('2026-12-20');
    expect(opsShiftDateKST(Date.parse('2026-12-21T01:30:00+09:00'))).toBe('2026-12-20');
    expect(opsShiftDateKST(Date.parse('2026-12-21T19:00:00+09:00'))).toBe('2026-12-21');
  });
});
