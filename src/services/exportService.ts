import * as XLSX from 'xlsx';
import { Alert, Platform } from 'react-native';
import { AttendanceRecord, UserProfile } from '../types/attendance';
import { isWeekendDateString } from '../utils/dates';
import { getHolidayName } from '../utils/holidays';
import type { Payslip } from './payrollService';
import { resolveMediaUrl } from '../lib/api';
import { OfficeSettings, WorkShift } from '../types/attendance';
import { PayrollRow, monthLabel, payLines, rupiah, isRegularOff, lateMinutes, scheduleFor } from '../utils/payroll';

const BLUE_FILL = { patternType: 'solid', fgColor: { rgb: 'FFDCEBFF' }, bgColor: { rgb: 'FFDCEBFF' } };
const YELLOW_FILL = { patternType: 'solid', fgColor: { rgb: 'FFFFF3CD' }, bgColor: { rgb: 'FFFFF3CD' } };
const HEADER_FILL = { patternType: 'solid', fgColor: { rgb: 'FF1C1917' }, bgColor: { rgb: 'FF1C1917' } };
const HEADER_FONT = { color: { rgb: 'FFFFFFFF' }, bold: true, sz: 11 };
const BORDER = {
  top: { style: 'thin', color: { rgb: 'FFE4EBF3' } },
  bottom: { style: 'thin', color: { rgb: 'FFE4EBF3' } },
  left: { style: 'thin', color: { rgb: 'FFE4EBF3' } },
  right: { style: 'thin', color: { rgb: 'FFE4EBF3' } },
};

const jam = (iso?: string) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
};

const tgl = (isoDate: string) => {
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return isoDate;
  }
};

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** Gabungkan sesi masuk + pulang per orang per tanggal jadi satu baris. */
export interface RekapRow {
  nama: string;
  departemen: string;
  pt: string;
  tanggalISO: string;
  tanggal: string;
  masuk: string;
  pulang: string;
  status: string;
  persetujuan: string;
  kantor: string;
  jarak: string;
  koordinat: string;
  alasan: string;
  fotoMasuk: string;
  fotoPulang: string;
  dokumenIzin: string;
  shift: string;
  terlambat: string;
}

/** Data jadwal agar rekap bisa menampilkan shift & menit terlambat per tanggal. */
export interface RekapContext {
  shifts: WorkShift[];
  offices: OfficeSettings[];
}

