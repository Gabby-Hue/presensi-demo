// Lembar cetak A4: rekap kehadiran dan slip gaji memakai satu kop, huruf, dan tabel yang sama dengan aplikasi.
import { Alert, Platform } from 'react-native';
import { colors } from '../theme';
import { AttendanceRecord, UserProfile } from '../types/attendance';
import type { Payslip } from './payrollService';
import { todayWIB } from '../utils/dates';
import { getHolidayName } from '../utils/holidays';
import { DayStatus, DAY_WORD, buildMonthDays } from '../utils/monthDays';
import { DaySchedule, inWords, monthLabel, payLines, rupiah, terbilang } from '../utils/payroll';
import { deptName } from '../utils/staff';

// Isi berasal dari karyawan dan admin, jadi semua teks wajib lewat esc() sebelum masuk HTML.
import { getLang, t } from '../i18n';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const WIB = 'Asia/Jakarta';
const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: WIB }).replace('.', ':') : '');
const longDate = (d: Date) => d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: WIB });

const css = (origin: string) => `
${[400, 500, 600, 700].map((w) => `@font-face { font-family: 'Atkinson Hyperlegible Next'; font-weight: ${w}; src: url('${origin}/fonts/AtkinsonNext-${w}.ttf') format('truetype'); }`).join('\n')}
/* Tepi nol menghilangkan alamat dan tanggal bawaan browser; jarak tepi dibuat .gap yang berulang di tiap halaman. */
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: ${colors.borderMuted}; color: ${colors.ink}; font: 400 9.5pt/1.35 'Atkinson Hyperlegible Next', sans-serif; font-variant-numeric: tabular-nums; }
h1, h2, p { margin: 0; }
.bar { position: sticky; top: 0; display: flex; align-items: center; justify-content: center; gap: 12px; padding: 12px; background: ${colors.surface}; border-bottom: 1px solid ${colors.border}; }
.bar button { min-height: 44px; padding: 0 20px; border: 1px solid ${colors.borderStrong}; border-radius: 10px; background: ${colors.surface}; color: ${colors.ink}; font: 600 15px 'Atkinson Hyperlegible Next', sans-serif; cursor: pointer; }
.bar .main { background: ${colors.primary}; border-color: ${colors.primary}; color: ${colors.surface}; }
.bar button:focus-visible { outline: 3px solid ${colors.primary}; outline-offset: 2px; }
.sheet { width: 210mm; min-height: 297mm; margin: 24px auto; background: ${colors.surface}; border-collapse: collapse; }
.sheet > * > tr > td { padding: 0 15mm; vertical-align: top; }
.sheet .gap { height: 9mm; }
.kop { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-bottom: 10px; border-bottom: 2px solid ${colors.primary}; }
.kop img { height: 14mm; }
.kop h1 { font-size: 17pt; line-height: 1.2; font-weight: 700; }
.kop p { font-size: 11pt; color: ${colors.muted}; }
.kop .org { margin-left: auto; font-size: 12pt; font-weight: 600; color: ${colors.ink}; text-align: right; }
.who { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 32px; margin: 12px 0; }
.who div { display: flex; gap: 12px; }
.who span { flex: 0 0 24mm; color: ${colors.muted}; }
.who b { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
.stats { display: flex; margin-bottom: 12px; border: 1px solid ${colors.borderStrong}; border-radius: 8px; }
.stats div { flex: 1; padding: 6px 10px; }
.stats div + div { border-left: 1px solid ${colors.border}; }
.stats b { display: block; font-size: 13pt; line-height: 1.2; }
.stats span { font-size: 8.5pt; color: ${colors.muted}; }
h2 { margin: 16px 0 4px; font-size: 11pt; font-weight: 600; }
.list { width: 100%; border-collapse: collapse; }
.list th { padding: 4px 8px 4px 0; text-align: left; font-size: 8.5pt; font-weight: 600; border-bottom: 1.5px solid ${colors.ink}; }
.list td { padding: 1.4px 8px 1.4px 0; border-bottom: 1px solid ${colors.border}; vertical-align: top; overflow-wrap: anywhere; }
.list tr { break-inside: avoid; }
.list .off td { color: ${colors.muted}; background: ${colors.surfaceSoft}; }
.list .next td { color: ${colors.muted}; }
.list .sum td { font-weight: 600; border-bottom: 0; border-top: 1.5px solid ${colors.ink}; }
.list .num { text-align: right; padding-right: 0; white-space: nowrap; }
.pay td { padding-top: 6px; padding-bottom: 6px; }
.warn { font-weight: 600; color: ${colors.warningInk}; } .bad { font-weight: 600; color: ${colors.dangerInk}; }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; }
.cols .col { display: flex; flex-direction: column; justify-content: space-between; }
.net { display: flex; justify-content: space-between; align-items: center; gap: 24px; margin-top: 20px; padding: 12px 16px; border-radius: 8px; background: ${colors.primarySoft}; break-inside: avoid; }
.net b { font-size: 18pt; white-space: nowrap; } .net p { color: ${colors.muted}; } .net strong { font-size: 11pt; font-weight: 600; }
.note { margin-top: 12px; overflow-wrap: anywhere; }
.sign { display: grid; grid-template-columns: 60mm 60mm; justify-content: space-between; margin-top: 16px; break-inside: avoid; }
.sign p { height: 14mm; } .sign div { padding-top: 4px; border-top: 1px solid ${colors.ink}; min-height: 1.8em; font-weight: 600; }
.foot { margin-top: 10px; font-size: 8pt; color: ${colors.muted}; }
.roomy { font-size: 11.5pt; }
.roomy .kop img { height: 18mm; } .roomy .kop h1 { font-size: 22pt; } .roomy .kop p, .roomy .kop .org { font-size: 13pt; }
.roomy .who { margin: 20px 0; } .roomy .stats { margin-bottom: 28px; } .roomy .stats div { padding: 12px; } .roomy .stats b { font-size: 17pt; } .roomy .stats span { font-size: 9.5pt; }
.roomy h2 { font-size: 13pt; } .roomy .pay td { padding-top: 11px; padding-bottom: 11px; }
.roomy .net { margin-top: 32px; padding: 22px 20px; } .roomy .net b { font-size: 24pt; } .roomy .net strong { font-size: 13pt; }
.roomy .note { margin-top: 20px; } .roomy .sign { margin-top: 40px; } .roomy .sign p { height: 30mm; } .roomy .foot { margin-top: 24px; font-size: 9pt; }
@media print { body { background: none; } .bar { display: none; } .sheet { margin: 0; min-height: 0; } }
`;

