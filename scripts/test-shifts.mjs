// Tes logika jadwal shift & libur. Jalankan: node scripts/test-shifts.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = mkdtempSync(join(tmpdir(), 'shifts-'));
execSync(`npx tsc src/utils/payroll.ts src/utils/period.ts --ignoreConfig --outDir "${out}" --rootDir src --module commonjs --target es2022 --skipLibCheck --ignoreDeprecations 6.0`, { stdio: 'inherit' });
const req = createRequire(import.meta.url);
const { OFF, shiftIdFor, swapOverrides, weekPattern } = req(join(out, 'utils/shifts.js'));
const { buildPayroll, calcPay, rupiah, countLeaveDays, scheduleFor } = req(join(out, 'utils/payroll.js'));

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

const pay = calcPay({ jamLembur: 2.5, alpha: 1, terlambat: 2 }, { base: 5000000, allowance: 500000 },
  { alphaPerDay: 200000, latePerEvent: 25000, overtimePerHour: 30001 }, { bonus: 100000, otherCut: 300000 });
assert.equal(pay.overtime, 75003);
assert.equal(pay.total, 5000000 + 500000 + 75003 + 100000 - 200000 - 50000 - 300000);
assert.equal(rupiah(-1250000), '-Rp 1.250.000');

// Minggu Senin-Minggu dipotong di batas bulan, tanpa celah atau dobel
const { weeksOf, periodAt, periodLabel, isPeriodValid, addMonths } = req(join(out, 'utils/period.js'));
assert.deepEqual(weeksOf('2026-12').map((w) => w.start.slice(8) + '-' + w.end.slice(8)), ['01-06', '07-13', '14-20', '21-27', '28-31']);
assert.deepEqual(weeksOf('2026-02').map((w) => w.start.slice(8) + '-' + w.end.slice(8)), ['01-01', '02-08', '09-15', '16-22', '23-28']);
assert.equal(periodLabel(periodAt('week', '2026-12-09')), 'Minggu ke-2 Desember 2026 (7 Des 2026 - 13 Des 2026)');
assert.equal(periodAt('month', '2028-02-10').end, '2028-02-29');
assert.equal(addMonths('2026-12', 1), '2027-01');
assert.equal(isPeriodValid({ mode: 'range', start: '2026-12-05', end: '2026-12-01' }), false);
assert.equal(isPeriodValid({ mode: 'day', start: '2026-02-30', end: '2026-02-30' }), false);

// Jam lembur: ketikan ngawur ditolak
const { overtimeHours } = req(join(out, 'utils/time.js'));
assert.equal(overtimeHours('17:00', '20:00'), 3);
assert.equal(overtimeHours('17:00', '17:10'), 0.5);
for (const [s, e] of [['17170000', '20190000'], ['17:00', '17:00'], ['20:00', '17:00'], ['17:00', '25:00'], ['', '']]) assert.equal(overtimeHours(s, e), null);

// Libur nasional di database harus sama dengan di aplikasi
const { INDONESIAN_HOLIDAYS } = req(join(out, 'utils/holidays.js'));
const sql = readFileSync('supabase/migrations/20261203180000_attendance_integrity.sql', 'utf8');
assert.deepEqual([...sql.matchAll(/\('(\d{4}-\d\d-\d\d)'\)/g)].map((m) => m[1]).sort(), Object.keys(INDONESIAN_HOLIDAYS).sort());
console.log('OK');
