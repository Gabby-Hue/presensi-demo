// E2E RLS test terhadap Supabase live. Membuat data ZZTEST lalu mencetak id untuk dibersihkan.
// Jalankan: node scripts/e2e-rls.mjs (dari root repo). Setelahnya hapus data zz.*@test.local dan PT "ZZTEST %".
import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const mk = () => createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const stamp = Date.now();
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + extra : ''}`); };

async function login(email, password) {
  const c = mk();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}
// Sama seperti app: signUp di client terpisah, lalu admin upsert profil.
async function createAccount(adminClient, { email, name, role, companyId }) {
  const { data, error } = await mk().auth.signUp({ email, password: 'awal123', options: { data: { full_name: name, role } } });
  if (error) throw new Error(`signUp ${email}: ${error.message}`);
  const { error: pe } = await adminClient.from('profiles').upsert({ id: data.user.id, email, full_name: name, role, department: 'General', company_id: companyId });
  return { id: data.user.id, email, err: pe?.message };
}

const sup = await login('admin@admin.com', '123456');
const ids = { companies: [], users: [] };
try {
  const { data: cA } = await sup.from('companies').insert({ name: `ZZTEST A ${stamp}` }).select().single();
  const { data: cB } = await sup.from('companies').insert({ name: `ZZTEST B ${stamp}` }).select().single();
  ids.companies.push(cA.id, cB.id);
  check('superadmin buat 2 PT', !!cA && !!cB);

  const adminA = await createAccount(sup, { email: `zz.admina.${stamp}@test.local`, name: `ZZ Admin A ${stamp}`, role: 'admin', companyId: cA.id });
  const adminB = await createAccount(sup, { email: `zz.adminb.${stamp}@test.local`, name: `ZZ Admin B ${stamp}`, role: 'admin', companyId: cB.id });
  ids.users.push(adminA.id, adminB.id);
  check('superadmin buat admin PT', !adminA.err && !adminB.err, adminA.err || adminB.err);

  const sA = await login(adminA.email, 'awal123');
  const empA = await createAccount(sA, { email: `zz.empa.${stamp}@test.local`, name: `ZZ Emp A ${stamp}`, role: 'employee', companyId: cA.id });
  ids.users.push(empA.id);
  check('admin A buat karyawan di PT A', !empA.err, empA.err);

  const empX = await createAccount(sA, { email: `zz.empx.${stamp}@test.local`, name: `ZZ Emp X ${stamp}`, role: 'employee', companyId: cB.id });
  ids.users.push(empX.id);
  check('admin A TIDAK bisa buat karyawan di PT B', !!empX.err, empX.err);

  const sB = await login(adminB.email, 'awal123');
  const empB = await createAccount(sB, { email: `zz.empb.${stamp}@test.local`, name: `ZZ Emp B ${stamp}`, role: 'employee', companyId: cB.id });
  ids.users.push(empB.id);

  const sup2 = await createAccount(sA, { email: `zz.sup.${stamp}@test.local`, name: `ZZ Sup ${stamp}`, role: 'superadmin', companyId: cA.id });
  ids.users.push(sup2.id);
  check('admin A TIDAK bisa buat superadmin', !!sup2.err, sup2.err);

  // Isolasi baca
  const { data: compsA } = await sA.from('companies').select('id');
  check('admin A hanya lihat 1 PT', compsA.length === 1 && compsA[0].id === cA.id, `${compsA.length} PT`);
  const { data: profA } = await sA.from('profiles').select('id, company_id');
  check('admin A tidak lihat profil PT B', profA.every((p) => p.company_id === cA.id), `${profA.length} profil`);

  // Login pakai username (RPC)
  const anon = mk();
  const { data: mail } = await anon.rpc('login_email_for', { identifier: `ZZ Emp A ${stamp}` });
  check('login pakai nama -> email (RPC)', mail === empA.email, mail);
  const { data: wild } = await anon.rpc('login_email_for', { identifier: '%' });
  check('login_email_for(%) tidak membocorkan email', !wild, wild);
  const { data: anonProf } = await anon.from('profiles').select('id');
  check('anon tidak bisa baca profiles', (anonProf || []).length === 0, `${(anonProf || []).length} baris`);

  // Karyawan
  const eA = await login(empA.email, 'awal123');
  const day = (n) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10); // WIB
  const today = day(0);
  const att = { user_name: 'ZZ', user_email: empA.email, type: 'luring', session_type: 'masuk', status: 'hadir', date: today };
  const { error: ae } = await eA.from('attendances').insert({ ...att, user_id: empA.id, company_id: cA.id });
  check('karyawan A absen masuk', !ae, ae?.message);
  const { error: ae2 } = await eA.from('attendances').insert({ ...att, session_type: 'pulang', user_id: empB.id, company_id: cB.id });
  check('karyawan A TIDAK bisa absen atas nama karyawan B', !!ae2, ae2?.message);
  const { error: esc } = await eA.from('profiles').update({ role: 'admin' }).eq('id', empA.id);
  check('karyawan A TIDAK bisa jadi admin', !!esc, esc?.message);
  const { error: ph } = await eA.from('profiles').update({ phone_number: '0800' }).eq('id', empA.id);
  check('karyawan A ubah nomor HP sendiri', !ph, ph?.message);
  const { data: attB } = await (await login(empB.email, 'awal123')).from('attendances').select('id').eq('company_id', cA.id);
  check('karyawan B tidak lihat absen PT A', attB.length === 0, `${attB.length} baris`);
  const { data: seeA } = await sA.from('attendances').select('id').eq('user_id', empA.id);
  check('admin A lihat absen karyawan A', seeA.length === 1, `${seeA.length} baris`);

  // Integritas data gaji
  const mine = { ...att, user_id: empA.id, company_id: cA.id };
  const req = { ...mine, type: 'izin_sakit', session_type: 'izin_sakit', status: 'izin', approval_status: 'pending' };
  const tryIns = async (row) => (await eA.from('attendances').insert(row)).error?.message;
  const denied = async (name, p) => { const m = await p; check('karyawan TIDAK bisa ' + name, !!m, m); };
  const allowed = async (name, p) => { const m = await p; check('karyawan bisa ' + name, !m, m); };
  await denied('absen tanggal lampau', tryIns({ ...mine, date: day(-20) }));
  await denied('absen kemarin tanpa shift malam', tryIns({ ...mine, date: day(-1) }));
  await denied('absen tanggal besok', tryIns({ ...mine, date: day(1) }));
  await allowed('absen pulang', tryIns({ ...mine, session_type: 'pulang', clock_in_time: '2020-01-01T00:00:00Z' }));
  const { data: out } = await eA.from('attendances').select('clock_in_time').eq('user_id', empA.id).eq('session_type', 'pulang').single();
  check('jam absen memakai jam server', Math.abs(Date.parse(out.clock_in_time) - Date.now()) < 120e3, out.clock_in_time);
  for (const col of [{ created_at: new Date().toISOString() }, { work_minutes: 60 }, { department: 'X' }, { full_name: 'X' }, { leave_quota: 99 }])
    await denied('ubah ' + Object.keys(col)[0], eA.from('profiles').update(col).eq('id', empA.id).then((x) => x.error?.message));
  const ot = (t) => tryIns({ ...req, start_date: today, end_date: today, reason: '[LEMBUR] ' + t + ' | x' });
  await denied('lembur jam ngawur', ot('17170000 - 20190000 (3020000 Jam)'));
  await denied('lembur jumlah jam palsu', ot('17:00 - 18:00 (9 Jam)'));
  await denied('lembur 24 jam', ot('00:00 - 23:59 (24 Jam)'));
  await allowed('lembur wajar', ot('17:00 - 19:30 (2.5 Jam)'));
  const leave = (a, b, reason = '[IZIN] x', status = 'izin') => tryIns({ ...req, status, start_date: a, end_date: b, reason });
  await denied('izin melebihi kuota', leave(day(10), day(55)));
  await denied('izin setengah hari untuk banyak tanggal', leave(day(10), day(14), '[IZIN - SETENGAH HARI (PAGI)] x'));
  await allowed('izin sakit panjang (tanpa kuota)', leave(day(10), day(55), '[SAKIT] x', 'sakit'));
  await allowed('izin dalam kuota', leave(day(60), day(66)));
  const seed = async (a, b) => (await sA.from('attendances').insert({ ...req, approval_status: 'approved', start_date: a, end_date: b, reason: '[IZIN] x' }).select('id').single()).data.id;
  const del = (id) => eA.from('attendances').delete().eq('id', id).then((x) => x.error?.message);
  const past = await seed(day(-5), day(-4)), running = await seed(day(-2), day(3)), future = await seed(day(70), day(70));
  await denied('hapus izin yang sudah dijalani', del(past));
  await denied('hapus izin yang sedang berjalan', del(running));
  const cut = (d) => eA.from('attendances').update({ end_date: d }).eq('id', running).then((x) => x.error?.message);
  await denied('memperpanjang izin', cut(day(9)));
  await denied('memotong izin mundur ke hari yang sudah lewat', cut(day(-2)));
  await allowed('mengakhiri izin lebih awal', cut(day(-1)));
  await allowed('membatalkan izin yang belum mulai', del(future));

  // Data rekan, koordinat, audit trail
  const { data: seen } = await eA.from('profiles').select('id');
  check('karyawan hanya lihat profilnya sendiri', seen.length === 1 && seen[0].id === empA.id, `${seen.length} baris`);
  const { data: mates, error: me } = await eA.rpc('company_colleagues');
  check('daftar rekan tanpa data pribadi', !me && mates.length === 2 && !('address' in mates[0]), me?.message);
  const { error: ce } = await sA.from('office_settings').insert({ office_name: 'ZZ', latitude: 200, longitude: 400, radius_meters: 100, company_id: cA.id });
  check('koordinat mustahil ditolak', !!ce, ce?.message);
  const { data: pend } = await sA.from('attendances').select('id').eq('user_id', empA.id).eq('approval_status', 'pending').limit(1).single();
  await sA.from('attendances').update({ approval_status: 'approved' }).eq('id', pend.id);
  const { data: logs } = await sA.from('audit_logs').select('action').eq('user_id', adminA.id);
  check('keputusan admin masuk audit trail', (logs || []).some((l) => l.action === 'approve_leave'));

  // Storage
  const path = `zztest/${stamp}.txt`;
  const { error: se } = await eA.storage.from('attendance-photos').upload(path, new Blob(['x']), { contentType: 'text/plain' });
  check('karyawan upload ke storage', !se, se?.message);
  const { error: sae } = await anon.storage.from('attendance-photos').upload(`zztest/anon-${stamp}.txt`, new Blob(['x']), { contentType: 'text/plain' });
  check('anon TIDAK bisa upload', !!sae, sae?.message);
  await eA.storage.from('attendance-photos').remove([path]);

  // Reset password via Edge Function
  const r1 = await sA.functions.invoke('admin-set-password', { body: { userId: empA.id, password: 'baru456' } });
  check('admin A reset sandi karyawan A', !r1.error && r1.data?.success, r1.error?.message || JSON.stringify(r1.data));
  const relog = await mk().auth.signInWithPassword({ email: empA.email, password: 'baru456' });
  check('karyawan A login pakai sandi baru', !relog.error, relog.error?.message);
  const r2 = await sA.functions.invoke('admin-set-password', { body: { userId: empB.id, password: 'jahat123' } });
  check('admin A TIDAK bisa reset sandi karyawan PT B', !!r2.error, r2.error?.message);
  const r3 = await eA.functions.invoke('admin-set-password', { body: { userId: adminA.id, password: 'jahat123' } });
  check('karyawan TIDAK bisa reset sandi admin', !!r3.error, r3.error?.message);

  // Notifikasi milik sendiri
  const { data: notifs, error: ne } = await eA.from('notifications').select('user_id');
  check('karyawan baca notifikasi sendiri saja', !ne && (notifs || []).every((n) => n.user_id === empA.id), ne?.message);
} catch (e) {
  fail++; console.log('ERROR', e.message);
}
console.log(`\n${pass} pass, ${fail} fail`);
console.log('CLEANUP ' + JSON.stringify(ids));
