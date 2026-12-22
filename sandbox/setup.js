// Pasang skema ke project sandbox yang masih kosong: node setup.js
const fs = require('fs');
const path = require('path');
const pool = require('./db');

(async () => {
  const c = await pool.connect();
  const { rows } = await c.query("SELECT to_regclass('public.profiles') AS t");
  const dir = path.join(__dirname, '..', 'supabase', 'migrations');
  const files = rows[0].t ? [] : fs.readdirSync(dir).sort().map((f) => path.join(dir, f));
  files.push(path.join(__dirname, 'sandbox.sql'));
  // Satu transaksi: gagal di tengah tidak meninggalkan skema setengah jadi.
  try {
    await c.query('BEGIN');
    for (const f of files) {
      console.log(path.basename(f));
      await c.query(fs.readFileSync(f, 'utf8'));
    }
    await c.query('COMMIT');
    console.log('Selesai.');
  } catch (e) {
    await c.query('ROLLBACK');
    console.error('GAGAL:', e.message);
    process.exitCode = 1;
  } finally {
    c.release();
    await pool.end();
  }
})();
