import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, groundWorkerNextCar, localAiReply, parseAction, type AiContext } from '../worker/src/ai';
import { parseAiImage, aiConversationTitle } from '../worker/src/index';

const ctx = (): AiContext => ({
  role: 'worker', name: 'Ali', company: 'Yujin', building: 'Zenith', today: '2026-12-19', now: 1_800_000_000_000,
  shift: { id: 'sh1', date: '2026-12-19', status: 'open', starts_at: 1_800_000_000_000 },
  jobs: [{ id: 'j1', floor_code: 'B5', pillar_code: 'A04', plate: '4483', model: 'BMW 5', tags: ['scratch_caution'], status: 'queued', worker_name: 'Ali', route_order: 1, started_at: null, done_at: null, duration_sec: null }],
  current_job: { id: 'j1', floor_code: 'B5', pillar_code: 'A04', plate: '4483', model: 'BMW 5', tags: ['scratch_caution'], status: 'queued', worker_name: 'Ali', route_order: 1, started_at: null, done_at: null, duration_sec: null },
  vehicles: [], messages: [], team: null,
  history30: { days: [], worker_totals: [], rotation: [] }, history_summary: '', holidays_note: null,
});

describe('NightOps AI — multimodal car photo → Car Memory / shift action', () => {
  it('system prompt says the model CAN read car photos and must answer with a save_car action (never refuses)', () => {
    const sys = buildSystemPrompt(ctx(), 'ko', true);
    expect(sys).toMatch(/CAN see and read photos/i);
    expect(sys).toMatch(/NEVER say that you cannot view/i);
    expect(sys).toMatch(/save_car/);
    expect(sys).toMatch(/Save to Car Memory/);
    expect(sys).toMatch(/last 4 digits/i);
  });

  it('normalizes a save_car action: last-4 plate, compact → small, pillar/floor, whitelisted tags', () => {
    const act = parseAction({
      type: 'save_car',
      vehicle: { plate: '58로 7000', model: 'Kia Ray', color: 'White', size_class: 'compact', notes: '좁은 기둥' },
      car: { floor: '5층', pillar: 'a4', plate: '58로 7000', model_text: 'Kia Ray', tags: ['scratch_caution', 'not_a_tag'], note_original: '기스주의' },
    }, ctx(), null);
    expect(act).toMatchObject({
      type: 'save_car',
      vehicle: { plate: '7000', model: 'Kia Ray', color: 'White', size_class: 'small' },
      car: { floor: 'B5', pillar: 'A04', plate: '7000', tags: ['scratch_caution'] },
    });
  });

  it('accepts add_to_shift / save_vehicle aliases and infers floor from the current car', () => {
    const act = parseAction({ type: 'add_to_shift', car: { pillar: 'C12', plate: '12345678', model_text: 'Grandeur', tags: [] } }, ctx(), null);
    expect(act).toMatchObject({ type: 'save_car', car: { floor: 'B5', pillar: 'C12', plate: '5678', model_text: 'Grandeur' } });
    expect((act as any).vehicle.plate).toBe('5678');
  });

  it('keeps reroute parsing intact', () => {
    const act = parseAction({ type: 'reroute', floor: '5', pillar: 'b19' }, ctx(), null);
    expect(act).toEqual({ type: 'reroute', floor: 'B5', pillar: 'B19' });
  });

  it('photo turn without any model explains a retry instead of claiming it cannot see images', () => {
    const res = localAiReply(ctx(), '', 'ko', { image: { data: 'AAAA', mime: 'image/jpeg' } });
    expect(res.action).toBeNull();
    expect(res.fallback).toBe(true);
    expect(res.reply).not.toMatch(/cannot|볼 수 없|이미지를 읽을 수 없/i);
  });

  it('parses image_data data URLs and enforces mime + base64 safety', () => {
    expect(parseAiImage({ image_data: 'data:image/png;base64,iVBORw0KGgo=' })).toEqual({ data: 'iVBORw0KGgo=', mime: 'image/png' });
    expect(parseAiImage({ image_data: 'not base64 !!' })).toBeNull();
    expect(parseAiImage({ image_data: `<script>${'A'.repeat(20)}</script>` })).toBeNull();
    expect(parseAiImage({})).toBeNull();
  });

  it('derives a short conversation title from the first prompt or the photo', () => {
    expect(aiConversationTitle('이 차를 카 메모리에 저장해줘', false, 'ko')).toBe('이 차를 카 메모리에 저장해줘');
    expect(aiConversationTitle('', true, 'ko')).toBe('사진으로 차량 찾기');
    expect(aiConversationTitle('   ', true, 'uz')).toBe('Rasm bilan mashina topish');
    expect(aiConversationTitle('a'.repeat(200), false, 'ko').length).toBe(60);
  });

  it('next-car answers stay grounded in the HUD current_job, not a later queued car', () => {
    const c = ctx();
    c.jobs = [c.jobs[0], { ...c.jobs[0], id: 'j2', pillar_code: 'B19', plate: '7000', route_order: 2, tags: [] }];
    const sys = buildSystemPrompt(c, 'uz', false);
    expect(sys).toMatch(/HUD GROUND TRUTH/);
    expect(sys).toMatch(/B5 · A04 4483/);
    const wrong = 'Keyingi navbatdagi mashina: B5, B19 ustun, 7000 raqamli Grandeur.';
    const fixed = groundWorkerNextCar(wrong, c, 'Keyingi mashina qaysi?', 'uz');
    expect(fixed).toContain('4483');
    expect(fixed).toMatch(/A04/);
    const good = 'Hozirgi mashina: B5 · A04 4483 (BMW 5), keyingi B5 · B19 7000.';
    expect(groundWorkerNextCar(good, c, 'Keyingi mashina qaysi?', 'uz')).toBe(good);
    // non-next questions are left untouched
    expect(groundWorkerNextCar(wrong, c, 'Bugun nechta mashina qoldi?', 'uz')).toBe(wrong);
  });
});
