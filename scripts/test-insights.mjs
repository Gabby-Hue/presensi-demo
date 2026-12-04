// Tes hitungan grafik. Jalankan: node scripts/test-insights.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = mkdtempSync(join(tmpdir(), 'insights-'));
execSync(`npx tsc src/utils/insights.ts --ignoreConfig --outDir "${out}" --rootDir src --module commonjs --target es2022 --skipLibCheck --ignoreDeprecations 6.0`, { stdio: 'inherit' });
const { foldParts, monthStart, sumByMonth } = createRequire(import.meta.url)(join(out, 'utils/insights.js'));

assert.equal(monthStart('2026-12-04', 5), '2026-07-01');
assert.equal(monthStart('2026-01-31', 2), '2025-11-01');

const d = (date, tepat, telat = 0, izin = 0, alpha = 0) => ({ date, tepat, telat, izin, alpha });
assert.deepEqual(sumByMonth([d('2026-09-30', 0), d('2026-10-01', 2, 1), d('2026-10-02', 3, 0, 1), d('2026-11-01', 0)]), [
  { month: '2026-10', tepat: 5, telat: 1, izin: 1, alpha: 0 },
  { month: '2026-11', tepat: 0, telat: 0, izin: 0, alpha: 0 },
]);
assert.equal(sumByMonth([d('2026-10-01', 0), d('2026-11-01', 0)]).length, 1);
assert.deepEqual(sumByMonth([]), []);

const items = [5, 4, 3, 2].map((value, i) => ({ key: 'k' + i, label: 'L' + i, value }));
assert.deepEqual(foldParts(items, ['a', 'b'], 'x').map((p) => [p.label, p.value, p.color]), [['L0', 5, 'a'], ['L1', 4, 'b'], ['Lainnya (2)', 5, 'x']]);
assert.equal(foldParts(items, ['a', 'b', 'c', 'd'], 'x').length, 4);
console.log('insights ok');