interface Sheet {
  fileName: string;
  title: string;
  period: string;
  company?: string | null;
  facts: [string, string][];
  body: string;
  /** Isi sedikit (slip gaji): huruf dan jarak lebih besar supaya halaman terisi. */
  roomy?: boolean;
  /** Nama di tanda tangan kiri; yang kanan dikosongkan untuk diisi tangan. */
  signer: string;
  signerRole: string;
  foot: string;
}

/** Buka lembar di tab baru lalu tampilkan dialog cetak (pilih printer atau simpan sebagai PDF). */
function openSheet(s: Sheet) {
  if (Platform.OS !== 'web') {
    Alert.alert('Cetak', 'Buka aplikasi lewat browser untuk mencetak atau menyimpan PDF.');
    return;
  }
  const page = `<!DOCTYPE html>
<html lang="${getLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=850"><title>${esc(t(s.fileName))}</title><style>${css(window.location.origin)}</style></head><body>
<div class="bar"><button class="main" onclick="window.print()">Cetak atau simpan PDF</button><button onclick="window.close()">Tutup</button></div>
<table class="sheet${s.roomy ? ' roomy' : ''}"><thead><tr><td class="gap"></td></tr></thead><tfoot><tr><td class="gap"></td></tr></tfoot><tbody><tr><td>
<div class="kop"><img src="${window.location.origin}/logo.png" alt=""><div><h1>${esc(s.title)}</h1><p>${esc(s.period)}</p></div>${s.company ? `<div class="org">${esc(s.company)}</div>` : ''}</div>
<div class="who">${s.facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
${s.body}
<div class="sign"><section><p>${esc(s.signerRole)}</p><div>${esc(s.signer)}</div></section><section><p>Mengetahui</p><div></div></section></div>
<p class="foot">${esc(s.foot)}</p>
</td></tr></tbody></table>
<script>window.onload = function () { document.fonts.ready.then(function () { setTimeout(function () { window.print(); }, 100); }); };</script>
</body></html>`;
  // Teks di antara tag ikut bahasa yang dipilih; bagian style dilewati
  const cut = page.indexOf('</style>');
  const html = page.slice(0, cut) + page.slice(cut).replace(/>([^<>]+)(?=<)/g, (_, text) => '>' + t(text));

  let doc = window.open('', '_blank')?.document;
  if (!doc) {
    // Popup diblokir: cetak lewat iframe tersembunyi
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    doc = frame.contentDocument!;
  }
  doc.open();
  doc.write(html);
  doc.close();
}

