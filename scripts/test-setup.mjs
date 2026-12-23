// Jalankan: node --experimental-strip-types --no-warnings scripts/test-setup.mjs
import assert from 'node:assert/strict';
import { setupDone } from '../src/utils/setup.ts';

const none = { department: false, attendance: false };
const admin = { role: 'admin', email: 'a@pt.id' };
assert.deepEqual(setupDone(none, [admin], []), { office: false, department: false, employee: false, attendance: false });
// Trial berisi data contoh: tetap dianggap belum dikerjakan
const sample = setupDone(none, [admin, { role: 'employee', email: 'andi@abc123.sandbox.test' }], [{ latitude: -7.2575, longitude: 112.7521 }]);
assert.deepEqual([sample.office, sample.employee], [false, false]);
const real = setupDone({ department: true, attendance: true }, [admin, { role: 'employee', email: 'budi@pt.id' }], [{ latitude: -7.3, longitude: 112.7521 }]);
assert.ok(Object.values(real).every(Boolean));
console.log('setup ok');
