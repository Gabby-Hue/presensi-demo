// Panel sales + gerbang kunci + web app sandbox: node server.js
require('./env');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { createClient } = require('@supabase/supabase-js');
const pool = require('./db');
const seed = require('./seed');

const MAX_DAYS = 60;
const validDays = (v) => (Number.isInteger(Number(v)) && v >= 1 && v <= MAX_DAYS ? Number(v) : null);
const KEEP_DAYS = 21; // disimpan setelah terkunci, lalu dihapus (hari ke-28)
const PORT = Number(process.env.PORT || 3003);
const SALES_KEY = process.env.SALES_KEY || crypto.randomBytes(9).toString('hex');
const PAGES = path.join(__dirname, 'public');
const WEB = path.join(__dirname, '..', 'dist-sandbox');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rand = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const page = (name) => (req, res) => res.sendFile(path.join(PAGES, name));
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error('[Sandbox]', e);
  res.status(500).json({ error: 'Terjadi kesalahan di server sandbox.' });
});

// shortcut: hitungan di memori per proses, pindahkan ke tabel kalau dijalankan lebih dari satu proses
const hits = new Map();
function limited(id, max = 8, windowMs = 60000) {
  const now = Date.now();
  const list = (hits.get(id) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(id, list);
  return list.length > max;
}

async function issueKey(id, days) {
  const key = `SBX-${rand(4)}-${rand(2)}`;
  await q(
    `UPDATE private.sandboxes SET key_hash=$1, days=$2, active_until=now() + make_interval(days => $2),
       delete_after=now() + make_interval(days => $3) WHERE id=$4`,
    [await bcrypt.hash(key, 10), days, days + KEEP_DAYS, id]
  );
  return key;
}

/** Data klien untuk dipindah ke production (format presensipro-trial-1). Akun contoh dan absennya tidak ikut. */
async function exportData(id) {
  const [s] = await q('SELECT company_id, slug FROM private.sandboxes WHERE id=$1', [id]);
  if (!s) return null;
  const c = s.company_id;
  const admin = `admin@${s.slug}.sandbox.test`;
  const users = await q(
    `SELECT p.id, p.email, to_jsonb(p) AS profile, u.encrypted_password AS password_hash
     FROM public.profiles p JOIN auth.users u ON u.id = p.id
     WHERE p.company_id=$1 AND (p.email=$2 OR p.email NOT LIKE $3)`, [c, admin, `%@${s.slug}.sandbox.test`]);
  const ids = users.map((u) => u.id);
  const rows = async (t, byUser) => (await q(
    `SELECT to_jsonb(x) AS r FROM public.${t} x WHERE company_id=$1${byUser ? ' AND user_id = ANY($2)' : ''}`,
    byUser ? [c, ids] : [c])).map((x) => x.r);
  return {
    format: 'presensipro-trial-1',
    exportedAt: new Date().toISOString(),
    company: (await q('SELECT to_jsonb(c) AS r FROM public.companies c WHERE id=$1', [c]))[0].r,
    adminId: users.find((u) => u.email === admin)?.id,
    departments: await rows('departments'),
    shifts: await rows('shifts'),
    offices: await rows('office_settings'),
    users,
    attendances: await rows('attendances', true),
    activities: await rows('activities', true),
  };
}

/** Hapus total satu PT beserta akunnya. Dipakai cleanup dan tes. */
async function purge(companyId) {
  const users = 'SELECT id FROM public.profiles WHERE company_id=$1';
  for (const t of ['attendances', 'activities', 'audit_logs']) {
    await q(`DELETE FROM public.${t} WHERE company_id=$1 OR user_id IN (${users})`, [companyId]);
  }
  await q(`DELETE FROM auth.users WHERE id IN (${users})`, [companyId]);
  await q('DELETE FROM public.companies WHERE id=$1', [companyId]);
}

async function cleanup() {
  for (const s of await q('SELECT company_id FROM private.sandboxes WHERE delete_after < now()')) await purge(s.company_id);
}

const app = express();
app.use(express.json());

const sales = (req, res, next) => {
  const given = Buffer.from(String(req.headers['x-sales-key'] || ''));
  const want = Buffer.from(SALES_KEY);
  if (given.length === want.length && crypto.timingSafeEqual(given, want)) return next();
  if (limited('sales:' + req.ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Tunggu sebentar.' });
  res.status(401).json({ error: 'Kunci sales salah.' });
};

app.get('/sales', page('sales.html'));
app.get('/sales/api/sandboxes', sales, wrap(async (req, res) => {
  res.json({
    sandboxes: await q(
      `SELECT s.id, s.slug, s.client_name AS "clientName", s.whatsapp, c.name AS "companyName", s.days, c.plan_code AS "planCode", c.addons,
         (SELECT count(*)::int FROM public.profiles p WHERE p.company_id = c.id AND p.role = 'employee') AS users,
         s.active_until AS "activeUntil", s.delete_after AS "deleteAfter", s.last_opened_at AS "lastOpenedAt",
         s.active_until > now() AS active
       FROM private.sandboxes s JOIN public.companies c ON c.id=s.company_id ORDER BY s.id DESC`),
    plans: await q('SELECT code, name FROM public.plans ORDER BY sort'),
    maxDays: MAX_DAYS,
  });
}));
app.post('/sales/api/sandboxes', sales, wrap(async (req, res) => {
  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const client = clean(req.body?.clientName, 100);
  const wa = clean(req.body?.whatsapp, 30);
  const company = clean(req.body?.companyName, 200);
  if (!client || !company || !/^\+?[0-9 -]{8,16}$/.test(wa)) {
    return res.status(400).json({ error: 'Isi nama klien, nama PT, dan nomor WhatsApp yang benar.' });
  }
  const days = validDays(req.body?.days);
  if (!days) return res.status(400).json({ error: `Durasi trial 1 sampai ${MAX_DAYS} hari.` });
  const planCode = String(req.body?.planCode || '');
  if (!(await q('SELECT 1 FROM public.plans WHERE code=$1', [planCode])).length) return res.status(400).json({ error: 'Pilih paket.' });
  const addons = req.body?.payroll ? ['payroll'] : [];
  const slug = rand(6).toLowerCase();
  const db = await pool.connect();
  let id;
  try {
    await db.query('BEGIN');
    const companyId = (await db.query('INSERT INTO public.companies (name, plan_code, addons) VALUES ($1,$2,$3) RETURNING id', [company, planCode, addons])).rows[0].id;
    await seed(db, companyId, slug);
    id = (await db.query(
      `INSERT INTO private.sandboxes (company_id, slug, client_name, whatsapp, key_hash, active_until, delete_after)
       VALUES ($1,$2,$3,$4,'',now(),now()) RETURNING id`, [companyId, slug, client, wa])).rows[0].id;
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    if (e.code === '23505') return res.status(409).json({ error: 'Nama PT itu sudah punya sandbox.' });
    throw e;
  } finally {
    db.release();
  }
  res.status(201).json({ slug, days, key: await issueKey(id, days) });
}));
app.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : res.status(404).json({ error: 'Sandbox tidak ditemukan.' })));
app.post('/sales/api/sandboxes/:id/renew', sales, wrap(async (req, res) => {
  const [s] = await q('SELECT slug, days FROM private.sandboxes WHERE id=$1', [req.params.id]);
  if (!s) return res.status(404).json({ error: 'Sandbox tidak ditemukan.' });
  const days = req.body?.days == null ? s.days : validDays(req.body.days);
  if (!days) return res.status(400).json({ error: `Durasi trial 1 sampai ${MAX_DAYS} hari.` });
  res.json({ slug: s.slug, days, key: await issueKey(req.params.id, days) });
}));
app.get('/sales/api/sandboxes/:id/export', sales, wrap(async (req, res) => {
  const data = await exportData(req.params.id);
  if (!data) return res.status(404).json({ error: 'Sandbox tidak ditemukan.' });
  res.attachment(`trial-${data.company.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`).json(data);
}));
app.post('/sales/api/sandboxes/:id/lock', sales, wrap(async (req, res) => {
  await q(`UPDATE private.sandboxes SET key_hash='', active_until=now(), delete_after=now() + make_interval(days => $2) WHERE id=$1`,
    [req.params.id, KEEP_DAYS]);
  res.json({ ok: true });
}));

app.get('/s/:slug', page('gate.html'));
app.get('/s/:slug/info', wrap(async (req, res) => {
  const [s] = await q(
    'SELECT c.name, s.active_until > now() AS active FROM private.sandboxes s JOIN public.companies c ON c.id=s.company_id WHERE s.slug=$1',
    [req.params.slug]);
  if (!s) return res.status(404).json({ error: 'Sandbox tidak ditemukan.' });
  res.json({ companyName: s.name, active: s.active });
}));
app.post('/s/:slug/enter', wrap(async (req, res) => {
  if (limited(`key:${req.params.slug}:${req.ip}`)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Tunggu 1 menit.' });
  const [s] = await q('SELECT *, active_until > now() AS active FROM private.sandboxes WHERE slug=$1', [req.params.slug]);
  if (!s) return res.status(404).json({ error: 'Sandbox tidak ditemukan.' });
  if (!s.active) return res.status(403).json({ error: 'Masa sandbox sudah habis. Hubungi WA kantor untuk perpanjang.' });
  if (!(await bcrypt.compare(String(req.body?.key || '').trim().toUpperCase(), s.key_hash))) {
    return res.status(401).json({ error: 'Kunci akses salah.' });
  }
  const asEmployee = req.body?.as === 'employee';
  const email = asEmployee ? `andi@${s.slug}.sandbox.test` : `admin@${s.slug}.sandbox.test`;
  const password = crypto.randomBytes(24).toString('base64url'); // sekali pakai, tidak pernah dikirim ke klien
  const [user] = await q(
    `UPDATE auth.users SET encrypted_password=extensions.crypt($1, extensions.gen_salt('bf')) WHERE email=$2 RETURNING id`,
    [password, email]);
  if (!user) return res.status(404).json({ error: 'Akun sandbox sudah dihapus.' });
  if (asEmployee) {
    const deviceId = String(req.body?.deviceId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 64);
    if (deviceId.length < 8) return res.status(400).json({ error: 'Perangkat tidak dikenali.' });
    await q("UPDATE public.profiles SET device_id=$1, device_model='Browser sandbox' WHERE id=$2", [deviceId, user.id]);
  }
  const auth = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await auth.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await q('UPDATE private.sandboxes SET last_opened_at=now() WHERE id=$1', [s.id]);
  res.json({ storageKey: `sb-${new URL(process.env.SUPABASE_URL).hostname.split('.')[0]}-auth-token`, session: data.session });
}));

if (fs.existsSync(path.join(WEB, 'index.html'))) app.use(express.static(WEB));

cleanup().catch((e) => console.error('[Sandbox]', e.message));
setInterval(() => cleanup().catch((e) => console.error('[Sandbox]', e.message)), 3600e3).unref();
app.listen(PORT, () => console.log(`Panel sales: http://localhost:${PORT}/sales   kunci sales: ${SALES_KEY}`));
module.exports = { purge, exportData };
