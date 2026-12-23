// Tes Back, alamat tab, notifikasi, tampilan memuat, dan penanda offline di Edge/Chrome. Supabase ditiru, tidak menyentuh data asli.
// Jalankan: npx expo export --platform web && node scripts/test-nav.mjs [folder build] [folder screenshot]
import assert from 'node:assert/strict';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [dist = 'dist', shots] = process.argv.slice(2);
const browserPath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.png': 'image/png', '.json': 'application/json' };
const server = createServer((req, res) => {
  const f = join(dist, req.url.split('?')[0]);
  const file = existsSync(f) && statSync(f).isFile() ? f : join(dist, 'index.html');
  res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
  createReadStream(file).pipe(res);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const C = 'c1', now = new Date().toISOString();
const person = (id, role, name) => ({ id, email: id + '@x.id', full_name: name, role, department: 'Ops', company_id: C, created_at: '2026-01-01T00:00:00Z', shift_history: [], companies: { name: 'PT Uji', addons: ['payroll'] } });
const people = { a1: person('a1', 'admin', 'Admin Uji'), e1: person('e1', 'employee', 'Budi Uji') };
const note = (id, kind, title) => ({ id, kind, title, body: 'isi ' + title, url: '/', read_at: null, created_at: now });
const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
// Budi absen 08:30 di tanggal 1-7 (hari kerja), saat batas telat masih 08:10. Hari ini batasnya 09:15.
const lateDay = [1, 2, 3, 4, 5, 6, 7].map((d) => today.slice(0, 8) + '0' + d).find((d) => ![0, 6].includes(new Date(d).getUTCDay()));
const ask = (id, user_id, user_name, status, reason, approval_status) => ({ id, user_id, user_name, company_id: C, date: today, start_date: today, end_date: today, type: 'izin_sakit', session_type: 'izin_sakit', status, reason, approval_status, clock_in_time: now, created_at: new Date(Date.now() - 36e5 * Number(id.slice(1))).toISOString() });
const nextYear = Number(today.slice(0, 4)) + 1;
const janDay = [11, 12, 13].map((d) => `${nextYear}-01-${d}`).find((d) => ![0, 6].includes(new Date(d).getUTCDay()));
const TABLES = {
  attendances: [{ ...ask('q4', 'e1', 'Budi Uji', 'izin', '[IZIN] acara', 'pending'), date: janDay, start_date: janDay, end_date: janDay }, ask('q1', 'e1', 'Budi Uji', 'izin', '[LEMBUR] stok', 'approved'), ask('q2', 'e1', 'Budi Uji', 'sakit', '[SAKIT] demam', 'pending'), ask('q3', 'e2', 'Citra Uji', 'izin', '[IZIN] keluarga', 'pending'), ...[['masuk', 'T01:30:00Z'], ['pulang', 'T10:00:00Z']].map(([session_type, jam]) => ({ id: session_type, user_id: 'e1', user_name: 'Budi Uji', company_id: C, date: lateDay, type: 'luring', session_type, status: 'hadir', approval_status: 'approved', clock_in_time: lateDay + jam, office_name: 'Kantor', created_at: lateDay + jam }))],
  office_settings: [{ id: 'o1', company_id: C, office_name: 'Kantor', latitude: -7.2, longitude: 112.6, radius_meters: 150, work_start_time: '09:00', work_end_time: '18:00', late_deadline: '09:15', updated_at: now,
    companies: { office_hours_history: [{ before: today, offices: [{ id: 'o1', work_start_time: '07:50', work_end_time: '17:00', late_deadline: '08:10' }] }] } }],
};

const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--host-resolver-rules=MAP *.supabase.co 127.0.0.1:9'] });
async function open(me, { width = 390, hash = '', delay = 0, fresh = false } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: 844 });
  const state = { offline: false, delay, fresh };
  page.errors = [];
  // Pustaka peta dari CDN diblokir di tes ini
  page.on('pageerror', (e) => e.message !== 'L is not defined' && page.errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', async (r) => {
    const u = new URL(r.url());
    if (u.hostname === 'localhost' || u.protocol === 'data:' || u.protocol === 'blob:') return r.continue();
    if (!u.hostname.endsWith('supabase.co') || state.offline) return r.abort('internetdisconnected');
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
    if (r.method() === 'OPTIONS') return r.respond({ status: 200, headers: cors });
    const table = u.pathname.split('/').pop();
    let rows = TABLES[table] || [];
    if (table === 'profiles') rows = u.searchParams.get('id') ? [people[me]] : Object.values(people);
    if (table === 'departments') rows = [{ id: 'd1', name: 'Ops', company_id: C }];
    if (state.fresh && table !== 'profiles') rows = [];
    if (state.fresh && table === 'profiles' && !u.searchParams.get('id')) rows = [people.a1];
    if (table === 'notifications') rows = me === 'a1' ? [note('n1', 'leave_new', 'Pengajuan izin baru')] : [note('n2', 'payslip', 'Slip gaji sudah terbit'), note('n3', 'leave_decided', 'Pengajuan lembur disetujui')];
    if (table === 'user') rows = [{ id: me, aud: 'authenticated', email: me + '@x.id' }];
    const one = (r.headers().accept || '').includes('pgrst.object') || table === 'user';
    if (state.delay) await wait(state.delay);
    r.respond({ status: 200, headers: { ...cors, 'Content-Range': '0-0/' + rows.length }, contentType: 'application/json', body: JSON.stringify(one ? rows[0] ?? null : rows) }).catch(() => {});
  });
  await page.evaluateOnNewDocument((id) => {
    // kunci sesi supabase-js: sb-<ref>-auth-token
    const session = JSON.stringify({ access_token: 'x.' + btoa(JSON.stringify({ sub: id, exp: 9999999999 })) + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 9e8, expires_at: 9999999999, user: { id, email: id + '@x.id' } });
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return /^sb-.*-auth-token$/.test(k) ? session : k === 'push-prompt-dismissed' ? '1' : get.call(this, k); };
  }, me);
  await page.goto('about:blank');
  await page.goto(base + (hash && '#' + hash));
  const text = () => page.evaluate(() => document.body.innerText);
  const until = async (s, no) => {
    for (let i = 0; i < 80; i++) { if ((await text()).includes(s) !== !!no) return; await wait(100); }
    throw new Error(`${no ? 'masih ada' : 'tidak muncul'}: "${s}" di ${page.url()}\n${(await text()).slice(0, 500)}`);
  };
  const tap = async (label) => {
    if (label.startsWith('Notifikasi,')) await page.waitForSelector(`[aria-label="${label}"]`, { timeout: 8000 });
    return press(label);
  };
  const press = (label) => page.evaluate((l) => {
    const all = [...document.querySelectorAll('[role=tab],[role=button],button,[tabindex="0"]')].filter((e) => e.offsetParent !== null || e.getClientRects().length);
    const el = all.reverse().find((e) => e.getAttribute('aria-label') === l || e.innerText?.trim() === l) || all.find((e) => e.innerText?.includes(l));
    if (!el) throw new Error('tombol tidak ada: ' + l);
    el.click();
  }, label).then(() => wait(400));
  const back = async () => { await page.evaluate(() => history.back()); await wait(500); };
  const hashNow = () => page.evaluate(() => location.hash);
  const shot = (n) => shots && page.screenshot({ path: join(shots, n + '.png') });
  return { page, state, text, until, tap, back, hashNow, shot, close: () => ctx.close() };
}

