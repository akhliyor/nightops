// NightOps v3 — /api/tts: real spoken audio for the Learn tab on iPhone.
//
// iOS Safari ships no uz-UZ speechSynthesis voice and often fails silently, so the app plays a real
// <audio> stream from this endpoint instead. Speech comes from Microsoft Edge Read Aloud neural voices
// (uz-UZ-SardorNeural for Uzbek, ko-KR-SunHiNeural for Korean) and, for Korean, Google Translate TTS as a
// fast fallback. Every clip is cached in R2 (tts/<lang>/<hash>.mp3) and the Cloudflare edge cache so repeat
// taps are instant and cost nothing.

export interface TtsEnv {
  PHOTOS?: {
    get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
    put(key: string, value: Uint8Array | ArrayBuffer, opts?: unknown): Promise<unknown>;
  };
}

const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_SEC_MS_GEC_VERSION = '1-143.0.3650.75';
const EDGE_WS_BASE = 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1';
const EDGE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const EDGE_ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';

export const TTS_VOICES: Record<'uz' | 'ko', string> = { uz: 'uz-UZ-SardorNeural', ko: 'ko-KR-SunHiNeural' };
export const TTS_MAX_CHARS = 300;

/** Split long text into <= maxChars word-boundary chunks (keeps each /api/tts request fast & cacheable). */
export function splitForTts(text: string, maxChars = 180): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const chunks: string[] = [];
  let cur = '';
  for (const word of clean.split(' ')) {
    if (word.length > maxChars) {
      if (cur) { chunks.push(cur); cur = ''; }
      for (let i = 0; i < word.length; i += maxChars) chunks.push(word.slice(i, i + maxChars));
      continue;
    }
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= maxChars) cur += ` ${word}`;
    else { chunks.push(cur); cur = word; }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Loose MP3 sniff — ID3 tag or an MPEG audio frame sync (0xFFEx/0xFFFx). */
export function isMp3(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.length < 1024) return false;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true; // "ID3"
  return bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
}

/**
 * Microsoft Edge Read Aloud neural TTS over the msedgeservices WebSocket (works for Uzbek + Korean).
 * Workers deliver binary audio frames as Blobs, and they may still be converting when `turn.end` arrives,
 * so we track in-flight Blob conversions and only resolve once every frame is collected.
 */
