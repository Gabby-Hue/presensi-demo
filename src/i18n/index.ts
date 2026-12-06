// Bahasa tampilan. Teks di layar ditulis dalam bahasa Indonesia; komponen Text menerjemahkannya saat bahasa Inggris dipilih.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en from './en.json';
import { makeTranslator } from './translate';

export type Lang = 'id' | 'en';
export const LANGS = [
  { value: 'id', label: 'Indonesia' },
  { value: 'en', label: 'English' },
] as const;
const KEY = 'epresensi_lang';
const toEnglish = makeTranslator(en);
const listeners = new Set<() => void>();
let lang: Lang = 'id';

const apply = (next: Lang) => {
  lang = next;
  if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = next;
  listeners.forEach((f) => f());
};

if (Platform.OS === 'web') {
  // Dibaca langsung agar layar pertama tidak berkedip dari Indonesia ke Inggris
  try {
    if (window.localStorage.getItem(KEY) === 'en') apply('en');
  } catch {}
} else {
  AsyncStorage.getItem(KEY).then((v) => v === 'en' && apply('en')).catch(() => {});
}

export const getLang = () => lang;
export const setLang = (next: Lang) => {
  apply(next);
  AsyncStorage.setItem(KEY, next).catch(() => {});
};
export const useLang = () =>
  useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), getLang, getLang);

/** Terjemahkan teks Indonesia ke bahasa yang dipilih. Teks yang tidak ada di kamus dikembalikan apa adanya. */
export function t(text: string): string;
export function t(text: string | undefined): string | undefined;
export function t(text?: string) {
  return text && lang === 'en' ? toEnglish(text) : text;
}