export function buildRekap(
  users: UserProfile[],
  records: AttendanceRecord[],
  filter?: { department?: string; companyId?: string },
  ctx?: RekapContext
): RekapRow[] {
  let staff = users.filter((u) => u.role === 'employee');
  if (filter?.department) staff = staff.filter((u) => u.department === filter.department);
  if (filter?.companyId) staff = staff.filter((u) => (u.companyId ?? '') === filter.companyId);
  const byId = new Map(staff.map((u) => [u.id, u]));

  // Kelompokkan per user+date (termasuk ekspansi rentang izin multi-hari)
  const groups = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    if (!byId.has(r.userId)) continue;
    if (r.approvalStatus === 'rejected') continue;

    const isLeave =
      (r.type === 'izin_sakit' || r.sessionType === 'izin_sakit') &&
      !r.reason?.includes('[LEMBUR]') &&
      !r.reason?.includes('[TELAT');
    const sDate = (r.startDate || r.date || '').slice(0, 10);
    const eDate = (r.endDate || r.date || '').slice(0, 10);

    if (isLeave && sDate && eDate && sDate !== eDate) {
      let curr = new Date(sDate);
      const end = new Date(eDate);
      while (curr <= end) {
        const curDateStr = curr.toISOString().slice(0, 10);
        // Sama dengan payroll & kuota: akhir pekan/libur di dalam rentang izin tidak dihitung izin.
        if (ctx ? !scheduleFor(byId.get(r.userId)!, curDateStr, ctx.shifts).workday : isRegularOff(curDateStr)) {
          curr.setDate(curr.getDate() + 1);
          continue;
        }
        const key = `${r.userId}__${curDateStr}`;
        const arr = groups.get(key) || [];
        arr.push({ ...r, date: curDateStr });
        groups.set(key, arr);
        curr.setDate(curr.getDate() + 1);
      }
    } else {
      // Pengajuan (izin/lembur/telat) dicatat di tanggal yang diajukan, bukan tanggal kirim.
      const day = r.sessionType === 'izin_sakit' && sDate ? sDate : r.date;
      const key = `${r.userId}__${day}`;
      const arr = groups.get(key) || [];
      arr.push(day === r.date ? r : { ...r, date: day });
      groups.set(key, arr);
    }
  }

  const rows: RekapRow[] = [];
  for (const [key, arr] of groups) {
    const [uid, date] = key.split('__');
    const u = byId.get(uid);
    if (!u) continue;
    const masuk = arr.find((r) => r.sessionType === 'masuk');
    const pulang = arr.find((r) => r.sessionType === 'pulang');
    const izin = arr.find(
      (r) => r.sessionType === 'izin_sakit' && !r.reason?.includes('[TELAT')
    );
    const telat = arr.find(
      (r) => r.sessionType === 'izin_sakit' && r.reason?.includes('[TELAT')
    );
    const isLembur = !!izin?.reason && izin.reason.includes('[LEMBUR]');
    const isSakit = !isLembur && (izin?.status === 'sakit' || Boolean(izin?.reason && izin.reason.includes('[SAKIT]')));
    const status = isLembur
      ? 'Lembur'
      : izin
      ? (isSakit ? 'Sakit' : 'Izin')
      : telat && !masuk && !pulang
      ? 'Izin Telat'
      : 'Hadir';
    const appr = arr.some((r) => r.approvalStatus === 'pending') ? 'Menunggu' : 'Disetujui';
    const kantor = masuk?.officeName || pulang?.officeName || izin?.officeName || (masuk?.type === 'daring' ? 'Di Luar' : '-');
    const jarak = masuk?.distanceMeters ?? pulang?.distanceMeters;

    const lat = masuk?.latitude ?? pulang?.latitude;
    const lng = masuk?.longitude ?? pulang?.longitude;
    const koordinat = lat != null && lng != null ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : '-';

    const fotoMasuk = resolveMediaUrl(masuk?.photoUrl) || '-';
    const fotoPulang = resolveMediaUrl(pulang?.photoUrl) || '-';
    const dokumenIzin = resolveMediaUrl(izin?.documentUrl || telat?.documentUrl) || '-';

    const office = ctx && (ctx.offices.find((o) => (o.companyId ?? null) === (u.companyId ?? null)) || ctx.offices[0]);
    const sched = ctx ? scheduleFor(u, date, ctx.shifts, office) : null;
    const lateMin = masuk && sched ? (sched.workday ? lateMinutes(masuk.clockInTime, date, sched) : 0) : null;
    const terlambat = !masuk
      ? '-'
      : lateMin != null
      ? (lateMin > 0 ? lateMin + ' mnt' : 'Tepat waktu')
      : /terlambat/i.test(masuk.reason || '') ? 'Ya' : 'Tidak';

    rows.push({
      nama: u.fullName,
      departemen: u.department || 'General',
      pt: u.companyName || '-',
      tanggalISO: date,
      tanggal: tgl(date),
      masuk: masuk ? jam(masuk.clockInTime) : '-',
      pulang: pulang ? jam(pulang.clockInTime) : '-',
      status,
      persetujuan: appr,
      kantor,
      jarak: jarak != null ? `${jarak} m` : '-',
      koordinat,
      alasan: izin?.reason || telat?.reason || masuk?.reason || pulang?.reason || '-',
      fotoMasuk,
      fotoPulang,
      dokumenIzin,
      shift: sched ? sched.name : '-',
      terlambat,
    });
  }
  rows.sort((a, b) => a.tanggalISO.localeCompare(b.tanggalISO) || a.nama.localeCompare(b.nama));
  return rows;
}

const HEADERS = [
  'No', 'Nama', 'Departemen', 'PT', 'Tanggal',
  'Jam Masuk', 'Jam Pulang', 'Status', 'Persetujuan', 'Kantor', 'Jarak', 'Koordinat GPS', 'Alasan',
  'Foto Masuk', 'Foto Pulang', 'Dokumen Surat', 'Shift', 'Terlambat',
];
const COL_W = [5, 24, 16, 18, 14, 11, 11, 10, 12, 18, 9, 22, 26, 32, 32, 32, 16, 12];

