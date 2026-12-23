// Tes logika jadwal shift & libur. Jalankan: node scripts/test-shifts.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = mkdtempSync(join(tmpdir(), 'shifts-'));
execSync(`npx tsc src/utils/payroll.ts src/utils/monthDays.ts src/utils/period.ts --ignoreConfig --outDir "${out}" --rootDir src --module commonjs --target es2022 --skipLibCheck --ignoreDeprecations 6.0`, { stdio: 'inherit' });
const req = createRequire(import.meta.url);
const { OFF, shiftIdFor, swapOverrides, weekPattern, shiftColorMap } = req(join(out, 'utils/shifts.js'));
const { terbilang, DEFAULT_BPJS, buildPayroll, leaveBalance, calcBpjs, calcPay, payLines, rupiah, countLeaveDays, scheduleFor } = req(join(out, 'utils/payroll.js'));

const shifts = [
  { id: 'a', department: 'M', name: 'Pagi', startTime: '06:00', endTime: '14:00', lateDeadline: '06:30' },
  { id: 'b', department: 'M', name: 'Siang', startTime: '14:00', endTime: '22:00', lateDeadline: '14:30' },
];
// 2026-12-02 = Rabu, 2026-12-06 = Minggu, 2026-12-25 = Jumat (libur nasional)
const u = { id: 'u', role: 'employee', fullName: 'U', shiftSchedule: { 0: 'a', 1: 'a', 2: 'a', 3: OFF, 4: 'a', 5: 'a', 6: 'a' } };
const work = (x, d) => scheduleFor(x, d, shifts).workday;

assert.equal(work(u, '2026-12-02'), false, 'Rabu libur shift');
assert.equal(scheduleFor(u, '2026-12-02', shifts).name, 'Libur');
assert.equal(work(u, '2026-12-06'), true, 'Minggu dijadwalkan = kerja');
assert.equal(work(u, '2026-12-25'), true, 'tanggal merah dijadwalkan = kerja');
assert.equal(work({}, '2026-12-25'), false, 'jam kantor libur di tanggal merah');
assert.equal(work({}, '2026-12-02'), true);

// tukar shift dengan libur
const sw = [{ status: 'approved', swapDate: '2026-12-02', requesterId: 'u', partnerId: 'v', requesterShiftId: null, requesterOff: true, partnerShiftId: 'b', partnerOff: false }];
const ov = { ...u, shiftOverrides: swapOverrides(sw, 'u') };
assert.equal(shiftIdFor(ov, '2026-12-02', shifts), 'b');
assert.equal(work(ov, '2026-12-02'), true);
assert.equal(work({ shiftSchedule: { 3: 'b' }, shiftOverrides: swapOverrides(sw, 'v') }, '2026-12-02'), false, 'rekan jadi libur');

assert.deepEqual(weekPattern({}, shifts), [OFF, null, null, null, null, null, OFF]);
assert.deepEqual(weekPattern({ shiftId: 'a' }, shifts), [OFF, 'a', 'a', 'a', 'a', 'a', OFF]);
assert.deepEqual(weekPattern({ shiftSchedule: { 1: 'terhapus', 2: OFF } }, shifts), [OFF, null, OFF, null, null, null, OFF]);

// Senin-Minggu, libur Rabu = 6 hari kuota
assert.equal(countLeaveDays('2026-11-30', '2026-12-06', false, (d) => !work(u, d)), 6);
// 1-7 Des, hari ini 8 Des: alpha 6, Rabu tidak dihitung
assert.equal(buildPayroll([u], [], shifts, [], '2026-12', '2026-12-08')[0].alpha, 6);

// Jadwal diubah 8 Des (libur Rabu jadi Selasa, Minggu libur, jam shift ikut diubah): tanggal sebelumnya tidak berubah
const past = { before: '2026-12-08', shiftId: null, shiftSchedule: u.shiftSchedule, shifts: [{ ...shifts[0], startTime: '05:00' }] };
const moved = { ...u, shiftSchedule: { 0: OFF, 1: 'a', 2: OFF, 3: 'a', 4: 'a', 5: 'a', 6: 'a' }, shiftHistory: [past] };
assert.deepEqual(['2026-12-01', '2026-12-02', '2026-12-06'].map((d) => work(moved, d)), [true, false, true], 'sebelum diubah');
assert.deepEqual(['2026-12-08', '2026-12-09', '2026-12-13'].map((d) => work(moved, d)), [false, true, false], 'sejak diubah');
assert.equal(scheduleFor(moved, '2026-12-07', shifts).start, '05:00');
assert.equal(scheduleFor(moved, '2026-12-09', shifts).start, '06:00');
assert.equal(scheduleFor(moved, '2026-12-07', []).name, 'Pagi', 'shift yang dihapus tetap ada di riwayat');
assert.equal(work({ ...moved, shiftHistory: [{ ...past, before: '2026-12-02', shiftSchedule: null }, past] }, '2026-12-01'), true, 'entri paling awal dipakai');
assert.equal(buildPayroll([moved], [], shifts, [], '2026-12', '2026-12-08')[0].alpha, 6);

