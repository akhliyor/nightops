import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './store';

/** Translate a Korean note/text into the current UI language (glossary → cache → AI). Returns null until ready. */
export function useTranslated(text: string | null | undefined): string | null {
  const { translateText, lang } = useApp();
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => {
    let cancel = false;
    if (!text) { setOut(null); return; }
    if (lang === 'ko') { setOut(text); return; }
    let cached: string | null = null;
    try { cached = sessionStorage.getItem(`nptr:${lang}:${text}`); } catch { /* ignore */ }
    if (cached) { setOut(cached); return; }
    translateText(text, lang).then((r) => {
      if (cancel || !r) return;
      setOut(r);
      try { sessionStorage.setItem(`nptr:${lang}:${text}`, r); } catch { /* ignore */ }
    });
    return () => { cancel = true; };
  }, [text, lang, translateText]);
  return out;
}

/** Live GPS via navigator.geolocation (best-effort; underground will usually fail or stay stale). */
export function useGeolocation() {
  const [gps, setGps] = useState<{ lat: number; lng: number; accuracy: number; ts: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const watchId = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watchId.current != null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      setWatching(false);
    }
  }, []);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) { setError('unsupported'); return; }
    if (watchId.current != null) return;
    setWatching(true);
    setError(null);
    try {
      watchId.current = navigator.geolocation.watchPosition(
        (p) => {
          setGps({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? 99, ts: Date.now() });
          setError(null);
        },
        (e) => { setError(e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable'); },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 },
      );
    } catch {
      setError('unavailable');
    }
  }, []);

  useEffect(() => () => stop(), [stop]);
  return { gps, error, watching, start, stop };
}

/** Compass heading from DeviceOrientationEvent (iOS permission prompt supported). */
export function useCompass() {
  const [heading, setHeading] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(typeof window !== 'undefined' && 'DeviceOrientationEvent' in window);

  const handler = useCallback((e: any) => {
    if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
      setHeading(e.webkitCompassHeading);
    } else if (typeof e.alpha === 'number') {
      setHeading((360 - e.alpha) % 360);
    }
  }, []);

  const enable = useCallback(async () => {
    try {
      const DOE: any = (window as any).DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') return;
      }
      window.addEventListener('deviceorientationabsolute' as any, handler, true);
      window.addEventListener('deviceorientation', handler, true);
      setEnabled(true);
      setSupported(true);
    } catch {
      setSupported(false);
    }
  }, [handler]);

  useEffect(() => () => {
    window.removeEventListener('deviceorientationabsolute' as any, handler, true);
    window.removeEventListener('deviceorientation', handler, true);
  }, [handler]);

  return { heading, enabled, enable, supported };
}

export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
