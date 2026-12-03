// Tes logika jadwal shift & libur. Jalankan: node scripts/test-shifts.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = mkdtempSync(join(tmpdir(), 'shifts-'));
execSync(`npx tsc src/utils/payroll.ts --ignoreConfig --outDir "${out}" --rootDir src --module commonjs --target es2022 --skipLibCheck --ignoreDeprecations 6.0`, { stdio: 'inherit' });
const req = createRequire(import.meta.url);
const { OFF, shiftIdFor, swapOverrides, weekPattern } = req(join(out, 'utils/shifts.js'));
const { buildPayroll, countLeaveDays, scheduleFor } = req(join(out, 'utils/payroll.js'));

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
console.log('OK');
