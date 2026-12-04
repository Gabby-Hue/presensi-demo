// Hari demi hari dalam satu bulan: status, jam kerja, telat, dan lembur satu karyawan.
// Dipakai kalender, lembar cetak, rincian hari, dan tabel sebulan.
import { AttendanceRecord, UserProfile } from '../types/attendance';
import { DaySchedule, lateMinutes } from './payroll';

export type DayStatus =
  | 'lengkap' | 'telat' | 'lengkap_izin' | 'satu_sesi' | 'izin' | 'sakit' | 'lembur'
  | 'menunggu' | 'libur' | 'absen' | 'akan_datang' | 'hari_ini_kosong' | 'belum_bergabung';

export interface DayInfo {
  hasMasuk: boolean;
  hasPulang: boolean;
  hasIzin: boolean;
  hasHalfDayLeave: boolean;
  hasPending: boolean;
  /** Absen masuk melewati batas telat (dicatat saat absen) atau izin telat disetujui. */
  isLate?: boolean;
  /** Izin yang disetujui berupa sakit. */
  hasSakit?: boolean;
}

const emptyInfo = (): DayInfo => ({ hasMasuk: false, hasPulang: false, hasIzin: false, hasHalfDayLeave: false, hasPending: false });
const isSickRecord = (r: AttendanceRecord) => r.status === 'sakit' || !!r.reason?.includes('[SAKIT');

export const buildAttendanceMap = (
  attendances: AttendanceRecord[],
  year: number,
  month: number,
  /** Bila diisi, telat dihitung dari jadwal (aturan gaji), bukan dari catatan saat absen. */
  schedule?: (date: string) => DaySchedule
): Record<number, DayInfo> => {
  const map: Record<number, DayInfo> = {};
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, '0');

  attendances.forEach((record) => {
    // 1. Tangani Izin / Sakit multi-hari (rentang tanggal startDate s.d endDate)
    if (record.type === 'izin_sakit' || record.sessionType === 'izin_sakit') {
      const isLembur = record.reason && record.reason.includes('[LEMBUR]');
      const isTelat = record.reason && record.reason.includes('[TELAT');
      if (!isLembur && !isTelat) {
        const sDate = (record.startDate || record.date || '').slice(0, 10);
        const eDate = (record.endDate || record.date || '').slice(0, 10);
        const isHalf = !!record.reason && /setengah\s*hari/i.test(record.reason);

        if (sDate && eDate) {
          for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
            const dateStr = `${year}-${pad(month + 1)}-${pad(dayNum)}`;
            if (dateStr >= sDate && dateStr <= eDate) {
              if (!map[dayNum]) map[dayNum] = emptyInfo();
              if (record.approvalStatus === 'pending') {
                map[dayNum].hasPending = true;
              } else if (record.approvalStatus === 'approved') {
                map[dayNum].hasIzin = true;
                if (isSickRecord(record)) map[dayNum].hasSakit = true;
                if (isHalf) map[dayNum].hasHalfDayLeave = true;
              }
            }
          }
        }
        return; // Selesai memproses izin
      }
      // Izin telat yang disetujui: tandai hari itu terlambat (tanggal = tanggal izin telat)
      if (isTelat && !schedule && record.approvalStatus === 'approved') {
        const dStr = (record.startDate || record.date || '').slice(0, 10);
        const [yy, mm, dd] = dStr.split('-').map(Number);
        if (yy === year && mm - 1 === month && dd >= 1 && dd <= daysInMonth) {
          if (!map[dd]) map[dd] = emptyInfo();
          map[dd].isLate = true;
        }
        return;
      }
      if (isTelat) return;
    }

    // 2. Tangani presensi harian (Masuk, Pulang, atau Lembur)
    let y = -1;
    let m = -1;
    let d = -1;
    if (record.date && /^\d{4}-\d{2}-\d{2}/.test(record.date)) {
      const cleanDate = String(record.date).slice(0, 10);
      const parts = cleanDate.split('-');
      y = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10) - 1;
      d = parseInt(parts[2], 10);
    } else {
      const rd = new Date(record.clockInTime || record.date);
      y = rd.getFullYear();
      m = rd.getMonth();
      d = rd.getDate();
    }
    if (y === year && m === month && d >= 1 && d <= daysInMonth) {
      if (!map[d]) map[d] = emptyInfo();
      if (record.sessionType === 'masuk') {
        map[d].hasMasuk = true;
        // Alasan "Terlambat (> HH:MM WIB)" ditulis saat absen masuk memakai jadwal/shift saat itu.
        const sched = schedule?.(`${year}-${pad(month + 1)}-${pad(d)}`);
        if (sched ? sched.workday && lateMinutes(record.clockInTime, `${year}-${pad(month + 1)}-${pad(d)}`, sched) > 0 : /terlambat/i.test(record.reason || '')) map[d].isLate = true;
      }
      if (record.sessionType === 'pulang') map[d].hasPulang = true;
    }
  });
  return map;
};

