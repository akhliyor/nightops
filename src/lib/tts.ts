import { useCallback, useEffect, useRef, useState } from 'react';

export type TtsLang = 'uz' | 'ko';

/** URL of the Worker's real audio TTS endpoint (audio/mpeg, cached in R2 + edge). */
export function ttsUrl(text: string, lang: TtsLang): string {
  return `/api/tts?lang=${lang}&text=${encodeURIComponent(text)}`;
}

/** Split text into <= maxChars word-boundary chunks (matches worker/src/tts.ts). */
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

/** Device voice fallback (only when /api/tts is unreachable, e.g. offline). iOS has no uz-UZ voice. */
function speakWithSynthesis(text: string, lang: TtsLang): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'ko' ? 'ko-KR' : 'uz-UZ';
    u.rate = 0.92;
    const prefix = lang === 'ko' ? 'ko' : 'uz';
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const match = voices.find((v) => String(v.lang || '').toLowerCase().startsWith(prefix));
    if (match) u.voice = match;
    synth.speak(u);
    return true;
  } catch {
    return false;
  }
}

/**
 * Real audio TTS for iPhone: creates a single <audio> element and calls play() synchronously inside the
 * tap handler (required by iOS Safari), streaming MP3 from /api/tts. Long text is played chunk by chunk.
 * Tapping the same id again stops playback. Falls back to speechSynthesis only if the audio fails.
 */
export function useTts() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tokenRef = useRef(0);
  const speakingRef = useRef<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => () => {
    tokenRef.current++;
    try { audioRef.current?.pause(); } catch { /* ignore */ }
    try { if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }, []);

  const stop = useCallback(() => {
    tokenRef.current++;
    const a = audioRef.current;
    if (a) { try { a.pause(); a.removeAttribute('src'); } catch { /* ignore */ } }
    try { if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel(); } catch { /* ignore */ }
    speakingRef.current = null;
    setSpeakingId(null);
  }, []);

  const speak = useCallback((id: string, text: string, lang: TtsLang = 'uz') => {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (speakingRef.current === id) { stop(); return; }

    tokenRef.current++;
    const token = tokenRef.current;
    const prev = audioRef.current;
    if (prev) { try { prev.pause(); } catch { /* ignore */ } }
    try { if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel(); } catch { /* ignore */ }

    speakingRef.current = id;
    setSpeakingId(id);

    const chunks = splitForTts(clean, 170);
    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio();
      audio.preload = 'auto';
      audioRef.current = audio;
    }
    const player = audio;
    const finish = () => {
      if (token !== tokenRef.current) return;
      speakingRef.current = null;
      setSpeakingId(null);
    };
    let fellBack = false;
    const fallback = () => {
      if (fellBack || token !== tokenRef.current) return;
      fellBack = true;
      const ok = speakWithSynthesis(clean, lang);
      if (!ok) { finish(); return; }
      const ms = Math.min(25000, Math.max(2500, clean.length * 75));
      window.setTimeout(() => { if (token === tokenRef.current) finish(); }, ms);
    };

    let i = 0;
    const playNext = () => {
      if (token !== tokenRef.current) return;
      if (fellBack) { finish(); return; }
      if (i >= chunks.length) { finish(); return; }
      const chunk = chunks[i++];
      player.onended = playNext;
      player.onerror = fallback;
      try {
        player.src = ttsUrl(chunk, lang);
        const p = player.play();
        if (p && typeof p.catch === 'function') p.catch(fallback);
      } catch {
        fallback();
      }
    };
    // Must start synchronously inside the tap handler so iOS unlocks playback.
    playNext();
  }, [stop]);

  return { speakingId, speak, stop };
}