const stats = (list: [string, string | number][]) => `<div class="stats">${list.map(([k, v]) => `<div><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>`;

export interface SlipPrintData {
  user: UserProfile;
  year: number;
  month: number; // 0-indexed
  records: AttendanceRecord[];
  /** Jadwal karyawan pada satu tanggal, termasuk tukar shift. */
  schedule: (date: string) => DaySchedule;
}

/** 505 menit -> '8:25' */
const hm = (min: number) => (min > 0 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '');
const minutes = (n: number) => (n > 0 ? n + (getLang() === 'en' ? ' mnt' : ' menit') : ''); // 'minutes' tidak muat di kolomnya

/** Rekap kehadiran satu bulan. Status dari fungsi kalender; telat dan lembur memakai aturan gaji. */
export function printAttendanceSlip({ user, year, month, records: all, schedule }: SlipPrintData) {
  const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
  const today = todayWIB();
  const joined = (user.createdAt || '').slice(0, 10);
  const records = all.filter((r) => r.approvalStatus !== 'rejected');

  // Kantor yang paling sering dipakai cukup ditulis sekali di atas; tabel hanya menyebut absen di tempat lain
  const used: Record<string, number> = {};
  records.filter((r) => r.type === 'luring' && r.officeName && (r.date || '').startsWith(ym)).forEach((r) => (used[r.officeName!] = (used[r.officeName!] || 0) + 1));
  const office = Object.keys(used).sort((x, y) => used[y] - used[x])[0];
  const elsewhere = (r: AttendanceRecord | undefined, word: string) =>
    !r ? '' : r.type === 'daring' ? word + ' di luar kantor' : r.officeName && r.officeName !== office ? word + ' di ' + r.officeName : '';

  const days = buildMonthDays(user, records, year, month, schedule, today).map((d) => {
    // Teks telat otomatis dibuang karena menitnya sudah punya kolom sendiri
    const reason = (d.leave?.reason || d.masuk?.reason || d.pulang?.reason || '').replace(/\[[^\]]*\]\s*/g, '').replace(/\s*\(Terlambat: Masuk > [^)]*\)|Terlambat \(> [^)]*\)/g, '');
    const place = [elsewhere(d.masuk, 'masuk'), elsewhere(d.pulang, 'pulang')].filter(Boolean);
    return { ...d, note: [reason.trim(), ...place, d.off ? getHolidayName(d.date) : ''].filter(Boolean).join(', ') };
  });
  const count = (...s: DayStatus[]) => days.filter((d) => s.includes(d.status)).length;
  const total = (k: 'worked' | 'late' | 'overtime') => days.reduce((n, d) => n + d[k], 0);

  const rows = days.map((d) => {
    const weekday = new Date(d.date + 'T00:00:00Z').toLocaleDateString('id-ID', { weekday: getLang() === 'en' ? 'short' : 'long', timeZone: 'UTC' });
    const tone = d.status === 'absen' ? 'bad' : d.status === 'telat' || d.status === 'satu_sesi' ? 'warn' : '';
    const row = ['libur', 'belum_bergabung'].includes(d.status) ? 'off' : d.status === 'akan_datang' ? 'next' : '';
    return `<tr class="${row}"><td>${Number(d.date.slice(8))}</td><td>${weekday}</td><td>${d.off ? '' : esc(d.sched.start + ' - ' + d.sched.end)}</td><td>${clock(d.masuk?.clockInTime)}</td><td>${clock(d.pulang?.clockInTime)}</td><td>${hm(d.worked)}</td><td>${minutes(d.late)}</td><td>${hm(d.overtime)}</td><td><span class="${tone}">${DAY_WORD[d.status]}</span>${d.note ? (DAY_WORD[d.status] ? ', ' : '') + esc(d.note) : ''}</td></tr>`;
  });

  const label = monthLabel(ym);
  openSheet({
    fileName: `Rekap kehadiran ${user.fullName} ${label}`,
    title: 'Rekap kehadiran',
    period: label,
    company: user.companyName,
    facts: [['Nama', user.fullName], ['Departemen', deptName(user.department)], ['Lokasi absen', office || 'Belum ada'], ['Hari kerja', days.filter((d) => !d.off && d.date >= joined).length + ' hari']],
    body: stats([['Tepat waktu', count('lengkap', 'lengkap_izin')], ['Telat', count('telat')], ['Satu sesi', count('satu_sesi')], ['Izin', count('izin')], ['Sakit', count('sakit')], ['Alpa', count('absen')]]) +
      `<table class="list"><thead><tr><th style="width:8mm">Tgl</th><th style="width:15mm">Hari</th><th style="width:25mm">Jadwal</th><th style="width:14mm">Masuk</th><th style="width:14mm">Pulang</th><th style="width:18mm">Jam kerja</th><th style="width:19mm">Telat</th><th style="width:16mm">Lembur</th><th>Keterangan</th></tr></thead><tbody>${rows.join('')}<tr class="sum"><td colspan="5">Total</td><td>${hm(total('worked')) || '0:00'}</td><td>${minutes(total('late')) || '0'}</td><td>${hm(total('overtime')) || '0:00'}</td><td></td></tr></tbody></table>`,
    signer: user.fullName,
    signerRole: getLang() === 'en' ? 'Employee' : 'Karyawan',
    foot: `Jam dalam WIB.${days[days.length - 1].date > today ? ' Data sampai ' + longDate(new Date()) + '.' : ''} Dicetak dari PresensiPro, ${longDate(new Date())}.`,
  });
}

/** Slip gaji final. */
export function printPayslip(slip: Payslip, companyName?: string) {
  const a = slip.attendance;
  const pay = payLines(slip, a);
  const table = (title: string, list: { label: string; amount: number }[], totalLabel: string, total: number) =>
    `<div class="col"><div><h2>${title}</h2><table class="list pay">${list.map((l) => `<tr><td>${esc(l.label)}</td><td class="num">${rupiah(l.amount)}</td></tr>`).join('') || '<tr><td>Tidak ada</td></tr>'}</table></div>` +
    `<table class="list pay"><tr class="sum"><td>${totalLabel}</td><td class="num">${rupiah(total)}</td></tr></table></div>`;
  const label = monthLabel(slip.month);
  openSheet({
    fileName: `Slip gaji ${slip.userName} ${label}`,
    title: 'Slip gaji',
    roomy: true,
    period: label,
    company: companyName,
    facts: [['Nama', slip.userName], ['Departemen', deptName(slip.department)]],
    body: stats([['Hari kerja', a.hariKerja], ['Hadir', a.hadir], ['Telat', a.terlambat], ['Izin', a.izin], ['Sakit', a.sakit], ['Alpa', a.alpha], ['Jam lembur', String(a.jamLembur).replace('.', ',')]]) +
      `<div class="cols">${table('Pendapatan', pay.income, 'Total pendapatan', pay.incomeTotal)}${table('Potongan', pay.cuts, 'Total potongan', pay.cutTotal)}</div>` +
      `<div class="net"><div><strong>Gaji diterima</strong><p>${getLang() === 'en' ? inWords(slip.total) : terbilang(slip.total)} rupiah</p></div><b>${rupiah(slip.total)}</b></div>` +
      (slip.note ? `<p class="note">Catatan: ${esc(slip.note)}</p>` : ''),
    signer: slip.userName,
    signerRole: 'Penerima',
    foot: `Difinalkan ${longDate(new Date(slip.finalizedAt))}. Dicetak dari PresensiPro, ${longDate(new Date())}.`,
  });
}