/** Export XLSX berwarna: header gelap, Jam Masuk biru, Jam Pulang kuning. */
export function exportRekapXLSX(rows: RekapRow[], fileName: string) {
  const aoa: any[][] = [HEADERS];
  rows.forEach((r, i) => {
    aoa.push([
      i + 1, r.nama, r.departemen, r.pt, r.tanggal,
      r.masuk, r.pulang, r.status, r.persetujuan, r.kantor, r.jarak, r.koordinat, r.alasan,
      r.fotoMasuk, r.fotoPulang, r.dokumenIzin, r.shift, r.terlambat,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = COL_W.map((w) => ({ wch: w }));
  // Style header
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let c = range.s.c; c <= range.e.c; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    ws[addr].s = { fill: HEADER_FILL, font: HEADER_FONT, border: BORDER, alignment: { horizontal: 'center', vertical: 'center' } };
  }
  // Style body: kolom F (index 5) biru, kolom G (index 6) kuning
  for (let r = 1; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      const base: any = { border: BORDER, alignment: { vertical: 'center', horizontal: c <= 1 ? 'left' : 'center' } };
      if (c === 5) base.fill = BLUE_FILL;
      if (c === 6) base.fill = YELLOW_FILL;
      // Hyperlink untuk kolom Foto Masuk (13), Foto Pulang (14), Dokumen Surat (15)
      if ((c === 13 || c === 14 || c === 15) && typeof cell.v === 'string' && cell.v.startsWith('http')) {
        cell.l = { Target: cell.v, Tooltip: 'Klik untuk membuka foto bukti presensi' };
        base.font = { color: { rgb: 'FF0284C7' }, underline: true };
      }
      cell.s = { ...(cell.s || {}), ...base };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap');
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    XLSX.writeFile(wb, fileName);
  } else {
    Alert.alert('Unduh Berkas', 'Fitur unduh laporan Excel dirancang untuk dibuka melalui Web Browser Admin.');
  }
}

/** CSV polos (tanpa warna) sebagai cadangan. */
export function exportRekapCSV(rows: RekapRow[], fileName: string) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    Alert.alert('Unduh Berkas', 'Fitur unduh laporan CSV dirancang untuk dibuka melalui Web Browser Admin.');
    return;
  }
  const cell = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\ufeff' + [HEADERS.map(cell).join(','),
    ...rows.map((r, i) => [i + 1, r.nama, r.departemen, r.pt, r.tanggal, r.masuk, r.pulang,
      r.status, r.persetujuan, r.kantor, r.jarak, r.koordinat, r.alasan,
      r.fotoMasuk, r.fotoPulang, r.dokumenIzin, r.shift, r.terlambat].map(cell).join(',')),
  ].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

const PAYROLL_HEADERS = [
  'No', 'Nama', 'Departemen', 'Hari Kerja', 'Hadir', 'Terlambat (kali)', 'Total Terlambat (mnt)',
  'Izin', 'Sakit', 'Alpha', 'Total Jam Kerja', 'Jam Lembur', 'Kuota Cuti', 'Sisa Cuti',
];

/** Rekap payroll bulanan (satu baris per karyawan) untuk dihitung gajinya. */
export function exportPayrollXLSX(rows: PayrollRow[], fileName: string) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    Alert.alert('Unduh Berkas', 'Fitur unduh rekap payroll dirancang untuk dibuka melalui Web Browser Admin.');
    return;
  }
  const aoa: any[][] = [PAYROLL_HEADERS];
  rows.forEach((r, i) => {
    aoa.push([
      i + 1, r.nama, r.departemen, r.hariKerja, r.hadir, r.terlambat, r.menitTerlambat,
      r.izin, r.sakit, r.alpha, r.jamKerja, r.jamLembur, r.kuotaCuti, r.sisaCuti,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [5, 24, 16, 11, 8, 15, 20, 7, 7, 7, 15, 11, 11, 10].map((w) => ({ wch: w }));
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let r = 0; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell) continue;
      cell.s = r === 0
        ? { fill: HEADER_FILL, font: HEADER_FONT, border: BORDER, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } }
        : { border: BORDER, alignment: { vertical: 'center', horizontal: c <= 2 ? 'left' : 'center' } };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Payroll');
  XLSX.writeFile(wb, fileName);
}

export interface SlipPrintData {
  user: UserProfile;
  year: number;
  month: number; // 0-indexed
  records: AttendanceRecord[];
  /** Libur menurut jadwal karyawan. */
  isOff: (date: string) => boolean;
}

/** Cetak Slip / Lembar Rekapitulasi Presensi Bulanan Karyawan (Print / PDF View) */
export function printAttendanceSlip(data: SlipPrintData) {
  const { user, year, month, records, isOff } = data;
  const monthName = MONTH_NAMES[month];
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const now = new Date();

  // Filter records untuk bulan & tahun terpilih
  const monthRecords = records.filter((r) => {
    let ry = -1;
    let rm = -1;
    if (r.date && /^\d{4}-\d{2}-\d{2}/.test(r.date)) {
      const parts = r.date.split('-');
      ry = Number(parts[0]);
      rm = Number(parts[1]) - 1;
    } else {
      const rd = new Date(r.clockInTime || r.date);
      ry = rd.getFullYear();
      rm = rd.getMonth();
    }
    return ry === year && rm === month && r.approvalStatus !== 'rejected';
  });

  // Petakan record harian
  const dayRows: Array<{
    day: number;
    dateStr: string;
    dayName: string;
    masuk: string;
    pulang: string;
    lokasi: string;
    koordinat: string;
    mapsUrl: string | null;
    status: string;
    keterangan: string;
    isWeekend: boolean;
    isHoliday: boolean;
  }> = [];

  let countLengkap = 0;
  let countSatuSesi = 0;
  let countIzin = 0;
  let countLibur = 0;
  let countAlpa = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayName = dateObj.toLocaleDateString('id-ID', { weekday: 'short' });
    const off = isOff(dateStr);
    const holidayName = off ? getHolidayName(dateStr) : null;
    const isHoliday = Boolean(holidayName);
    const isWeekend = off && isWeekendDateString(dateStr);

    const isPast = dateObj < new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const isToday = dateObj.getTime() === new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const dRecords = monthRecords.filter((r) => {
      if (r.date === dateStr) return true;
      if (r.sessionType === 'izin_sakit' && !r.reason?.includes('[LEMBUR]') && !r.reason?.includes('[TELAT')) {
        const s = (r.startDate || r.date || '').slice(0, 10);
        const e = (r.endDate || r.date || '').slice(0, 10);
        return Boolean(s && e && dateStr >= s && dateStr <= e);
      }
      return false;
    });
    const masuk = dRecords.find((r) => r.sessionType === 'masuk');
    const pulang = dRecords.find((r) => r.sessionType === 'pulang');
    const izin = dRecords.find(
      (r) => r.sessionType === 'izin_sakit' && !r.reason?.includes('[TELAT')
    );

    let masukTime = masuk ? jam(masuk.clockInTime) : '-';
    let pulangTime = pulang ? jam(pulang.clockInTime) : '-';
    let status = '-';
    let lokasi = '-';
    let koordinat = '-';
    let mapsUrl: string | null = null;
    let keterangan = '-';

    const activeRec = masuk || pulang;
    if (activeRec) {
      if (activeRec.latitude != null && activeRec.longitude != null) {
        const lat = activeRec.latitude;
        const lng = activeRec.longitude;
        koordinat = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
      }

      if (activeRec.type === 'daring') {
        lokasi = 'Dari Rumah (WFH)';
      } else {
        lokasi = activeRec.officeName || 'Kantor';
        if (activeRec.distanceMeters != null) {
          lokasi += ` (${activeRec.distanceMeters} m)`;
        }
      }

      if (activeRec.reason) {
        keterangan = activeRec.reason;
      }
    }

    if (izin) {
      status = izin.status === 'sakit' ? 'Sakit' : 'Izin';
      keterangan = izin.reason || (izin.status === 'sakit' ? 'Surat Sakit' : 'Pengajuan Izin');
      countIzin++;
    } else if (masuk && pulang) {
      status = off ? 'Lembur Lengkap' : 'Hadir Lengkap';
      countLengkap++;
    } else if (masuk || pulang) {
      status = off ? 'Lembur (1 Sesi)' : 'Hadir 1 Sesi';
      countSatuSesi++;
    } else if (isHoliday) {
      status = 'Libur Resmi';
      keterangan = holidayName || 'Hari Libur Nasional';
      countLibur++;
    } else if (off) {
      status = isWeekend ? 'Libur Pekan' : 'Libur Shift';
      keterangan = isWeekend ? 'Sabtu / Minggu' : 'Libur sesuai jadwal shift';
      countLibur++;
    } else if (isPast) {
      status = 'Alpa';
      keterangan = 'Tidak Hadir';
      countAlpa++;
    } else if (isToday) {
      status = 'Belum Absen';
      keterangan = 'Hari ini berjalan';
    } else {
      status = '-';
      keterangan = '-';
    }

    dayRows.push({
      day: d,
      dateStr,
      dayName,
      masuk: masukTime,
      pulang: pulangTime,
      lokasi,
      koordinat,
      mapsUrl,
      status,
      keterangan,
      isWeekend: off,
      isHoliday,
    });
  }

  const printDateStr = now.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <title>Slip Presensi - ${user.fullName} (${monthName} ${year})</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 12mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0F172A;
      margin: 0;
      padding: 10px;
      font-size: 11px;
      line-height: 1.35;
    }
    .header-box {
      border-bottom: 2.5px solid #0284C7;
      padding-bottom: 8px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 800;
      color: #0284C7;
      letter-spacing: -0.3px;
      margin: 0;
    }
    .brand-sub {
      font-size: 11px;
      color: #64748B;
      margin: 2px 0 0 0;
      font-weight: 500;
    }
    .doc-title {
      text-align: right;
    }
    .doc-title h2 {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
      color: #0F172A;
      text-transform: uppercase;
    }
    .doc-title p {
      margin: 2px 0 0 0;
      font-size: 11px;
      color: #0284C7;
      font-weight: 600;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 12px;
    }
    .meta-row {
      display: flex;
      margin-bottom: 3px;
    }
    .meta-label {
      width: 110px;
      color: #64748B;
      font-weight: 500;
    }
    .meta-val {
      font-weight: 700;
      color: #0F172A;
      flex: 1;
    }
    .stats-summary {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .stat-card {
      flex: 1;
      border: 1px solid #E2E8F0;
      background: #FFFFFF;
      border-radius: 6px;
      padding: 6px 10px;
      text-align: center;
    }
    .stat-val {
      font-size: 14px;
      font-weight: 800;
      color: #0F172A;
    }
    .stat-lbl {
      font-size: 9.5px;
      color: #64748B;
      font-weight: 600;
      text-transform: uppercase;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
      margin-bottom: 16px;
    }
    th {
      background: #0F172A;
      color: #FFFFFF;
      font-weight: 700;
      text-align: center;
      padding: 6px 4px;
      border: 1px solid #0F172A;
      font-size: 9.5px;
      letter-spacing: 0.2px;
    }
    td {
      padding: 4px 6px;
      border: 1px solid #CBD5E1;
      vertical-align: middle;
    }
    .row-weekend {
      background: #FEF2F2;
    }
    .row-holiday {
      background: #FEE2E2;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .coords-link {
      color: #0284C7;
      text-decoration: none;
      font-family: monospace;
      font-size: 9px;
      font-weight: 600;
    }
    .badge-status {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
    }
    .badge-hadir { background: #E0F2FE; color: #0369A1; }
    .badge-satusesi { background: #FEF3C7; color: #B45309; }
    .badge-izin { background: #FEE2E2; color: #DC2626; border: 1px solid #FECACA; }
    .badge-libur { background: #FEE2E2; color: #DC2626; }
    .badge-alpa { background: #F1F5F9; color: #64748B; }
    .sig-section {
      display: flex;
      justify-content: space-between;
      margin-top: 18px;
      padding: 0 30px;
      page-break-inside: avoid;
    }
    .sig-box {
      width: 200px;
      text-align: center;
    }
    .sig-line {
      margin-top: 55px;
      border-bottom: 1.5px solid #0F172A;
      font-weight: 700;
      padding-bottom: 2px;
    }
    .sig-role {
      font-size: 10px;
      color: #64748B;
      margin-top: 2px;
    }
    @media print {
      .no-print { display: none; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header-box">
    <div>
      <h1 class="brand-title">PRESENSIPRO</h1>
      <p class="brand-sub">Sistem Informasi Kehadiran & Verifikasi Swafoto Karyawan</p>
    </div>
    <div class="doc-title">
      <h2>LEMBAR REKAPITULASI PRESENSI</h2>
      <p>Periode: ${monthName} ${year}</p>
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-row">
        <span class="meta-label">Nama Karyawan</span>
        <span class="meta-val">: ${user.fullName}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">Departemen / Unit</span>
        <span class="meta-val">: ${user.department || 'Operasional'}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">ID Karyawan</span>
        <span class="meta-val">: EP-${String(user.id).padStart(4, '0')}</span>
      </div>
    </div>
    <div>
      <div class="meta-row">
        <span class="meta-label">Instansi / PT</span>
        <span class="meta-val">: ${user.companyName || 'Perusahaan'}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">Perangkat Terkunci</span>
        <span class="meta-val">: ${user.deviceModel || 'HP Resmi'}</span>
      </div>
      <div class="meta-row">
        <span class="meta-label">Tanggal Dicetak</span>
        <span class="meta-val">: ${printDateStr}</span>
      </div>
    </div>
  </div>

  <div class="stats-summary">
    <div class="stat-card">
      <div class="stat-val" style="color: #0284C7;">${countLengkap}</div>
      <div class="stat-lbl">Hadir Lengkap</div>
    </div>
    <div class="stat-card">
      <div class="stat-val" style="color: #D97706;">${countSatuSesi}</div>
      <div class="stat-lbl">1 Sesi (Belum Pulang)</div>
    </div>
    <div class="stat-card">
      <div class="stat-val" style="color: #DC2626;">${countIzin}</div>
      <div class="stat-lbl">Izin / Sakit</div>
    </div>
    <div class="stat-card">
      <div class="stat-val" style="color: #DC2626;">${countLibur}</div>
      <div class="stat-lbl">Hari Libur</div>
    </div>
    <div class="stat-card">
      <div class="stat-val" style="color: #64748B;">${countAlpa}</div>
      <div class="stat-lbl">Alpa (Tanpa Keterangan)</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width: 26px;">No</th>
        <th style="width: 70px;">Tanggal</th>
        <th style="width: 40px;">Hari</th>
        <th style="width: 55px;">Masuk</th>
        <th style="width: 55px;">Pulang</th>
        <th style="width: 110px;">Lokasi / Tipe</th>
        <th style="width: 140px;">Koordinat GPS (Lat, Long)</th>
        <th style="width: 90px;">Status</th>
        <th>Keterangan / Alasan</th>
      </tr>
    </thead>
    <tbody>
      ${dayRows.map((r) => {
        let badgeClass = 'badge-alpa';
        if (r.status.includes('Hadir Lengkap') || r.status.includes('Lembur Lengkap')) badgeClass = 'badge-hadir';
        else if (r.status.includes('1 Sesi')) badgeClass = 'badge-satusesi';
        else if (r.status === 'Izin' || r.status === 'Sakit') badgeClass = 'badge-izin';
        else if (r.status.includes('Libur')) badgeClass = 'badge-libur';

        const rowClass = r.isHoliday ? 'row-holiday' : r.isWeekend ? 'row-weekend' : '';
        const coordsHtml = r.mapsUrl
          ? `<a href="${r.mapsUrl}" target="_blank" class="coords-link" title="Buka di Google Maps">${r.koordinat}</a>`
          : `<span style="font-family: monospace; font-size: 9px; color: #94A3B8;">${r.koordinat}</span>`;

        return `
        <tr class="${rowClass}">
          <td class="text-center">${r.day}</td>
          <td class="text-center" style="font-weight: 600;">${r.dateStr}</td>
          <td class="text-center">${r.dayName}</td>
          <td class="text-center" style="font-weight: 700; color: #0284C7;">${r.masuk}</td>
          <td class="text-center" style="font-weight: 700; color: #EA580C;">${r.pulang}</td>
          <td>${r.lokasi}</td>
          <td>${coordsHtml}</td>
          <td class="text-center"><span class="badge-status ${badgeClass}">${r.status}</span></td>
          <td>${r.keterangan}</td>
        </tr>`;
      }).join('')}
    </tbody>
  </table>

  <div class="sig-section">
    <div class="sig-box">
      <div>Karyawan Yang Bersangkutan,</div>
      <div class="sig-line">${user.fullName}</div>
      <div class="sig-role">${user.department || 'Karyawan'}</div>
    </div>
    <div class="sig-box">
      <div>Mengetahui / Menyetujui,</div>
      <div class="sig-line">Pimpinan / Pembimbing</div>
      <div class="sig-role">${user.companyName || 'Perusahaan'}</div>
    </div>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 350);
    };
  </script>
</body>
</html>`;

  openPrintWindow(html);
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Slip gaji final (cetak / simpan PDF). */
export function printPayslip(slip: Payslip, companyName?: string) {
  if (Platform.OS !== 'web') {
    Alert.alert('Unduh Slip', 'Buka aplikasi lewat browser untuk mengunduh slip gaji sebagai PDF.');
    return;
  }
  const a = slip.attendance;
  const line = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${esc(label)}</td><td>${esc(value)}</td></tr>`;
  const finalized = new Date(slip.finalizedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
  openPrintWindow(`<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>Slip Gaji - ${esc(slip.userName)} (${monthLabel(slip.month)})</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #0F172A; font-size: 13px; max-width: 640px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 13px; margin: 24px 0 4px; } p { margin: 2px 0; color: #475569; }
  table { width: 100%; border-collapse: collapse; } td { padding: 7px 0; border-bottom: 1px solid #E2E8F0; }
  td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
  .total td { font-size: 16px; font-weight: 700; border-top: 2px solid #0F172A; border-bottom: 0; }
</style></head><body>
<h1>Slip Gaji ${monthLabel(slip.month)}</h1><p>${esc(companyName || 'Perusahaan')}</p>
<h2>Karyawan</h2><p>${esc(slip.userName)}${slip.department ? ', ' + esc(slip.department) : ''}</p>
<h2>Presensi</h2><table>
${line('Hadir', a.hadir + ' hari (' + a.hariKerja + ' hari kerja)')}
${line('Izin / sakit', a.izin + ' / ' + a.sakit + ' hari')}
${line('Alpa', a.alpha + ' hari')}
${line('Terlambat', a.terlambat + ' kali')}
${line('Lembur', a.jamLembur + ' jam')}
</table>
<h2>Rincian</h2><table>
${payLines(slip, a).map((l) => line(l.label, rupiah(l.amount))).join('')}
${line('Gaji diterima', rupiah(slip.total), 'total')}
</table>
${slip.note ? '<p>Catatan: ' + esc(slip.note) + '</p>' : ''}
<p style="margin-top:24px">Difinalkan ${finalized}</p>
<script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };</script>
</body></html>`);
}

/** Buka jendela print baru (pada platform Web). */
function openPrintWindow(html: string) {
  if (typeof window !== 'undefined') {
    const printWin = window.open('', '_blank');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
    } else {
      // Fallback jika popup diblokir browser: gunakan iframe tersembunyi
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
      }
    }
  }
}

export interface ActivityExportRow {
  userName: string;
  activityDate: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  description: string;
  photoUrl?: string | null;
  locationAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

/** Export XLSX untuk Rekap Log Kegiatan Karyawan */
export function exportActivitiesXLSX(rows: ActivityExportRow[], fileName: string) {
  const headers = ['No', 'Nama Karyawan', 'Tanggal', 'Jam Mulai', 'Jam Selesai', 'Durasi (Jam)', 'Deskripsi Kegiatan', 'Foto Dokumentasi', 'Titik Lokasi'];
  const aoa: any[][] = [headers];
  rows.forEach((r, i) => {
    const locText = r.latitude && r.longitude ? `${r.latitude.toFixed(6)}, ${r.longitude.toFixed(6)}` : (r.locationAddress || '-');
    aoa.push([
      i + 1,
      r.userName,
      r.activityDate,
      r.startTime,
      r.endTime,
      r.durationHours,
      r.description,
      r.photoUrl || '-',
      locText,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 }, { wch: 22 }, { wch: 14 }, { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 40 }, { wch: 32 }, { wch: 26 }
  ];
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let c = range.s.c; c <= range.e.c; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    ws[addr].s = { fill: HEADER_FILL, font: HEADER_FONT, border: BORDER, alignment: { horizontal: 'center', vertical: 'center' } };
  }
  for (let r = 1; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      const base: any = { border: BORDER, alignment: { vertical: 'center', horizontal: c === 6 ? 'left' : 'center' } };
      if (c === 7 && typeof cell.v === 'string' && cell.v.startsWith('http')) {
        cell.l = { Target: cell.v, Tooltip: 'Klik untuk membuka foto kegiatan' };
        base.font = { color: { rgb: 'FF0284C7' }, underline: true };
      }
      cell.s = { ...(cell.s || {}), ...base };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Log Kegiatan');
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    XLSX.writeFile(wb, fileName);
  } else {
    Alert.alert('Unduh Berkas', 'Fitur unduh laporan Excel dirancang untuk dibuka melalui Web Browser Admin.');
  }
}
