// Tes posisi cap di garis hari kerja. Jalankan: node scripts/test-rail.mjs
import assert from 'node:assert/strict';
import { clockWIB, railPos, zoneName } from '../src/utils/rail.ts';

assert.equal(railPos('08:00', '08:00', '17:00'), 0);
assert.equal(railPos('12:30', '08:00', '17:00'), 0.5);
assert.equal(railPos('07:40', '08:00', '17:00'), 0); // datang lebih awal
assert.equal(railPos('18:10', '08:00', '17:00'), 1); // pulang lebih lambat
assert.equal(railPos('02:00', '22:00', '06:00'), 0.5); // shift malam
assert.equal(clockWIB('2026-12-03T23:30:00Z'), '06:30');
assert.equal(zoneName(-420), 'WIB');
assert.equal(zoneName(-480), 'WITA');
assert.equal(zoneName(0), '');
console.log('rail ok');