const cases = {
  async 'admin HP: alamat, Back, refresh, menu'() {
    const p = await open('a1');
    await p.until('Kehadiran hari ini');
    assert.equal(await p.hashNow(), '#monitoring');
    await p.tap('Karyawan'); await p.until('Akun dan perangkat karyawan');
    await p.tap('Menu'); await p.tap('Gaji'); await p.until('Dihitung dari presensi');
    assert.equal(await p.hashNow(), '#payroll');
    await p.page.reload(); await p.until('Dihitung dari presensi');
    await p.back(); assert.equal(await p.hashNow(), '#employees', 'Back dari Gaji ke Karyawan'); await p.until('Akun dan perangkat karyawan');
    await p.tap('Menu'); await p.until('Log login');
    await p.back(); await p.until('Log login', true); assert.equal(await p.hashNow(), '#employees', 'Back menutup Menu dulu');
    await p.tap('Menu'); await p.tap('Tutup'); await p.until('Log login', true);
    await p.back(); assert.equal(await p.hashNow(), '#monitoring', 'sekali Back setelah Menu ditutup lewat X');
    await p.tap('Buka profil'); await p.until('Info pribadi'); await p.back(); await p.until('Kehadiran hari ini');
    return p;
  },
  async 'notifikasi admin membuka Persetujuan'() {
    const p = await open('a1', { width: 1280 });
    await p.until('Kehadiran hari ini');
    await p.tap('Notifikasi, 1 belum dibaca'); await p.until('Pengajuan izin baru'); await p.shot('notif');
    await p.tap('Pengajuan izin baru'); assert.equal(await p.hashNow(), '#approval');
    await p.back(); assert.equal(await p.hashNow(), '#monitoring');
    return p;
  },
  async 'admin: memuat, bukan pesan kosong'() {
    const p = await open('a1', { delay: 700 });
    await p.until('Memuat data...'); await p.shot('memuat');
    const t = await p.text();
    assert.ok(!t.includes('Belum ada karyawan terdaftar') && !t.includes('Lokasi kantor belum diatur'), t);
    await p.until('Kehadiran hari ini'); await p.until('Memuat data...', true);
    assert.equal(await p.hashNow(), '#monitoring', 'tidak dilempar ke Lokasi kantor');
    return p;
  },
  async 'karyawan: notifikasi, form, profil'() {
    const p = await open('e1');
    await p.until('Anda absen dari mana?');
    await p.tap('Notifikasi, 2 belum dibaca'); await p.tap('Slip gaji sudah terbit');
    assert.equal(await p.hashNow(), '#slip'); await p.until('Belum ada slip gaji'); await p.shot('slip');
    await p.back(); assert.equal(await p.hashNow(), '#presensi');
    await p.tap('Notifikasi, 2 belum dibaca'); await p.tap('Pengajuan lembur disetujui'); await p.until('Buat pengajuan');
    const t = await p.text(); assert.ok(t.indexOf('Sakit, ') > 0 && t.indexOf('Sakit, ') < t.indexOf('Lembur, '), 'yang menunggu di atas walau lebih lama:\n' + t);
    await p.shot('pengajuan');
    await p.tap('Buat pengajuan'); await p.until('Ajukan izin atau cuti'); await p.tap('Lembur'); await p.until('Kirim pengajuan lembur'); await p.shot('form');
    await p.back(); await p.until('Buat pengajuan'); assert.equal(await p.hashNow(), '#izin', 'Back menutup form dulu');
    await p.tap('Kalender'); await p.tap('Profil'); await p.until('Info pribadi');
    await p.back(); await p.until('Info pribadi', true); assert.equal(await p.hashNow(), '#kalender');
    await p.back(); assert.equal(await p.hashNow(), '#izin');
    return p;
  },
  async 'karyawan: pintasan cuti dan slip'() {
    const p = await open('e1');
    await p.until('Sisa cuti 12/12 hari'); await p.page.evaluate(() => document.fonts.ready); await wait(800); await p.shot('beranda');
    await p.tap('Sisa cuti 12/12 hari'); assert.equal(await p.hashNow(), '#izin'); await p.back();
    await p.tap('Slip gaji'); assert.equal(await p.hashNow(), '#slip');
    return p;
  },
  async 'laptop karyawan'() {
    const p = await open('e1', { width: 1280 });
    await p.until('Sisa cuti'); await p.page.evaluate(() => document.fonts.ready); await wait(800); await p.shot('beranda-laptop');
    await p.tap('Sisa cuti 12/12 hari'); await p.tap('Telat'); await p.until('Kirim izin telat'); await p.shot('pengajuan-laptop');
    return p;
  },
  async 'cari nama di Persetujuan'() {
    const p = await open('a1', { hash: 'approval' });
    await p.until('Citra Uji'); await p.until('Budi Uji');
    await p.page.type('[aria-label="Cari nama"]', 'citra'); await p.until('Budi Uji', true); await p.until('Citra Uji'); await p.shot('cari');
    await p.page.type('[aria-label="Cari nama"]', 'x'); await p.until('Tidak ada pengajuan yang cocok');
    await p.tap('Menu'); await p.until('Pengaturan'); await p.shot('menu');
    return p;
  },
  async 'panduan langkah awal PT baru'() {
    const p = await open('a1', { fresh: true });
    await p.until('0 dari 4 langkah selesai'); assert.equal(await p.hashNow(), '#monitoring'); await p.shot('panduan');
    await p.tap('Coba absen'); await p.until('ketuk Absen masuk');
    await p.tap('Isi lokasi kantor'); await p.until('Cari alamat kantor atau'); await p.tap('Isi lokasi kantor');
    await p.until('Kembali ke langkah awal, 4 belum selesai'); assert.equal(await p.hashNow(), '#geofence'); await p.shot('panduan-kantor');
    await p.tap('Kembali ke langkah awal, 4 belum selesai'); await p.until('0 dari 4 langkah selesai');
    p.state.fresh = false; await p.page.reload(); await p.until('Kehadiran hari ini'); await wait(1500);
    assert.ok(!(await p.text()).includes('Langkah awal'), 'panduan hilang setelah semua selesai');
    return p;
  },
  async 'panduan di laptop'() {
    const p = await open('a1', { fresh: true, width: 1280 });
    await p.until('0 dari 4 langkah selesai'); await p.shot('panduan-laptop');
    return p;
  },
  async 'admin melihat sisa cuti'() {
    const p = await open('a1', { hash: 'employees' });
    await p.until('Sisa cuti 12/12 hari'); await p.shot('cuti-karyawan');
    await p.tap('Persetujuan'); await p.until('Sisa cuti 11/12 hari di ' + nextYear); await p.shot('cuti-daftar');
    await p.page.evaluate(() => document.querySelector('[aria-label^="Periksa pengajuan izin Budi Uji"]').click()); await p.until('Izin ini sudah dikurangi'); await p.shot('cuti-periksa');
    return p;
  },
  async 'alamat yang bukan haknya diabaikan'() {
    const p = await open('e1', { hash: 'approval' });
    await p.until('Anda absen dari mana?'); assert.equal(await p.hashNow(), '#presensi');
    await p.page.evaluate(() => { location.hash = '#payroll'; }); await wait(400); assert.equal(await p.hashNow(), '#presensi');
    await p.page.evaluate(() => { location.hash = '#kalender'; }); await p.until('Cetak bulan ini');
    return p;
  },
  async 'jam kantor diubah: telat di tanggal lama tetap'() {
    if (lateDay >= today) { console.log('SKIP  awal bulan, belum ada tanggal lama'); return open('a1'); }
    const p = await open('a1', { width: 1280, hash: 'employees' });
    await p.until('Budi Uji'); await p.tap('Riwayat absen Budi Uji'); await p.until('1\nTelat'); await p.shot('riwayat');
    return p;
  },
  async 'offline lalu tersambung lagi'() {
    const p = await open('a1');
    await p.until('Budi Uji');
    p.state.offline = true; await p.page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await p.until('Tidak ada koneksi'); await p.shot('offline');
    await wait(11000); // melewati muat ulang berkala: data tidak boleh hilang
    const t = await p.text(); assert.ok(t.includes('Budi Uji') && !t.includes('Memuat data...') && !t.includes('Lokasi kantor belum diatur'), t);
    p.state.offline = false; await p.until('Tidak ada koneksi', true);
    p.state.offline = true; await p.page.reload(); await p.until('Tidak ada koneksi');
    assert.ok(!(await p.text()).includes('Masuk untuk absen'), 'tidak diminta login ulang');
    p.state.offline = false; await p.until('Kehadiran hari ini');
    return p;
  },
};
let failed = 0;
await Promise.all(Object.entries(cases).map(async ([name, run]) => {
  try {
    const p = await run();
    assert.deepEqual(p.page.errors, []);
    await p.close();
    console.log('PASS ', name);
  } catch (e) { failed++; console.log('FAIL ', name, '\n', e.message); }
}));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