// Jam kantor diubah 8 Des (07:50/08:10 jadi 09:00/09:15): telat di tanggal lama tetap dihitung dengan jam lama
const hq = { workStartTime: '09:00', workEndTime: '18:00', lateDeadline: '09:15', hoursHistory: [{ before: '2026-12-08', workStartTime: '07:50', workEndTime: '17:00', lateDeadline: '08:10' }] };
const inAt = (d) => ({ userId: 'k', approvalStatus: 'approved', date: d, sessionType: 'masuk', clockInTime: d + 'T01:30:00Z' }); // 08:30 WIB
assert.equal(scheduleFor({}, '2026-12-07', shifts, hq).late, '08:10');
assert.equal(scheduleFor({}, '2026-12-08', shifts, hq).late, '09:15');
const lateRow = buildPayroll([{ id: 'k', role: 'employee', fullName: 'K' }], [inAt('2026-12-07'), inAt('2026-12-08')], [], [hq], '2026-12', '2026-12-09')[0];
assert.deepEqual([lateRow.terlambat, lateRow.menitTerlambat], [1, 20]);

// Sisa cuti: menunggu ikut dihitung, ditolak, sakit, dan libur tidak; izin Januari memotong tahun depan
const cuti = (date, status, reason, endDate = date) => ({ userId: 'k', type: 'izin_sakit', sessionType: 'izin_sakit', date, startDate: date, endDate, approvalStatus: status, reason });
const cutiRows = [cuti('2026-12-07', 'approved', '[IZIN] a'), cuti('2026-12-08', 'pending', '[IZIN - SETENGAH HARI (PAGI)] b'), cuti('2026-12-09', 'rejected', '[IZIN] c'), cuti('2026-12-10', 'approved', '[SAKIT] d'), cuti('2026-12-31', 'approved', '[IZIN] e', '2027-01-04')];
const weekend = (d) => [0, 6].includes(new Date(d).getUTCDay());
assert.equal(leaveBalance({ id: 'k' }, cutiRows, 2026, weekend), '9,5/12 hari');
assert.equal(leaveBalance({ id: 'k', leaveQuota: 1 }, cutiRows, 2027, weekend), '0/1 hari');

// Lembur di hari libur dengan pengajuan disetujui: pakai jam pengajuan (3), bukan 3 + 8
const rec = (x) => ({ userId: 'u', approvalStatus: 'approved', date: '2026-12-02', ...x });
const recs = [
  rec({ sessionType: 'masuk', clockInTime: '2026-12-02T01:00:00Z' }),
  rec({ sessionType: 'pulang', clockInTime: '2026-12-02T09:00:00Z' }),
];
const ot = rec({ type: 'izin_sakit', sessionType: 'izin_sakit', startDate: '2026-12-02', reason: '[LEMBUR] 08:00 - 11:00 (3 Jam) | x' });
const hours = (r) => buildPayroll([u], r, shifts, [], '2026-12', '2026-12-08')[0].jamLembur;
assert.equal(hours(recs), 8);
assert.equal(hours([...recs, ot]), 3);
assert.equal(hours([{ ...ot, approvalStatus: 'pending' }]), 0);

// Slip: rumus lengkap, dan jumlah barisnya harus selalu sama dengan gaji diterima
const balanced = (p, a) => {
  const l = payLines(p, a);
  assert.equal(l.incomeTotal - l.cutTotal, p.total, 'pendapatan - potongan = gaji diterima');
  assert.equal(p.base + p.allowance + p.overtime + p.bonus - p.alphaCut - p.lateCut - p.otherCut, p.total, 'sama dengan kolom total di database');
  return l;
};
const rules = { alphaPerDay: 200000, latePerEvent: 25000, overtimePerHour: 30001 };
const att = { jamLembur: 2.5, alpha: 1, terlambat: 2 };
const pay = calcPay(att, { base: 5000000, allowance: 500000 }, rules,
  { adds: [{ label: 'Bonus', amount: 100000 }, { label: 'Uang makan', amount: 50000 }], cuts: [{ label: 'Kasbon', amount: 200000 }, { label: ' ', amount: 100000 }, { label: 'PPh 21', amount: 0 }] });