async function synthesizeEdge(text: string, voice: string): Promise<Uint8Array | null> {
  try {
    // Sec-MS-GEC = SHA-256(5-minute-rounded Windows filetime ticks + trusted client token), upper-case hex.
    let ticks = Math.floor(Date.now() / 1000) + 11644473600;
    ticks -= ticks % 300;
    ticks *= 10_000_000;
    const gec = (await sha256Hex(`${ticks}${EDGE_TOKEN}`)).toUpperCase();
    const connectionId = crypto.randomUUID().replace(/-/g, '');
    const url = `${EDGE_WS_BASE}?Ocp-Apim-Subscription-Key=${EDGE_TOKEN}&ConnectionId=${connectionId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

    let ws: any = null;
    try {
      // Workers fetch() dials WebSockets with an https:// URL + Upgrade: websocket.
      const resp: any = await fetch(url.replace(/^wss:/, 'https:'), {
        headers: {
          Upgrade: 'websocket',
          'User-Agent': EDGE_UA,
          Origin: EDGE_ORIGIN,
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
        },
      });
      ws = resp?.webSocket || null;
    } catch { /* fall through to the WebSocket constructor */ }
    if (!ws) {
      try { ws = new WebSocket(url); } catch { return null; }
    }
    if (typeof ws.accept === 'function') ws.accept();

    return await new Promise<Uint8Array | null>((resolve) => {
      const parts: Uint8Array[] = [];
      let total = 0;
      let settled = false;
      let turnEnded = false;
      let pending = 0;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { ws.close(); } catch { /* ignore */ }
        if (!ok || total === 0) { resolve(null); return; }
        const out = new Uint8Array(total);
        let offset = 0;
        for (const p of parts) { out.set(p, offset); offset += p.length; }
        resolve(out);
      };
      const maybeFinish = () => {
        if (settled || !turnEnded || pending > 0) return;
        // Small grace so frames dispatched right after turn.end are not dropped.
        setTimeout(() => { if (!settled && turnEnded && pending === 0) finish(total > 0); }, 60);
      };
      const timer = setTimeout(() => finish(false), 12000);

      const addFrame = (buf: Uint8Array) => {
        if (buf.length < 2) return;
        // Binary frame: 2-byte big-endian header length, header text, then MP3 bytes.
        const headerLen = (buf[0] << 8) | buf[1];
        if (buf.length <= 2 + headerLen) return;
        const body = buf.subarray(2 + headerLen);
        if (body.length) { parts.push(body.slice()); total += body.length; }
      };

      ws.addEventListener('message', (event: any) => {
        const data = event.data;
        if (typeof data === 'string') {
          if (data.includes('Path:turn.end')) { turnEnded = true; maybeFinish(); }
          return;
        }
        if (data instanceof ArrayBuffer) { addFrame(new Uint8Array(data)); return; }
        if (ArrayBuffer.isView(data)) { addFrame(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); return; }
        if (data && typeof data.arrayBuffer === 'function') {
          pending++;
          (data as Blob).arrayBuffer()
            .then((ab) => addFrame(new Uint8Array(ab)))
            .catch(() => { /* ignore malformed frame */ })
            .finally(() => { pending--; maybeFinish(); });
          return;
        }
        // Some runtimes hand binary frames over as plain arrays.
        if (data instanceof Array) addFrame(new Uint8Array(data as number[]));
      });
      ws.addEventListener('close', () => { if (total > 0) finish(true); });
      ws.addEventListener('error', () => finish(false));

      const ts = new Date().toUTCString();
      const config = `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
        `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`;
      const requestId = crypto.randomUUID().replace(/-/g, '');
      const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const ssml = `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}\r\nPath:ssml\r\n\r\n` +
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
        `<voice name='${voice}'><prosody pitch='+0Hz' rate='-4%' volume='+0%'>${esc}</prosody></voice></speak>`;
      const sendInit = () => { try { ws.send(config); ws.send(ssml); } catch { finish(false); } };
      if (typeof ws.accept === 'function') sendInit();
      else ws.addEventListener('open', sendInit);
    });
  } catch {
    return null;
  }
}

/** Google Translate TTS — fast Korean fallback (does not support Uzbek). */
async function synthesizeGoogleKo(text: string): Promise<Uint8Array | null> {
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 190))}&tl=ko&client=tw-ob&ttsspeed=0.9`;
    const r = await fetch(url, { headers: { 'User-Agent': EDGE_UA, Referer: 'https://translate.google.com/' } });
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return isMp3(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

export async function ttsAudio(env: TtsEnv, text: string, lang: 'uz' | 'ko'): Promise<{ bytes: Uint8Array; engine: string; voice: string } | null> {
  const voice = TTS_VOICES[lang];
  const key = `tts/${lang}/${await sha256Hex(`${voice}|${text}`)}.mp3`;
  try {
    const hit = await env.PHOTOS?.get(key);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (isMp3(bytes)) return { bytes, engine: 'cache-r2', voice };
    }
  } catch { /* cache miss / R2 not bound */ }

  let bytes: Uint8Array | null = null;
  let engine = '';
  if (lang === 'ko') {
    if (text.length <= 190) {
      bytes = await synthesizeGoogleKo(text);
      if (bytes) engine = 'google-tts';
    }
    if (!bytes) {
      bytes = await synthesizeEdge(text, voice);
      if (bytes) engine = 'edge-tts';
    }
  } else {
    bytes = await synthesizeEdge(text, voice);
    if (bytes) engine = 'edge-tts';
  }
  if (!isMp3(bytes)) return null;

  try {
    await env.PHOTOS?.put(key, bytes!, {
      httpMetadata: { contentType: 'audio/mpeg', cacheControl: 'public, max-age=31536000, immutable' },
    });
  } catch { /* best-effort cache write */ }
  return { bytes: bytes!, engine, voice };
}
