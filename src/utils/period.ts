import { monthLabel } from './payroll';

/** Rentang tanggal inklusif, YYYY-MM-DD. `all` = tanpa batas, start dan end diabaikan. */
export interface Period {
  start: string;
  end: string;
  all?: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const isDate = (s: string) => {
  const d = new Date(s + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) && iso(d) === s;
};

export const inPeriod = (p: Period, date: string) => !!p.all || (date >= p.start && date <= p.end);

/** '2026-12-01' -> '1 Des 2026' */
export const shortDate = (s: string) => Number(s.slice(8)) + ' ' + SHORT[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);

export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return iso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7);
};

const addDays = (date: string, n: number) => iso(new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000));

/** Senin 0 sampai Minggu 6 */
export const weekdayOf = (date: string) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;

export const monthPeriod = (ym: string): Period => ({ start: ym + '-01', end: addDays(addMonths(ym, 1) + '-01', -1) });

/** Senin sampai Minggu yang memuat tanggal itu. */
export const weekPeriod = (date: string): Period => {
  const start = addDays(date, -weekdayOf(date));
  return { start, end: addDays(start, 6) };
};

export const periodPresets = (today: string): Array<{ label: string; period: Period }> => [
  { label: 'Hari ini', period: { start: today, end: today } },
  { label: 'Minggu ini', period: weekPeriod(today) },
  { label: 'Minggu lalu', period: weekPeriod(addDays(today, -7)) },
  { label: 'Bulan ini', period: monthPeriod(today.slice(0, 7)) },
  { label: 'Bulan lalu', period: monthPeriod(addMonths(today.slice(0, 7), -1)) },
  { label: 'Semua waktu', period: { start: today, end: today, all: true } },
];

export const samePeriod = (a: Period, b: Period) =>
  a.all || b.all ? !!a.all === !!b.all : a.start === b.start && a.end === b.end;

export function periodLabel(p: Period): string {
  if (p.all) return 'Semua waktu';
  if (samePeriod(p, monthPeriod(p.start.slice(0, 7)))) return monthLabel(p.start.slice(0, 7));
  if (p.start === p.end) return shortDate(p.start);
  // Bulan atau tahun yang sama cukup ditulis sekali
  const from = shortDate(p.start).split(' ').slice(0, p.start.slice(0, 7) === p.end.slice(0, 7) ? 1 : p.start.slice(0, 4) === p.end.slice(0, 4) ? 2 : 3);
  return from.join(' ') + ' sampai ' + shortDate(p.end);
}

/** Bagian nama file. */
export const periodSlug = (p: Period) => (p.all ? 'semua-waktu' : p.start === p.end ? p.start : p.start + '-sd-' + p.end);
