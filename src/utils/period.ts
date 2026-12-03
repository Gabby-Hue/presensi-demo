import { monthLabel } from './payroll';

export type PeriodMode = 'day' | 'week' | 'month' | 'range' | 'all';

/** Rentang tanggal inklusif, YYYY-MM-DD. */
export interface Period {
  mode: PeriodMode;
  start: string;
  end: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const isDate = (s: string) => {
  const d = new Date(s + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) && iso(d) === s;
};

export const isPeriodValid = (p: Period) => p.mode === 'all' || (isDate(p.start) && isDate(p.end) && p.start <= p.end);

export const inPeriod = (p: Period, date: string) => p.mode === 'all' || (date >= p.start && date <= p.end);

/** '2026-12-01' -> '1 Des 2026' */
export const shortDate = (s: string) => Number(s.slice(8)) + ' ' + SHORT[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);

/** Minggu (Senin-Minggu) dalam satu bulan, dipotong di awal/akhir bulan agar tidak ada tanggal yang dobel. */
export function weeksOf(ym: string): { start: string; end: string }[] {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = (n: number) => ym + '-' + String(n).padStart(2, '0');
  const out: { start: string; end: string }[] = [];
  for (let d = 1; d <= last; ) {
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7; // Senin 1 … Minggu 7
    const end = Math.min(last, d + 7 - weekday);
    out.push({ start: day(d), end: day(end) });
    d = end + 1;
  }
  return out;
}

export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return iso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7);
};

/** Periode untuk mode itu yang memuat tanggal acuan. */
export function periodAt(mode: PeriodMode, date: string): Period {
  const ym = date.slice(0, 7);
  const weeks = weeksOf(ym);
  if (mode === 'week') return { mode, ...weeks.find((w) => date <= w.end)! };
  if (mode === 'month') return { mode, start: weeks[0].start, end: weeks[weeks.length - 1].end };
  return { mode, start: date, end: date };
}

export function periodLabel(p: Period): string {
  if (p.mode === 'all') return 'Semua waktu';
  if (!isPeriodValid(p)) return 'Tanggal belum lengkap';
  if (p.mode === 'month') return monthLabel(p.start.slice(0, 7));
  const range = p.start === p.end ? shortDate(p.start) : shortDate(p.start) + ' - ' + shortDate(p.end);
  if (p.mode !== 'week') return range;
  const n = weeksOf(p.start.slice(0, 7)).findIndex((w) => w.start === p.start) + 1;
  return 'Minggu ke-' + n + ' ' + monthLabel(p.start.slice(0, 7)) + ' (' + range + ')';
}

/** Bagian nama file. */
export const periodSlug = (p: Period) => (p.mode === 'all' ? 'semua-waktu' : p.start === p.end ? p.start : p.start + '-sd-' + p.end);