assert.equal(pay.overtime, 75003);
assert.equal(pay.bonus, 150000);
assert.equal(pay.total, 5000000 + 500000 + 75003 + 150000 - 200000 - 50000 - 300000);
assert.deepEqual(pay.cuts, [{ label: 'Kasbon', amount: 200000 }, { label: 'Potongan lain', amount: 100000 }]);
balanced(pay, att);
// Slip lama tanpa rincian tetap menampilkan bonus dan potongannya
const old = payLines({ ...pay, adds: [], cuts: [] }, att);
assert.deepEqual([old.incomeTotal, old.cutTotal], [5725003, 550000]);

// BPJS: dasar = gaji pokok + tunjangan tetap, angka dihitung tangan
const bpjs = (s) => calcBpjs({ bpjs: DEFAULT_BPJS, allowance: 0, ...s }).map((l) => l.amount);
assert.deepEqual(bpjs({ base: 5000000, allowance: 500000 }), [55000, 110000, 55000]);
// Batas upah: Kesehatan 12 juta, JP 11.086.300, JHT tanpa batas
assert.deepEqual(bpjs({ base: 20000000 }), [120000, 400000, 110863]);
assert.deepEqual(bpjs({ base: 5000000, bpjs: { jht: 2 } }), [100000]);
// Persen bisa diubah dan tertulis di slip
assert.deepEqual(calcBpjs({ base: 5000000, allowance: 0, bpjs: { kes: 0.5 } }), [{ key: 'kes', rate: 0.5, label: 'BPJS Kesehatan 0,5%', amount: 25000 }]);
assert.deepEqual(bpjs({ base: 5000000, bpjs: undefined }), [], 'tidak dipotong sampai ditambahkan');
// Bonus dan lembur tidak mengubah dasar BPJS
const withBpjs = calcPay(att, { base: 5000000, allowance: 500000, bpjs: DEFAULT_BPJS }, rules, { adds: [{ label: 'Bonus', amount: 1000000 }], cuts: [] });
assert.equal(withBpjs.otherCut, 220000);
assert.equal(withBpjs.total, 5500000 + 75003 + 1000000 - 200000 - 50000 - 220000);
balanced(withBpjs, att);
// Banyak kombinasi: angka selalu bulat dan slip selalu seimbang
for (let i = 1; i <= 2000; i++) {
  const row = { jamLembur: (i % 37) / 2, alpha: i % 5, terlambat: i % 7 };
  const p = calcPay(row, { base: i * 7919, allowance: i * 131, bpjs: DEFAULT_BPJS }, rules, { adds: [{ label: 'x', amount: i }], cuts: [{ label: 'y', amount: i * 3 }] });
  balanced(p, row);
  assert.ok([p.total, ...p.cuts.map((c) => c.amount)].every(Number.isInteger));
}

// Hari dalam sebulan: telat dari jadwal, bukan dari catatan; izin beberapa hari; sebelum bergabung; lembur hari libur
{
  const { buildMonthDays, duration } = req(join(out, 'utils/monthDays.js'));
  const rec = (date, session, time, x = {}) => ({ id: date + session, date, sessionType: session, type: 'luring', clockInTime: date + 'T' + time + ':00+07:00', approvalStatus: 'approved', ...x });
  const me = { createdAt: '2026-11-03T00:00:00Z' };
  const office = { workStartTime: '08:00', workEndTime: '17:00', lateDeadline: '08:15' };
  const days = buildMonthDays(me, [
    rec('2026-11-03', 'masuk', '08:00', { reason: 'Terlambat (> 07:00 WIB)' }), rec('2026-11-03', 'pulang', '17:05'),
    rec('2026-11-04', 'masuk', '08:40'), rec('2026-11-04', 'pulang', '17:00'),
    rec('2026-11-05', 'izin_sakit', '07:00', { type: 'izin_sakit', status: 'sakit', startDate: '2026-11-05', endDate: '2026-11-06' }),
    rec('2026-11-07', 'masuk', '09:00'), rec('2026-11-07', 'pulang', '11:00'),
    rec('2026-11-09', 'masuk', '08:00'),
    rec('2026-11-10', 'masuk', '08:00', { approvalStatus: 'rejected' }),
  ], 2026, 10, (d) => scheduleFor(me, d, [], office), '2026-11-11');
  assert.deepEqual(days.slice(0, 12).map((d) => d.status), ['libur', 'belum_bergabung', 'lengkap', 'telat', 'sakit', 'sakit', 'lembur', 'libur', 'satu_sesi', 'absen', 'hari_ini_kosong', 'akan_datang']);
  assert.deepEqual([days[2].worked, days[3].late, days[6].overtime, days.length], [545, 25, 120, 30]);
  assert.deepEqual([85, 60, 5].map(duration), ['1 jam 25 menit', '1 jam', '5 menit']);
}

