import { describe, expect, it } from 'vitest';
import { MESSAGES, translate, ko, uz } from '../src/i18n/messages';
import { TAG_DEFS, glossaryTranslate, tagLabel } from '../src/shared/glossary';
import { mergeRemainingRoute, RETURN_TAIL_SECTION, type MergeRouteJob } from '../src/shared/route';
import { parseDispatch } from '../src/shared/parser';
import { getCatalogBuilding, zonesByFloor, ZENITH_SLUG } from '../src/shared/catalog';
import { EXTERIOR_SOP, INTERIOR_SOP, STEAM_SOP, SAFETY_SOP, SPEED_LEVERS, PHRASES, RESIDENT_NOTICES } from '../src/shared/content';
import type { TagKey } from '../src/shared/types';

const building = getCatalogBuilding(ZENITH_SLUG)!;
const zones = zonesByFloor(building);

describe('v2 — KO / UZ 100% completeness', () => {
  it('every Korean key has a non-empty Uzbek translation', () => {
    const missing = Object.keys(ko).filter((k) => !uz[k as keyof typeof uz] || !String(uz[k as keyof typeof uz]).trim());
    expect(missing).toEqual([]);
    expect(Object.keys(uz).length).toBe(Object.keys(ko).length);
    expect(Object.keys(MESSAGES)).toEqual(['ko', 'uz']);
  });

  it('translates placeholders and falls back cleanly', () => {
    expect(translate('uz', 'merge.added', { n: 3 })).toContain('3');
    expect(translate('ko', 'merge.added', { n: 3 })).toContain('3');
    expect(translate('uz', 'nav.today')).toBeTruthy();
  });

  it('uses the exact agreed Uzbek tag wording', () => {
    expect(TAG_DEFS.scratch_caution.uz).toBe('Tirnalish xavfi');
    expect(TAG_DEFS.wax.uz).toBe('Mum (Wax) yuvish');
    expect(TAG_DEFS.sticker.uz).toBe('Stiker / Ruxsatnoma');
    expect(TAG_DEFS.all_glass.uz).toBe('Barcha oynalar');
    expect(TAG_DEFS.lower_body.uz).toBe("Pastki qismiga e'tibor");
    expect(TAG_DEFS.wheel.uz).toBe("Disklarga alohida e'tibor");
    expect(tagLabel('scratch_caution', 'uz')).toBe('기스주의 · Tirnalish xavfi');
    expect(tagLabel('wax', 'ko')).toBe('Wax 세차');
  });

  it('glossary translates Korean notes into Uzbek with Korean always inferable', () => {
    expect(glossaryTranslate('기스주의', 'uz')).toEqual({ text: "Tirnalish xavfi — ehtiyot bo'lib ishlang", covered: true });
    expect(glossaryTranslate('Wax 세차', 'uz').text).toBe('Mum (Wax) yuvish');
    expect(glossaryTranslate('하단 신경', 'uz').text).toBe("Pastki qismiga e'tibor");
    expect(glossaryTranslate('휠 집중', 'uz').text).toBe("Disklarga alohida e'tibor");
    expect(glossaryTranslate('스티커', 'uz').text).toBe('Stiker / Ruxsatnoma');
    expect(glossaryTranslate('전체유리', 'ko')).toEqual({ text: '전체유리', covered: true });
  });

  it('SOPs, speed levers, phrases and notices are complete in both languages', () => {
    for (const group of [EXTERIOR_SOP, INTERIOR_SOP, STEAM_SOP, SAFETY_SOP]) {
      for (const s of group) {
        for (const l of ['ko', 'uz'] as const) {
          expect(s.title[l]?.trim()).toBeTruthy();
          expect(s.body[l]?.trim()).toBeTruthy();
          expect(s.pass[l]?.trim()).toBeTruthy();
        }
      }
    }
    for (const lv of SPEED_LEVERS) { expect(lv.title.ko && lv.title.uz && lv.body.ko && lv.body.uz).toBeTruthy(); }
    for (const p of PHRASES) { expect(p.ko.trim() && p.uz.trim()).toBeTruthy(); }
    for (const n of RESIDENT_NOTICES) {
      const v = { plate: '4483', floor: 'B5', pillar: 'A04', building: 'Zenith', date: '2026년 12월 19일' };
      expect(n.build(v)).toContain('4483');
      expect(n.buildUz(v)).toContain('4483');
    }
  });
});

