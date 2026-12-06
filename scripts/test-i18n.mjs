// Jalankan: node --experimental-strip-types --no-warnings scripts/test-i18n.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTranslator } from '../src/i18n/translate.ts';

const en = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'));
const t = makeTranslator(en);
const marks = (s) => [...new Set(s.match(/\{\d\}/g))].sort().join();

for (const [k, v] of Object.entries(en)) {
  assert.ok(v, `terjemahan kosong: ${k}`);
  assert.equal(marks(v), marks(k), `penanda berbeda: ${k}`);
}
for (const [from, to] of [
  ['Jumat, 4 Desember 2026', 'Friday, 4 December 2026'],
  ['30 Nov sampai 6 Des 2026', '30 Nov to 6 Dec 2026'],
  ['1 karyawan', '1 employee'],
  ['7 dari 13 karyawan sudah hadir (54%).', '7 of 13 employees are present (54%).'],
  ['telat 5 menit', 'late 5 minutes'],
  // Nama orang, kantor, dan catatan karyawan tidak boleh berubah
  ['Dewi Lestari', 'Dewi Lestari'],
  ['Kantor Utama, Jl. Benowo 3 (belakang', 'Kantor Utama, Jl. Benowo 3 (belakang'],
  ['Meeting dengan klien di Jakarta', 'Meeting dengan klien di Jakarta'],
]) assert.equal(t(from), to);
console.log('i18n ok');
