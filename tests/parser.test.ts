import { describe, expect, it } from 'vitest';
import { parseDispatch, SAMPLE_DISPATCH, SAMPLE_DISPATCH_2, normalizePlate, normalizePillar, extractFloors, plateLast4, redactPlates, stripPlatesForPush } from '../src/shared/parser';

describe('dispatch parser — real Zenith examples', () => {
  it('parses the sample Zenith message into 5 car jobs with floor context and merged model hint', () => {
    const res = parseDispatch(SAMPLE_DISPATCH);
    expect(res.jobs.length).toBe(5);
    expect(res.unresolved.length).toBe(0);
    expect(res.floor_hint_order.slice(0, 2)).toEqual(['B5', 'B1']);

    const a04 = res.jobs.find((j) => j.pillar === 'A04')!;
    expect(a04.floor).toBe('B5');
    expect(a04.plate).toBe('4483');
    expect(a04.plate_key).toBe('4483');
    expect(a04.tags).toContain('scratch_caution');
    expect(a04.confidence).toBeGreaterThan(0.9);

    const b19 = res.jobs.find((j) => j.pillar === 'B19')!;
    expect(b19.floor).toBe('B5');
    expect(b19.plate).toBe('7000');
    expect(b19.plate_key).toBe('7000');
    expect(b19.tags).toContain('wax');

    const c23 = res.jobs.find((j) => j.pillar === 'C23')!;
    const f60 = res.jobs.find((j) => j.pillar === 'F60')!;
    expect(c23.floor).toBe('B4');
    expect(f60.floor).toBe('B4');
    expect(c23.tags).toContain('all_glass');
    expect(f60.tags).toContain('all_glass');
    expect(c23.needs_review).toBe(true);
    expect(f60.needs_review).toBe(true);

    const f69 = res.jobs.find((j) => j.pillar === 'F69')!;
    expect(f69.floor).toBe('B4');
    expect(f69.plate).toBe('4483');
    expect(f69.model_text).toBe('BMW 5');
    expect(f69.tags).toEqual(expect.arrayContaining(['sticker', 'lower_body', 'wheel']));
    expect(f69.note_original).toContain('하단');
  });

  it('parses inline floor with plate first: "5층 3824 A04 기스주의"', () => {
    const res = parseDispatch('5층 3824 A04 기스주의');
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({ floor: 'B5', pillar: 'A04', plate: '3824', plate_key: '3824' });
    expect(res.jobs[0].tags).toContain('scratch_caution');
    expect(res.jobs[0].note_original).toBeNull();
  });

  it('parses "4층 4483 F69 Wax" with wax tag', () => {
    const res = parseDispatch('4층 4483 F69 Wax');
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({ floor: 'B4', pillar: 'F69', plate: '4483' });
    expect(res.jobs[0].tags).toContain('wax');
  });

  it('parses the 8-car synthetic message with full Korean plate and all tags', () => {
    const res = parseDispatch(SAMPLE_DISPATCH_2);
    expect(res.jobs).toHaveLength(8);
    expect(res.unresolved).toHaveLength(0);
    expect(res.jobs.map((j) => j.floor)).toEqual(['B5', 'B4', 'B4', 'B3', 'B3', 'B2', 'B2', 'B1']);

    const b12 = res.jobs.find((j) => j.pillar === 'B12')!;
    expect(b12.tags).toEqual(expect.arrayContaining(['all_glass', 'lower_body']));

    const f21 = res.jobs.find((j) => j.pillar === 'F21')!;
    expect(f21.plate).toBe('3456');
    expect(f21.plate_key).toBe('3456');
    expect(f21.tags).toContain('scratch_caution');

    expect(res.jobs.find((j) => j.pillar === 'C08')!.tags).toContain('wheel');
    expect(res.jobs.find((j) => j.pillar === 'D15')!.tags).toContain('sticker');
    expect(res.jobs.find((j) => j.pillar === 'E03')!.tags).toContain('interior');
    expect(res.jobs.find((j) => j.pillar === 'A11')!.tags).toContain('wax');
  });

  it('never silently drops non-empty lines', () => {
    const res = parseDispatch('hello world\nA01 4444\n5층\nB02 55가 1234');
    const accounted = res.jobs.reduce((n, j) => n + 1, 0) + res.unresolved.length;
    expect(accounted).toBeGreaterThanOrEqual(2);
    expect(res.unresolved.length).toBeGreaterThanOrEqual(1);
    expect(res.jobs.find((j) => j.pillar === 'B02')?.floor).toBe('B5');
  });

  it('splits two pillars on one line into two review jobs', () => {
    const res = parseDispatch('4층\nA01 F69 전체유리');
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs.every((j) => j.needs_review)).toBe(true);
    expect(res.jobs.map((j) => j.pillar).sort()).toEqual(['A01', 'F69']);
  });

  it('marks missing-floor lines as needs_review with default floor', () => {
    const res = parseDispatch('A04 4483 기스주의');
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0].floor).toBe('B5');
    expect(res.jobs[0].needs_review).toBe(true);
  });

  it('handles 지하N층 aliases and B-token floor lines', () => {
    const r1 = parseDispatch('지하3층\nB12 1234');
    expect(r1.jobs[0]).toMatchObject({ floor: 'B3', pillar: 'B12', plate: '1234' });
    const r2 = parseDispatch('B2\nC03 9921');
    expect(r2.jobs[0]).toMatchObject({ floor: 'B2', pillar: 'C03', plate: '9921' });
  });

  it('normalizes plates and pillars, extracts floor tokens', () => {
    expect(normalizePlate('58로 7000')).toEqual({ display: '7000', key: '7000' });
    expect(normalizePlate('4483')).toEqual({ display: '4483', key: '4483' });
    expect(normalizePillar('a', '4')).toBe('A04');
    const { floors } = extractFloors('5층 이거하고 1층 go', { '5층': 'B5', '1층': 'B1' });
    expect(floors).toEqual(['B5', 'B1']);
  });

  it('PIPA: truncates full plates to last-4 at parse time and never keeps the full plate in raw_line', () => {
    const res = parseDispatch('5층 B19 58로 7000 Wax 세차\n4층 F21 12가 3456 기스 조심');
    for (const j of res.jobs) {
      expect(j.plate).toMatch(/^\d{4}$/);
      expect(j.plate_key).toMatch(/^\d{4}$/);
      expect(j.raw_line).not.toMatch(/58로\s?7000|12가\s?3456/);
    }
    expect(res.jobs.map((j) => j.plate)).toEqual(['7000', '3456']);
    // raw_line keeps exactly one plate token per car (last-4 only)
    expect(res.unresolved.join(' ')).not.toMatch(/58로\s?7000/);
  });

  it('PIPA: plateLast4 / redactPlates / stripPlatesForPush remove full plates and push suffixes', () => {
    expect(plateLast4('58로 7000')).toBe('7000');
    expect(plateLast4('123가 4567')).toBe('4567');
    expect(plateLast4(4483)).toBe('4483');
    expect(redactPlates('5층 12가 3456 기스주의')).toBe('5층 3456 기스주의');
    const pushed = stripPlatesForPush('새 차량 5층 58로 7000 / A04 4483 도착');
    expect(pushed).not.toMatch(/58로\s?7000|4483/);
    expect(pushed).toContain('A04');
  });

  it('parses in under 300 ms', () => {
    const t0 = performance.now();
    parseDispatch(SAMPLE_DISPATCH + '\n' + SAMPLE_DISPATCH_2);
    expect(performance.now() - t0).toBeLessThan(300);
  });

  it('respects custom floor alias and zone limits', () => {
    const res = parseDispatch('7층\nA04 4483', { floorAlias: { '7층': 'B7' }, zones: ['A', 'B'] });
    expect(res.jobs[0].floor).toBe('B7');
    expect(res.jobs[0].pillar).toBe('A04');
  });
});
