// Jalankan: node --experimental-strip-types --no-warnings scripts/test-staff.mjs
import assert from 'node:assert/strict';
import { deptName, parseStaffList } from '../src/utils/staff.ts';

assert.equal(deptName('none'), 'Tanpa departemen');
assert.equal(deptName(null), 'Tanpa departemen');
assert.equal(deptName(' Teknik '), 'Teknik');
assert.deepEqual(parseStaffList('Budi Pratama\tBudi@x.id\r\n\nSiti, S.E., siti@x.id\nAni;ani@x.id\nTanpa Email\nBudi 2, budi@x.id\nsalah@x.id'), {
  rows: [{ name: 'Budi Pratama', email: 'budi@x.id' }, { name: 'Siti, S.E.', email: 'siti@x.id' }, { name: 'Ani', email: 'ani@x.id' }],
  bad: ['Tanpa Email', 'Budi 2, budi@x.id', 'salah@x.id'],
});
console.log('staff ok');