export const getDayStatus = (
  info: DayInfo | undefined,
  isPast: boolean,
  isToday: boolean,
  isOff = false,
  isBeforeJoin = false
): DayStatus => {
  const worked = !!(info?.hasMasuk || info?.hasPulang);
  // Masuk kerja di hari libur (akhir pekan, libur nasional, libur shift) = lembur
  if (worked && isOff) return 'lembur';
  // Hadir + izin (umumnya setengah hari): tile dibagi dua (hadir + izin)
  if (info?.hasIzin && worked) return 'lengkap_izin';

  // Presensi murni tanpa izin
  if (info?.hasMasuk && info?.hasPulang) return info.isLate ? 'telat' : 'lengkap';
  if (worked) return 'satu_sesi';

  // Izin murni (seharian penuh tanpa presensi)
  if (info?.hasIzin) return info.hasSakit ? 'sakit' : 'izin';
  if (info?.hasPending) return 'menunggu';
  if (!info && isOff) return 'libur';
  if (isBeforeJoin && !info) return 'belum_bergabung';
  if (isToday) return 'hari_ini_kosong';
  if (isPast) return 'absen';
  return 'akan_datang';
};

/** Kata status untuk laporan. */
export const DAY_WORD: Record<DayStatus, string> = {
  lengkap: 'Tepat waktu', telat: 'Telat', lengkap_izin: 'Hadir, izin setengah hari', satu_sesi: 'Satu sesi', izin: 'Izin', sakit: 'Sakit',
  lembur: 'Lembur', menunggu: 'Izin, belum disetujui', libur: 'Libur', absen: 'Alpa', akan_datang: '', hari_ini_kosong: 'Belum absen', belum_bergabung: 'Belum bergabung',
};

/** 85 -> '1 jam 25 menit' */
export const duration = (min: number) => [min >= 60 ? Math.floor(min / 60) + ' jam' : '', min % 60 ? (min % 60) + ' menit' : ''].filter(Boolean).join(' ');

export interface MonthDay {
  date: string;
  sched: DaySchedule;
  off: boolean;
  status: DayStatus;
  masuk?: AttendanceRecord;
  pulang?: AttendanceRecord;
  /** Izin atau sakit yang mencakup hari ini. */
  leave?: AttendanceRecord;
  /** Menit. */
  worked: number;
  late: number;
  overtime: number;
}

/** records: catatan karyawan itu saja. Telat dan lembur memakai aturan gaji. */
export function buildMonthDays(
  user: Pick<UserProfile, 'createdAt'>,
  all: AttendanceRecord[],
  year: number,
  month: number, // 0-indexed
  schedule: (date: string) => DaySchedule,
  today: string
): MonthDay[] {
  const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
  const joined = (user.createdAt || '').slice(0, 10);
  const records = all.filter((r) => r.approvalStatus !== 'rejected');
  const map = buildAttendanceMap(records, year, month, schedule);
  return Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
    const date = `${ym}-${String(i + 1).padStart(2, '0')}`;
    const sched = schedule(date);
    const off = !sched.workday;
    const on = records.filter((r) => (r.date || '').slice(0, 10) === date);
    const masuk = on.find((r) => r.sessionType === 'masuk');
    const pulang = on.find((r) => r.sessionType === 'pulang');
    const leave = records.find((r) => r.sessionType === 'izin_sakit' && !/\[(LEMBUR|TELAT)/.test(r.reason || '') && date >= (r.startDate || r.date).slice(0, 10) && date <= (r.endDate || r.date).slice(0, 10));
    const late = masuk && !off ? lateMinutes(masuk.clockInTime, date, sched) : 0;
    const status = getDayStatus(map[i + 1], date < today, date === today, off, !!joined && date < joined);
    const worked = masuk && pulang ? Math.max(0, Math.floor((Date.parse(pulang.clockInTime) - Date.parse(masuk.clockInTime)) / 60e3)) || 0 : 0;
    const asked = records
      .filter((r) => r.approvalStatus === 'approved' && r.reason?.startsWith('[LEMBUR]') && (r.startDate || r.date).slice(0, 10) === date)
      .reduce((n, r) => n + Math.round((Number(/\(([\d.]+)\s*Jam\)/.exec(r.reason || '')?.[1]) || 0) * 60), 0);
    return { date, sched, off, status, masuk, pulang, leave, worked, late, overtime: asked || (off ? worked : 0) };
  });
}
