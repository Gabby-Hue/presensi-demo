// Jalankan `SALES_KEY=xxx node server.js`, lalu `SALES_KEY=xxx node test.js`.
require('./env');
const assert = require('assert');
const { createClient } = require('@supabase/supabase-js');
const pool = require('./db');
const BASE = process.env.SANDBOX_URL || 'http://localhost:3003';
const DEVICE = 'TESTDEVICE123456';
const client = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });

async function call(path, body, method = body ? 'POST' : 'GET', sales = true) {
  const r = await fetch(BASE + path, {
    method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(sales && { 'X-Sales-Key': process.env.SALES_KEY }) },
  });
  return { status: r.status, data: await r.json() };
}
const count = async (db, table) => (await db.from(table).select('*', { count: 'exact', head: true })).count || 0;

(async () => {
  assert.equal((await call('/sales/api/sandboxes', null, 'GET', false)).status, 401);
  const make = async (n) => (await call('/sales/api/sandboxes', { clientName: 'Uji', whatsapp: '6281234567890', companyName: `PT Uji ${n} ${Date.now()}`, days: 14, planCode: 'starter' })).data;
  const a = await make('A');
  const b = await make('B');
  const enter = (s, key, as) => call(`/s/${s.slug}/enter`, { key, as, deviceId: DEVICE });
  const login = async (s, as) => {
    const r = await enter(s, s.key, as);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const db = client();
    await db.auth.setSession(r.data.session);
    return db;
  };
  assert.equal((await enter(a, 'SBX-AAAA-AA')).status, 401);
  assert.equal((await enter(b, a.key)).status, 401, 'kunci sandbox lain ditolak');
  const admin = await login(a);
  const employee = await login(a, 'employee');

  const profiles = (await admin.from('profiles').select('email')).data;
  assert.equal(profiles.length, 13);
  assert(profiles.every((p) => p.email.includes(a.slug)), 'hanya akun sandbox sendiri');
  assert.equal(await count(admin, 'companies'), 1);
  assert(await count(admin, 'attendances') > 200);
  assert.equal(await count(employee, 'profiles'), 1);

  const stranger = client();
  const s = await stranger.auth.signUp({ email: `liar${Date.now()}@example.com`, password: 'rahasia123' });
  if (s.data.session) {
    assert.equal(await count(stranger, 'companies'), 0);
    assert((await stranger.from('activities').insert({ user_id: s.data.user.id, user_name: 'x', project_code: 'X', activity_date: '2026-01-01', start_time: '08:00', end_time: '09:00', description: 'x' })).error, 'pendaftar liar tidak boleh menulis');
  }

  const id = (await call('/sales/api/sandboxes')).data.sandboxes.find((x) => x.slug === a.slug).id;
  await call(`/sales/api/sandboxes/${id}/lock`, {});
  assert.equal(await count(admin, 'profiles'), 0, 'terkunci di database');
  assert.equal(await count(admin, 'attendances'), 0);
  assert.equal((await admin.rpc('company_colleagues')).data?.length || 0, 0);
  assert.equal((await enter(a, a.key)).status, 403);
  const renewed = (await call(`/sales/api/sandboxes/${id}/renew`, {})).data;
  assert.equal((await enter(a, a.key)).status, 401, 'kunci lama mati');
  assert.equal(await count(await login(renewed), 'profiles'), 13, 'data tetap ada');

  // bersihkan data uji lewat jalur hapus otomatis
  await pool.query("UPDATE private.sandboxes SET delete_after='2000-01-01' WHERE client_name='Uji'");
  if (s.data.user) await pool.query('DELETE FROM auth.users WHERE id=$1', [s.data.user.id]);
  console.log('OK: semua tes sandbox lolos');
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
