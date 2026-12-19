import { describe, expect, it } from 'vitest';
import { isMp3, splitForTts as workerSplit, TTS_MAX_CHARS, TTS_VOICES } from '../worker/src/tts';
import { splitForTts as clientSplit } from '../src/lib/tts';
import { MESSAGES } from '../src/i18n/messages';
import { NIGHTSOPS_APP_URL, tgCommands, tgHelpText, tgIntent, tgLang, tgReplyKeyboard, tgReplyLabels, tgRouteText, tgStatsText, tgVehicleListText } from '../worker/src/telegram-bot';

describe('v4 — iPhone TTS helpers', () => {
  it('splits long Uzbek text on word boundaries under the limit', () => {
    const text = 'Aravani mashina yoniga xavfsiz qoʻying, chiroqni tekshiring. Avval 360° rasm va ogohlantirish teglarini koʻring.';
    const chunks = workerSplit(text, 50);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toBe(text);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(50);
    // client and worker chunkers must agree exactly (the client plays, the worker caches)
    expect(clientSplit(text, 50)).toEqual(chunks);
  });

  it('keeps short text as one chunk and handles empty input', () => {
    expect(workerSplit('Salom', 180)).toEqual(['Salom']);
    expect(workerSplit('   ', 180)).toEqual([]);
  });

  it('validates real MP3 bytes (ID3 / frame sync) and rejects HTML/empty', () => {
    const id3 = new Uint8Array(2048); id3[0] = 0x49; id3[1] = 0x44; id3[2] = 0x33;
    expect(isMp3(id3)).toBe(true);
    const frame = new Uint8Array(2048); frame[0] = 0xff; frame[1] = 0xfb;
    expect(isMp3(frame)).toBe(true);
    const html = new TextEncoder().encode('<html>Error 400 (Bad Request)</html>'.padEnd(2048, ' '));
    expect(isMp3(html)).toBe(false);
    expect(isMp3(new Uint8Array(10))).toBe(false);
    expect(isMp3(null)).toBe(false);
  });

  it('uses real Uzbek + Korean neural voices and caps request length', () => {
    expect(TTS_VOICES.uz).toBe('uz-UZ-SardorNeural');
    expect(TTS_VOICES.ko).toBe('ko-KR-SunHiNeural');
    expect(TTS_MAX_CHARS).toBe(300);
  });
});

