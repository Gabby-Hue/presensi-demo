// Tab aktif + tombol Back. Web: tiap tab punya alamat (#gaji) dan jendela yang terbuka punya entri riwayat sendiri,
// jadi Back menutup jendela dulu, baru kembali ke tab sebelumnya. Android: hal yang sama lewat BackHandler.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';

const web = Platform.OS === 'web' && typeof window !== 'undefined';

let tabNow = '';
let show: ((tab: string) => boolean) | null = null; // dipasang useTab; false = tab itu tidak ada untuk akun ini
let visited: string[] = []; // Android
const overlays: Array<() => void> = [];
/** i: urutan entri riwayat. depth: jumlah jendela terbuka saat entri dibuat; lebih dari yang terbuka = entri sisa. */
let entry = { i: 0, depth: 0 };

const hashTab = () => window.location.hash.slice(1);
const save = (how: 'pushState' | 'replaceState', depth: number, tab = hashTab()) => {
  entry = { i: entry.i + (how === 'pushState' ? 1 : 0), depth };
  window.history[how](entry, '', window.location.pathname + window.location.search + (tab ? '#' + tab : ''));
};

/** Pindah tab dari mana saja (mis. notifikasi). Tab yang tidak dikenal diabaikan. */
export function openTab(tab: string) {
  const from = tabNow;
  if (tab === from || !show?.(tab)) return;
  if (web) save(entry.depth > 0 ? 'replaceState' : 'pushState', 0, tab);
  else visited.push(from);
}

/** Setelah keluar: akun berikutnya di perangkat ini mulai dari halaman awal. */
export function resetNav() {
  tabNow = '';
  visited = [];
  if (web) save('replaceState', 0, '');
}

if (web) {
  const s = window.history.state;
  if (typeof s?.i === 'number') entry = { i: s.i, depth: s.depth };
  else save('replaceState', 0);

  window.addEventListener('popstate', () => {
    const at = window.history.state;
    const tab = hashTab();
    const back = typeof at?.i === 'number' && at.i < entry.i;
    if (typeof at?.i === 'number') entry = { i: at.i, depth: at.depth };
    else {
      // Alamat diketik sendiri atau dibuka dari notifikasi HP
      entry = { i: entry.i + 1, depth: 0 };
      window.history.replaceState(entry, '');
    }
    if (tab !== tabNow) {
      [...overlays].reverse().forEach((close) => close());
      if (show && !show(tab)) save('replaceState', entry.depth, tabNow);
    } else if (back && overlays.length > entry.depth) overlays[overlays.length - 1]();
    else if (back) window.history.back(); // entri sisa dari jendela yang sudah ditutup
  });

  // Notifikasi HP diketuk saat aplikasi sudah terbuka (public/sw.js)
  navigator.serviceWorker?.addEventListener('message', (e) => {
    const tab = String(e.data?.url || '').split('#')[1];
    if (tab) openTab(tab);
  });
}

export function useTab<T extends string>(initial: T, valid: readonly T[]): [T, (tab: T) => void] {
  const [tab, setTab] = useState<T>(() => {
    const saved = (web ? hashTab() : tabNow) as T;
    return valid.includes(saved) ? saved : initial;
  });
  const allowed = useRef(valid);
  allowed.current = valid;
  useEffect(() => {
    tabNow = tab;
    show = (next) => {
      if (!allowed.current.includes(next as T)) return false;
      tabNow = next;
      setTab(next as T);
      return true;
    };
    if (web) save('replaceState', entry.depth, tab);
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const prev = visited.pop();
      return !!prev && !!show?.(prev);
    });
    return () => {
      show = null;
      sub.remove();
    };
  }, []);
  return [tab, useCallback((next: T) => openTab(next), [])];
}

/** Selama `active`, Back memanggil onBack (menutup jendela atau form), bukan pindah tab. */
export function useBack(active: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    if (!active) return;
    const close = () => latest.current();
    if (!web) {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => sub.remove();
    }
    const spare = entry.depth > overlays.length;
    overlays.push(close);
    save(spare ? 'replaceState' : 'pushState', overlays.length);
    return () => {
      overlays.splice(overlays.indexOf(close), 1);
    };
  }, [active]);
}
