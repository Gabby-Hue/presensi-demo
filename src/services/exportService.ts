import * as XLSX from 'xlsx';
import { Alert, Platform } from 'react-native';
import { AttendanceRecord, UserProfile } from '../types/attendance';
import { resolveMediaUrl } from '../lib/api';
import { t } from '../i18n';
import { OfficeSettings, WorkShift } from '../types/attendance';
import { PayrollRow, isRegularOff, lateMinutes, scheduleFor } from '../utils/payroll';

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
      tanggal: t(tgl(date)),
      masuk: masuk ? jam(masuk.clockInTime) : '-',
      pulang: pulang ? jam(pulang.clockInTime) : '-',
      status: t(status),
      persetujuan: t(appr),
      kantor,
      jarak: jarak != null ? `${jarak} m` : '-',
      koordinat,
      alasan: izin?.reason || telat?.reason || masuk?.reason || pulang?.reason || '-',
      fotoMasuk,
      fotoPulang,
      dokumenIzin,
      shift: sched ? sched.name : '-',
      terlambat: t(terlambat),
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
  const aoa: any[][] = [HEADERS.map((h) => t(h))];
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
        cell.l = { Target: cell.v, Tooltip: t('Klik untuk membuka foto bukti presensi') };
        base.font = { color: { rgb: 'FF0284C7' }, underline: true };
      }
      cell.s = { ...(cell.s || {}), ...base };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t('Rekap'));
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
  const csv = '\ufeff' + [HEADERS.map((h) => cell(t(h))).join(','),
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
  const aoa: any[][] = [PAYROLL_HEADERS.map((h) => t(h))];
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
  XLSX.utils.book_append_sheet(wb, ws, t('Payroll'));
  XLSX.writeFile(wb, fileName);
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
  const aoa: any[][] = [headers.map((h) => t(h))];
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
        cell.l = { Target: cell.v, Tooltip: t('Klik untuk membuka foto kegiatan') };
        base.font = { color: { rgb: 'FF0284C7' }, underline: true };
      }
      cell.s = { ...(cell.s || {}), ...base };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t('Log Kegiatan'));
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    XLSX.writeFile(wb, fileName);
  } else {
    Alert.alert('Unduh Berkas', 'Fitur unduh laporan Excel dirancang untuk dibuka melalui Web Browser Admin.');
  }
}