describe('v4 — Telegram bot persistent ReplyKeyboard menu (#10587)', () => {
  it('builds the 3×2 persistent Uzbek ReplyKeyboardMarkup', () => {
    const kb = tgReplyKeyboard('uz') as any;
    expect(kb.is_persistent).toBe(true);
    expect(kb.resize_keyboard).toBe(true);
    expect(kb.keyboard.length).toBe(3);
    expect(kb.keyboard.map((r: any[]) => r.map((b) => b.text))).toEqual([
      ['🚗 Keyingi mashina', '🗺 B1–B5 Marshrut'],
      ['📊 Bugungi hisob', '🔍 Mashina xotirasi'],
      ['✅ Bajarildi', '🌐 Ilovani ochish'],
    ]);
    // NO Telegram Mini App WebView buttons anywhere
    expect(JSON.stringify(kb)).not.toContain('web_app');
    expect(NIGHTSOPS_APP_URL).toBe('https://nightops.useclasspilot.com');
  });

  it('localizes the reply keyboard into Korean', () => {
    const b = tgReplyLabels('ko');
    expect(b.next).toContain('다음 차량');
    expect(b.route).toContain('동선');
    expect(b.stats).toContain('오늘 현황');
    expect(b.cars).toContain('차량 기억');
    expect(b.done).toContain('완료');
    expect(b.app).toContain('앱 열기');
    expect(tgLang('ko', 'uz')).toBe('ko');
    expect(tgLang(null, 'ko-KR')).toBe('ko');
    expect(tgLang('uz', 'ko-KR')).toBe('uz');
  });

  it('maps reply-button labels and slash commands to the same intents', () => {
    expect(tgIntent('🚗 Keyingi mashina')).toBe('next');
    expect(tgIntent('/next')).toBe('next');
    expect(tgIntent('/today')).toBe('next');
    expect(tgIntent('🗺 B1–B5 Marshrut')).toBe('route');
    expect(tgIntent('/route')).toBe('route');
    expect(tgIntent('📊 Bugungi hisob')).toBe('stats');
    expect(tgIntent('/stats')).toBe('stats');
    expect(tgIntent('🔍 Mashina xotirasi')).toBe('cars');
    expect(tgIntent('/cars 4483')).toBe('cars');
    expect(tgIntent('✅ Bajarildi')).toBe('done');
    expect(tgIntent('/done')).toBe('done');
    expect(tgIntent('🌐 Ilovani ochish')).toBe('app');
    expect(tgIntent('/menu')).toBe('menu');
    expect(tgIntent('/help')).toBe('help');
    expect(tgIntent('salom bu oddiy xabar')).toBeNull();
  });

  it('registers all 8 commands in setMyCommands (UZ + KO)', () => {
    for (const lang of ['uz', 'ko'] as const) {
      const cmds = tgCommands(lang).map((c) => c.command);
      expect(cmds).toEqual(['start', 'menu', 'next', 'route', 'stats', 'cars', 'done', 'help']);
      for (const c of tgCommands(lang)) expect(c.description.trim().length).toBeGreaterThan(2);
    }
    expect(tgHelpText('uz')).toContain('/route');
    expect(tgHelpText('ko')).toContain('/stats');
  });

  it('renders live route summary and today stats from jobs', () => {
    const jobs = [
      { id: 'a', floor_code: 'B5', pillar_code: 'A04', plate: '4483', status: 'done', duration_sec: 600, done_at: 1700000000000 },
      { id: 'b', floor_code: 'B5', pillar_code: 'B19', plate: '7000', status: 'queued' },
      { id: 'c', floor_code: 'B4', pillar_code: 'C12', plate: '5512', status: 'issue' },
      { id: 'd', floor_code: 'B4', pillar_code: 'D07', plate: '9090', status: 'skipped' },
    ];
    const route = tgRouteText(jobs, 'uz', 'Zenith');
    expect(route).toContain('1/4');
    expect(route).toContain('<b>B5</b>');
    expect(route).toContain('B19 7000');
    expect(route).toContain('Keyingi');
    const stats = tgStatsText(jobs, 'uz', '2026-12-19');
    expect(stats).toContain('1/4');
    expect(stats).toContain('10.0'); // 600s = 10.0 min/car
    expect(stats).toContain('Muammo');
    expect(tgStatsText(jobs, 'ko', '2026-12-19')).toContain('평균');
    const list = tgVehicleListText([{ plate_display: '4483', model: 'BMW 5', color: '검은색', last_floor_code: 'B5', last_pillar_code: 'A04', seen_count: 4 }], 'uz');
    expect(list).toContain('4483');
    expect(list).toContain('/cars 4483');
  });
});

describe('v4 — concise Uzbek labels for mobile', () => {
  it('uses one-line Uzbek labels for Learn prev/next + 1-line target chips', () => {
    expect(MESSAGES.uz['learn.next_step']).toBe('Keyingi');
    expect(MESSAGES.uz['learn.prev']).toBe('Oldingi');
    expect(MESSAGES.uz['learn.next_step'].length).toBeLessThanOrEqual(10);
    expect(MESSAGES.uz['learn.tts_stop']).toBeTruthy();
    expect(MESSAGES.ko['learn.tts_stop']).toBeTruthy();
    expect(MESSAGES.uz['ai.camera']).toBeTruthy();
    expect(MESSAGES.uz['ai.extract_add_worker']).toBeTruthy();
  });
});