describe('v2 — incremental shift merge (completed cars untouched)', () => {
  const mk = (id: string, floor: string, pillar: string, route_order: number, status: MergeRouteJob['status'], done_at?: number): MergeRouteJob => ({
    id, floor_code: floor, pillar_code: pillar, route_order, status, done_at: done_at ?? null,
  });

  it('appends parsed new cars and reroutes only queued/in-progress jobs after the completed set', () => {
    const existing: MergeRouteJob[] = [
      mk('done1', 'B5', 'A04', 1, 'done', 1000),
      mk('done2', 'B5', 'B19', 2, 'done', 2000),
      mk('q1', 'B4', 'C23', 3, 'queued'),
      mk('q2', 'B4', 'F69', 4, 'queued'),
    ];
    const parsed = parseDispatch('5층 -> 이거하고 1층 go\n5층 D12 9090 기스주의\n1층 C07 5512 Wax 세차', {
      floorAlias: building.floor_alias, floorOrder: building.floor_order,
    });
    expect(parsed.jobs.map((p) => `${p.floor} ${p.pillar} ${p.plate}`)).toEqual(['B5 D12 9090', 'B1 C07 5512']);
    const added: MergeRouteJob[] = parsed.jobs.map((p, i) => ({
      id: `new${i}`, floor_code: p.floor, pillar_code: p.pillar, route_order: 5 + i, status: 'queued',
    }));
    const res = mergeRemainingRoute(existing, added, building.floor_order!, zones);
    // completed jobs are never in the remaining set and keep their orders
    expect(res.untouched_ids).toEqual(['done1', 'done2']);
    expect(res.remaining_ids).not.toContain('done1');
    expect(res.remaining_ids).not.toContain('done2');
    // all remaining (old queued + new) get orders strictly after the completed max (2)
    expect(res.remaining.map((r) => r.route_order).sort((a, b) => a - b)).toEqual([3, 4, 5, 6]);
    expect(res.remaining.every((r) => r.route_order > 2)).toBe(true);
    // new cars are present in the rerouted set
    const ids = res.remaining.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['new0', 'new1', 'q1', 'q2']));
  });

  it('keeps skipped/issue/cant_find jobs untouched too', () => {
    const existing: MergeRouteJob[] = [
      mk('d', 'B5', 'A04', 1, 'done', 1),
      mk('s', 'B5', 'B19', 2, 'skipped'),
      mk('i', 'B4', 'C23', 3, 'issue'),
      mk('c', 'B4', 'F69', 4, 'cant_find'),
      mk('q', 'B3', 'D15', 5, 'queued'),
    ];
    const res = mergeRemainingRoute(existing, [], building.floor_order!, zones);
    expect(new Set(res.untouched_ids)).toEqual(new Set(['d', 's', 'i', 'c']));
    expect(res.remaining_ids).toEqual(['q']);
    expect(res.remaining[0].route_order).toBe(5); // continues after max untouched order (4)
  });

  it('drip-feed: a car dropped on an already-finished floor becomes a 복귀 / Qaytish tail item', () => {
    const existing: MergeRouteJob[] = [
      mk('b5done1', 'B5', 'A04', 1, 'done', 1000),
      mk('b5done2', 'B5', 'B19', 2, 'done', 2000),
      mk('b4q1', 'B4', 'C23', 3, 'queued'),
      mk('b4q2', 'B4', 'F69', 4, 'queued'),
    ];
    const added: MergeRouteJob[] = [
      mk('tailB5', 'B5', 'D12', 5, 'queued'),
      mk('normalB4', 'B4', 'B12', 6, 'queued'),
    ];
    const res = mergeRemainingRoute(existing, added, building.floor_order!, zones);
    expect(res.tail_ids).toEqual(['tailB5']);
    const tail = res.remaining.find((r) => r.id === 'tailB5')!;
    expect(tail.tail).toBe(true);
    expect(tail.route_section).toBe(RETURN_TAIL_SECTION);
    // tail item comes after every remaining (walked) car — no reshuffle of the active route
    const maxNormal = Math.max(...res.remaining.filter((r) => r.id !== 'tailB5').map((r) => r.route_order));
    expect(tail.route_order).toBeGreaterThan(maxNormal);
    const normal = res.remaining.find((r) => r.id === 'normalB4')!;
    expect(normal.tail).toBeUndefined();
    // completed cars are still untouched
    expect(res.untouched_ids).toEqual(['b5done1', 'b5done2']);
  });
});
