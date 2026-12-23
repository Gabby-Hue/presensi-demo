// Status koneksi ke server, dibaca dari permintaan yang memang terjadi. HP bisa tersambung Wi-Fi tanpa internet,
// jadi navigator.onLine saja tidak cukup (dan tidak ada di Android).
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

let online = true;
let url = '';
let key = '';
let retry: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(online: boolean) => void>();

function set(next: boolean) {
  if (next === online) return;
  online = next;
  if (retry) clearInterval(retry);
  retry = next ? null : setInterval(checkConnection, 5000);
  listeners.forEach((fn) => fn(next));
}

/** Coba hubungi server. Balasan apa pun berarti tersambung. */
export async function checkConnection(): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 8000);
  try {
    await fetch(url + '/auth/v1/health', { headers: { apikey: key }, signal: stop.signal });
    set(true);
  } catch {
    set(false);
  } finally {
    clearTimeout(timer);
  }
  return online;
}

/** fetch untuk Supabase: permintaan yang gagal terkirim memicu pengecekan koneksi. */
export const watchedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init);
    set(true);
    return res;
  } catch (e: any) {
    if (e?.name !== 'AbortError') void checkConnection();
    throw e;
  }
};

export function watchConnection(serverUrl: string, apiKey: string) {
  url = serverUrl;
  key = apiKey;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    if (navigator.onLine === false) set(false);
    window.addEventListener('offline', () => set(false));
    window.addEventListener('online', () => void checkConnection());
  } else {
    setInterval(() => AppState.currentState === 'active' && void checkConnection(), 30000);
  }
}

/** true selama server bisa dihubungi. onReconnect dipanggil saat tersambung lagi. */
export function useOnline(onReconnect?: () => void): boolean {
  const [value, setValue] = useState(online);
  const latest = useRef(onReconnect);
  latest.current = onReconnect;
  useEffect(() => {
    const fn = (on: boolean) => {
      setValue(on);
      if (on) latest.current?.();
    };
    setValue(online);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
  return value;
}
