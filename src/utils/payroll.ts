import { AttendanceRecord, OfficeSettings, UserProfile, WorkShift } from '../types/attendance';
import { isWeekendDateString } from './dates';
import { isNationalHoliday } from './holidays';
import { OFF, isOvernight, planOn, shiftIdFor, weekdayOf, withWorkMinutes } from './shifts';
import { addMinutes } from './time';

export const DEFAULT_LEAVE_QUOTA = 12;

/** Jadwal kerja efektif seorang karyawan pada satu tanggal. */
export interface DaySchedule {
  name: string; // nama shift, 'Jam kantor', atau 'Libur'
  start: string;
  end: string;
  late: string;
  overnight: boolean;
  /** Hari kerja wajib (bukan akhir pekan/libur, atau dijadwalkan shift secara eksplisit). */
  workday: boolean;
}

/** Libur untuk karyawan jam kantor: akhir pekan & libur nasional. */
export const isRegularOff = (date: string) => isWeekendDateString(date) || isNationalHoliday(date);

type ShiftUser = Pick<UserProfile, 'shiftId' | 'shiftSchedule' | 'shiftHistory'> & {
  workMinutes?: number | null;
  shiftOverrides?: Record<string, string | null>;
};

export function scheduleFor(
  current: ShiftUser,
  date: string,
  currentShifts: WorkShift[],
  currentOffice?: Pick<OfficeSettings, 'workStartTime' | 'workEndTime' | 'lateDeadline' | 'hoursHistory'>
): DaySchedule {
  const office = currentOffice?.hoursHistory?.find((h) => date < h.before) ?? currentOffice;
  const { user, shifts } = planOn(current, date, currentShifts);
  const id = shiftIdFor(user, date, shifts);
  const found = (id && shifts.find((s) => s.id === id)) || null;
  const shift = found ? withWorkMinutes(found, user.workMinutes) : null;
  // Jadwal per hari yang eksplisit memasang shift di akhir pekan/libur = hari kerja biasa, bukan lembur.
  const explicit =
    !!found && (user.shiftSchedule?.[String(weekdayOf(date))] === found.id || user.shiftOverrides?.[date] === found.id);
  const workday = explicit || (id !== OFF && !isRegularOff(date));
  if (shift) {
    return { name: shift.name, start: shift.startTime, end: shift.endTime, late: shift.lateDeadline, overnight: isOvernight(shift), workday };
  }
  const officeStart = office?.workStartTime || '08:00';
  return {
    name: id === OFF ? 'Libur' : 'Jam kantor',
    start: officeStart,
    end: user.workMinutes ? addMinutes(officeStart, user.workMinutes) : office?.workEndTime || '17:00',
    late: office?.lateDeadline || '10:00',
    overnight: false,
    workday,
  };
}