// Terbilang di slip gaji
assert.deepEqual([0, 11, 115, 1500, 21000, 5072000, 1000000, 100001011, -5000].map(terbilang), ['Nol', 'Sebelas', 'Seratus lima belas', 'Seribu lima ratus', 'Dua puluh satu ribu',
  'Lima juta tujuh puluh dua ribu', 'Satu juta', 'Seratus juta seribu sebelas', 'Minus lima ribu']);

// Warna shift: pilihan admin menang, shift lama mengambil warna bebas di departemennya sendiri
assert.deepEqual(shiftColorMap([{ id: '1', department: 'A' }, { id: '2', department: 'A', color: 'biru' }, { id: '3', department: 'B' }, { id: '4', department: 'A' }]),
  { 1: 'kuning', 2: 'biru', 3: 'biru', 4: 'oranye' });
assert.equal(rupiah(-1250000), '-Rp 1.250.000');

// Periode: minggu Senin sampai Minggu boleh melewati batas bulan, bulan kabisat, dan labelnya
const { weekPeriod, monthPeriod, periodPresets, periodLabel, samePeriod, addMonths } = req(join(out, 'utils/period.js'));
assert.deepEqual(weekPeriod('2026-12-01'), { start: '2026-11-30', end: '2026-12-06' });
assert.deepEqual(weekPeriod('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' });
assert.equal(monthPeriod('2028-02').end, '2028-02-29');
assert.equal(addMonths('2026-12', 1), '2027-01');
assert.equal(periodLabel(monthPeriod('2026-12')), 'Desember 2026');
assert.equal(periodLabel({ start: '2026-12-01', end: '2026-12-05' }), '1 sampai 5 Des 2026');
assert.equal(periodLabel({ start: '2026-11-30', end: '2026-12-06' }), '30 Nov sampai 6 Des 2026');
assert.equal(periodLabel({ start: '2026-12-28', end: '2027-01-03' }), '28 Des 2026 sampai 3 Jan 2027');
assert.deepEqual(periodPresets('2027-01-15')[4].period, monthPeriod('2026-12'));
assert.equal(samePeriod({ start: '2026-12-01', end: '2026-12-01', all: true }, { start: '2026-12-01', end: '2026-12-01' }), false);

// Jam lembur: ketikan ngawur ditolak
const { overtimeHours, officeHoursError } = req(join(out, 'utils/time.js'));
assert.equal(overtimeHours('17:00', '20:00'), 3);
assert.equal(officeHoursError('08:00', '08:30', '17:00'), null);
for (const h of [['08:00', '08:30', '07:00'], ['08:00', '08:30', '08:00'], ['08:00', '07:00', '17:00'], ['08:00', '18:00', '17:00']]) assert.ok(officeHoursError(...h));
assert.equal(overtimeHours('17:00', '17:10'), 0.5);
for (const [s, e] of [['17170000', '20190000'], ['17:00', '17:00'], ['20:00', '17:00'], ['17:00', '25:00'], ['', '']]) assert.equal(overtimeHours(s, e), null);

// Libur nasional di database harus sama dengan di aplikasi
const { INDONESIAN_HOLIDAYS } = req(join(out, 'utils/holidays.js'));
const sql = readFileSync('supabase/migrations/20261203180000_attendance_integrity.sql', 'utf8');
assert.deepEqual([...sql.matchAll(/\('(\d{4}-\d\d-\d\d)'\)/g)].map((m) => m[1]).sort(), Object.keys(INDONESIAN_HOLIDAYS).sort());
console.log('OK');

// Jumlah gaji dalam kata untuk slip berbahasa Inggris
const { inWords } = req(join(out, 'utils/payroll.js'));
assert.deepEqual([0, 15, 100, 21000, 5072000, 1250300].map(inWords), ['Zero', 'Fifteen', 'One hundred', 'Twenty-one thousand', 'Five million seventy-two thousand', 'One million two hundred fifty thousand three hundred']);