const at = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+07:00`);
const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};

/** Menit terlambat dari batas telat (0 bila tepat waktu). Aman untuk shift malam. */
export function lateMinutes(clockInIso: string, date: string, s: DaySchedule): number {
  const t = Date.parse(clockInIso);
  if (isNaN(t)) return 0;
  const lateOffset = (toMin(s.late) - toMin(s.start) + 1440) % 1440;
  const deadline = at(date, s.start) + lateOffset * 60e3;
  return Math.max(0, Math.floor((t - deadline) / 60e3));
}

const isLeaveRecord = (r: AttendanceRecord) =>
  (r.type === 'izin_sakit' || r.sessionType === 'izin_sakit') &&
  !r.reason?.includes('[LEMBUR]') &&
  !r.reason?.includes('[TELAT');

const isSickRecord = (r: AttendanceRecord) => r.status === 'sakit' || !!r.reason?.includes('[SAKIT');
const isHalfDay = (r: AttendanceRecord) => /setengah\s*hari/i.test(r.reason || '');

function eachDate(start: string, end: string, fn: (d: string) => void) {
  const cur = new Date(start + 'T00:00:00Z');
  const last = new Date(end + 'T00:00:00Z');
  for (let i = 0; cur <= last && i < 400; i++) {
    fn(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
}

/**
 * Hari cuti (izin, bukan sakit) yang dipakai di tahun tertentu. Setengah hari = 0,5.
 * Hari libur dalam rentang izin tidak memotong kuota (isOff: libur menurut jadwal karyawan itu).
 * includePending: hitung juga pengajuan yang belum diputus (untuk mencegah pengajuan melebihi kuota).
 */
export function leaveDaysUsed(records: AttendanceRecord[], userId: string, year: number, includePending = false, isOff: (d: string) => boolean = isRegularOff): number {
  // Per tanggal unik: izin yang tumpang tindih tidak memotong kuota dua kali.
  const byDate = new Map<string, number>();
  for (const r of records) {
    if (r.userId !== userId || !isLeaveRecord(r) || isSickRecord(r)) continue;
    if (r.approvalStatus === 'rejected' || (!includePending && r.approvalStatus === 'pending')) continue;
    const start = (r.startDate || r.date || '').slice(0, 10);
    const end = (r.endDate || r.date || '').slice(0, 10);
    if (!start || !end) continue;
    const per = isHalfDay(r) ? 0.5 : 1;
    eachDate(start, end, (d) => {
      if (d.startsWith(String(year)) && !isOff(d)) {
        byDate.set(d, Math.max(byDate.get(d) || 0, per));
      }
    });
  }
  let used = 0;
  byDate.forEach((v) => (used += v));
  return used;
}

/** Sisa cuti setahun, "8/12 hari". Pengajuan yang masih menunggu sudah dikurangi. */
export const leaveBalance = (user: Pick<UserProfile, 'id' | 'leaveQuota'>, records: AttendanceRecord[], year: number, isOff: (d: string) => boolean): string => {
  const quota = user.leaveQuota ?? DEFAULT_LEAVE_QUOTA;
  return `${String(Math.max(0, quota - leaveDaysUsed(records, user.id, year, true, isOff))).replace('.', ',')}/${quota} hari`;
};

/**
 * Cek kuota untuk rentang izin yang mungkin melewati pergantian tahun.
 * Mengembalikan pesan bila kuota salah satu tahun tidak cukup, selain itu null.
 */
export function checkLeaveQuota(
  start: string,
  end: string,
  halfDay: boolean,
  quota: number,
  usedInYear: (year: number) => number,
  isOff: (d: string) => boolean = isRegularOff
): string | null {
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const s = start > y + '-01-01' ? start : y + '-01-01';
    const e = end < y + '-12-31' ? end : y + '-12-31';
    const need = countLeaveDays(s, e, halfDay, isOff);
    const left = Math.max(0, quota - usedInYear(y));
    if (need > left) return 'Pengajuan ini butuh ' + need + ' hari di tahun ' + y + ', sisa kuota cuti Anda ' + left + ' hari. Hubungi admin bila perlu tambahan.';
  }
  return null;
}

/** Jumlah hari kerja (bukan akhir pekan/libur) dalam rentang izin, untuk validasi kuota sebelum mengajukan. */
export function countLeaveDays(start: string, end: string, halfDay: boolean, isOff: (d: string) => boolean = isRegularOff): number {
  let n = 0;
  eachDate(start, end, (d) => {
    if (!isOff(d)) n += 1;
  });
  return halfDay ? Math.min(n, 1) * 0.5 : n;
}

export interface PayrollRow {
  userId: string;
  nama: string;
  departemen: string;
  hariKerja: number;
  hadir: number;
  terlambat: number;
  menitTerlambat: number;
  izin: number;
  sakit: number;
  alpha: number;
  jamKerja: number;
  jamLembur: number;
  kuotaCuti: number;
  sisaCuti: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Rekap payroll per karyawan untuk satu bulan (ym = 'YYYY-MM'), dihitung sampai `today` (tanggal hari ini tidak dihitung alpha).
 * Jam lembur = jam lembur dari pengajuan [LEMBUR] yang disetujui + jam kerja di hari non-kerja (akhir pekan/libur).
 */
export function buildPayroll(
  users: UserProfile[],
  records: AttendanceRecord[],
  shifts: WorkShift[],
  offices: OfficeSettings[],
  ym: string,
  today: string
): PayrollRow[] {
  const [y, m] = ym.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const lastDay = monthEnd < today ? monthEnd : today;

  return users
    .filter((u) => u.role === 'employee')
    .map((u) => {
      const own = records.filter((r) => r.userId === u.id && r.approvalStatus !== 'rejected');
      const office = offices.find((o) => (o.companyId ?? null) === (u.companyId ?? null)) || offices[0];
      const joined = (u.createdAt || '').slice(0, 10);

      // Tanggal yang tertutup izin/sakit yang disetujui
      const leaveOn = new Map<string, 'izin' | 'sakit'>();
      own.filter((r) => isLeaveRecord(r) && r.approvalStatus === 'approved').forEach((r) => {
        const s = (r.startDate || r.date || '').slice(0, 10);
        const e = (r.endDate || r.date || '').slice(0, 10);
        if (s && e) eachDate(s, e, (d) => leaveOn.set(d, isSickRecord(r) ? 'sakit' : 'izin'));
      });

      const row: PayrollRow = {
        userId: u.id,
        nama: u.fullName,
        departemen: u.department || '-',
        hariKerja: 0, hadir: 0, terlambat: 0, menitTerlambat: 0, izin: 0, sakit: 0, alpha: 0,
        jamKerja: 0, jamLembur: 0,
        kuotaCuti: u.leaveQuota ?? DEFAULT_LEAVE_QUOTA,
        sisaCuti: 0,
      };

      // Pengajuan lembur disetujui: "[LEMBUR] 17:00 - 20:00 (3 Jam) | ..."
      const overtimeOn = new Set<string>();
      own
        .filter((r) => r.sessionType === 'izin_sakit' && r.reason?.startsWith('[LEMBUR]') && r.approvalStatus === 'approved' && (r.startDate || r.date || '').startsWith(ym))
        .forEach((r) => {
          const h = Number(/\(([\d.]+)\s*Jam\)/.exec(r.reason || '')?.[1]) || 0;
          row.jamLembur += h;
          if (h) overtimeOn.add((r.startDate || r.date).slice(0, 10));
        });

      eachDate(`${ym}-01`, monthEnd, (d) => {
        const sched = scheduleFor(u, d, shifts, office);
        const masuk = own.find((r) => r.date === d && r.sessionType === 'masuk');
        const pulang = own.find((r) => r.date === d && r.sessionType === 'pulang');
        const leave = leaveOn.get(d);
        const counted = d <= lastDay && (!joined || d >= joined);

        if (sched.workday && counted) row.hariKerja++;
        if (masuk) {
          row.hadir++;
          if (sched.workday) {
            const late = lateMinutes(masuk.clockInTime, d, sched);
            if (late > 0) {
              row.terlambat++;
              row.menitTerlambat += late;
            }
          }
          if (pulang) {
            const hours = Math.max(0, (Date.parse(pulang.clockInTime) - Date.parse(masuk.clockInTime)) / 3600e3);
            if (!isNaN(hours)) {
              row.jamKerja += hours;
              // hari libur dengan pengajuan lembur memakai jam pengajuan, jangan dihitung dua kali
              if (!sched.workday && !overtimeOn.has(d)) row.jamLembur += hours;
            }
          }
        } else if (leave && sched.workday && counted) {
          row[leave]++;
        } else if (sched.workday && counted && d < today) {
          row.alpha++;
        }
      });

      row.jamKerja = round1(row.jamKerja);
      row.jamLembur = round1(row.jamLembur);
      row.sisaCuti = Math.max(0, row.kuotaCuti - leaveDaysUsed(records, u.id, y, false, (d) => !scheduleFor(u, d, shifts, office).workday));
      return row;
    })
    .sort((a, b) => a.departemen.localeCompare(b.departemen) || a.nama.localeCompare(b.nama));
}

// ================= GAJI (rupiah bulat) =================
export interface Salary {
  base: number;
  allowance: number; // tunjangan tetap
  bpjs?: BpjsRates; // dipotong dari gaji karyawan ini tiap bulan
  drafts?: Record<string, PayDraft>; // per bulan YYYY-MM: isian slip yang disimpan tapi belum final
}

export type Bpjs = 'kes' | 'jht' | 'jp';
/** Persen bagian karyawan. Program yang tidak ada di sini tidak dipotong. */
export type BpjsRates = Partial<Record<Bpjs, number>>;
export const BPJS_KEYS: Bpjs[] = ['kes', 'jht', 'jp'];
/** Tarif resmi bagian karyawan, dipakai sebagai isian awal. */
export const DEFAULT_BPJS: Record<Bpjs, number> = { kes: 1, jht: 2, jp: 1 };

// cap = gaji tertinggi yang dihitung.
// shortcut: cap JP diganti BPJS tiap Maret (ini sejak Maret 2026), perbarui angkanya di sini.
export const BPJS: Record<Bpjs, { name: string; cap: number }> = {
  kes: { name: 'BPJS Kesehatan', cap: 12000000 },
  jht: { name: 'BPJS Jaminan Hari Tua', cap: Infinity },
  jp: { name: 'BPJS Jaminan Pensiun', cap: 11086300 },
};
export const percentText = (n: number) => String(n).replace('.', ',');
export const calcBpjs = (s: Salary): (PayCut & { key: Bpjs; rate: number })[] =>
  BPJS_KEYS.filter((key) => s.bpjs?.[key] !== undefined).map((key) => {
    const rate = s.bpjs![key]!;
    return { key, rate, label: `${BPJS[key].name} ${percentText(rate)}%`, amount: Math.round((Math.min(s.base + s.allowance, BPJS[key].cap) * rate) / 100) };
  });

export interface PayRules {
  alphaPerDay: number;
  latePerEvent: number;
  overtimePerHour: number;
}

const DIGITS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
/** 5072000 -> 'Lima juta tujuh puluh dua ribu' */
export function terbilang(total: number): string {
  const say = (n: number): string => {
    if (n < 12) return DIGITS[n];
    if (n < 20) return say(n - 10) + ' belas';
    if (n < 100) return say(Math.floor(n / 10)) + ' puluh ' + say(n % 10);
    if (n < 200) return 'seratus ' + say(n - 100);
    if (n < 1000) return say(Math.floor(n / 100)) + ' ratus ' + say(n % 100);
    if (n < 2000) return 'seribu ' + say(n - 1000);
    const [size, word] = n < 1e6 ? [1e3, 'ribu'] : n < 1e9 ? [1e6, 'juta'] : n < 1e12 ? [1e9, 'miliar'] : [1e12, 'triliun'];
    return say(Math.floor(n / size)) + ' ' + word + ' ' + say(n % size);
  };
  const text = (say(Math.abs(Math.round(total))) || 'nol').replace(/ +/g, ' ').trim();
  return (total < 0 ? 'Minus ' + text : text[0].toUpperCase() + text.slice(1));
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 5072000 -> 'Five million seventy-two thousand' */
export function inWords(total: number): string {
  const say = (n: number): string => {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    const [size, word] = n < 1e3 ? [100, 'hundred'] : n < 1e6 ? [1e3, 'thousand'] : n < 1e9 ? [1e6, 'million'] : n < 1e12 ? [1e9, 'billion'] : [1e12, 'trillion'];
    return (say(Math.floor(n / size)) + ' ' + word + ' ' + say(n % size)).trim();
  };
  const text = say(Math.abs(Math.round(total))) || 'zero';
  return total < 0 ? 'Minus ' + text : text[0].toUpperCase() + text.slice(1);
}

export interface PayCut {
  label: string;
  amount: number;
}

/** Penyesuaian satu bulan. */
export interface PayAdjustment {
  adds: PayCut[]; // bonus, uang makan, dst
  cuts: PayCut[]; // PPh 21, kasbon, dst
}

export interface PayDraft extends PayAdjustment {
  note: string;
}

export interface PayAmounts extends Salary {
  overtime: number;
  bonus: number; // jumlah semua adds
  alphaCut: number;
  lateCut: number;
  otherCut: number; // jumlah semua cuts
  cuts: PayCut[]; // termasuk BPJS bagian karyawan
  adds: PayCut[];
  total: number;
}

const named = (list: PayCut[], fallback: string) =>
  list.filter((c) => c.amount > 0).map((c) => ({ label: c.label.trim() || fallback, amount: c.amount }));
const sum = (list: PayCut[]) => list.reduce((a, c) => a + c.amount, 0);

/** Gaji diterima = (gaji pokok + tunjangan + lembur + tambahan) - (BPJS karyawan + alpa + telat + potongan lain). */
export function calcPay(row: PayrollRow, s: Salary, r: PayRules, adj: PayAdjustment = { adds: [], cuts: [] }): PayAmounts {
  const overtime = Math.round(row.jamLembur * r.overtimePerHour);
  const alphaCut = row.alpha * r.alphaPerDay;
  const lateCut = row.terlambat * r.latePerEvent;
  const adds = named(adj.adds, 'Pendapatan lain');
  const cuts = [...named(calcBpjs(s), ''), ...named(adj.cuts, 'Potongan lain')];
  const bonus = sum(adds);
  const otherCut = sum(cuts);
  return {
    base: s.base, allowance: s.allowance, overtime, bonus, alphaCut, lateCut, otherCut, cuts, adds,
    total: s.base + s.allowance + overtime + bonus - alphaCut - lateCut - otherCut,
  };
}

/** Isi slip: pendapatan dan potongan (keduanya angka positif) beserta jumlahnya. Baris nol selain gaji pokok disembunyikan. */
export function payLines(p: PayAmounts, a: PayrollRow) {
  // slip lama hanya punya jumlahnya, tanpa rincian
  const income = [
    { label: 'Gaji pokok', amount: p.base },
    { label: 'Tunjangan tetap', amount: p.allowance },
    { label: 'Lembur, ' + String(a.jamLembur).replace('.', ',') + ' jam', amount: p.overtime },
    ...(p.adds.length ? p.adds : [{ label: 'Bonus', amount: p.bonus }]),
  ].filter((l, i) => i === 0 || l.amount !== 0);
  const cuts = [
    { label: 'Alpa, ' + a.alpha + ' hari', amount: p.alphaCut },
    { label: 'Telat, ' + a.terlambat + ' kali', amount: p.lateCut },
    ...(p.cuts.length ? p.cuts : [{ label: 'Potongan lain', amount: p.otherCut }]),
  ].filter((l) => l.amount !== 0);
  return { income, cuts, incomeTotal: sum(income), cutTotal: sum(cuts) };
}

export const rupiah = (n: number) => (n < 0 ? '-' : '') + 'Rp ' + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, '.');

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
/** 'YYYY-MM' -> 'Desember 2026' */
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5)) - 1] + ' ' + ym.slice(0, 4);
