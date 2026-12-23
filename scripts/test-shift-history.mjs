// Tes riwayat jadwal shift di Postgres dalam memori (tanpa Supabase).
// Jalankan: npm i --no-save @electric-sql/pglite && node scripts/test-shift-history.mjs
import { PGlite } from '@electric-sql/pglite'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const db = new PGlite(); const M = 'supabase/migrations/';
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA private; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('app.uid',true),'')::uuid $$;
CREATE FUNCTION public.my_company_id() RETURNS uuid LANGUAGE sql AS $$ SELECT '00000000-0000-0000-0000-0000000000c1'::uuid $$;
CREATE TABLE companies(id uuid primary key);
CREATE TABLE shifts(id uuid primary key default gen_random_uuid(), company_id uuid references companies on delete cascade, department text, name text, start_time text, end_time text, late_deadline text, created_at timestamptz default now(), color text);
CREATE TABLE profiles(id uuid primary key default gen_random_uuid(), full_name text, role text, department text, company_id uuid references companies on delete set null, avatar_url text, shift_id uuid references shifts on delete set null, shift_schedule jsonb, work_minutes int, created_at timestamptz default now(), leave_quota int default 12);
CREATE TABLE shift_swaps(requester_id uuid, partner_id uuid, requester_shift_id uuid, partner_shift_id uuid, requester_off bool, partner_off bool, status text, swap_date date, created_at timestamptz);
CREATE TABLE office_settings(id uuid primary key default gen_random_uuid(), company_id uuid references companies on delete set null, work_start_time text, work_end_time text, late_deadline text, updated_at timestamptz default now());
CREATE FUNCTION public.is_superadmin() RETURNS bool LANGUAGE sql AS 'select false';
CREATE TABLE private.national_holidays(d date);
CREATE FUNCTION public.company_colleagues() RETURNS int LANGUAGE sql AS 'select 1';`);
const old = readFileSync(M + '20261203180000_attendance_integrity.sql', 'utf8').replaceAll('\r', '');
await db.exec(old.slice(old.indexOf('CREATE FUNCTION private.day_plan'), old.indexOf('-- Padanan leaveDaysUsed')));
await db.exec(readFileSync(M + '20261227000000_shift_history.sql', 'utf8'));
const q = async (s, a) => (await db.query(s, a)).rows;
const C = '00000000-0000-0000-0000-0000000000c1';
await q('INSERT INTO companies VALUES ($1)', [C]);
const S = (await q(`INSERT INTO shifts(company_id,name,start_time,end_time,late_deadline) VALUES ($1,'Malam','22:00','06:00','22:15') RETURNING id`, [C]))[0].id;
const U = (await q(`INSERT INTO profiles(company_id,role) VALUES ($1,'employee') RETURNING id`, [C]))[0].id;
await q(`SELECT set_config('app.uid',$1,false)`, [U]); // jalur API
const hist = async () => (await q('SELECT shift_history h FROM profiles WHERE id=$1', [U]))[0].h;
const T = (await q(`SELECT (now() at time zone 'Asia/Jakarta')::date::text t`))[0].t;
const add = (n) => new Date(Date.parse(T) + n * 864e5).toISOString().slice(0, 10);
const find = (dow, dir) => { for (let i = dir < 0 ? -1 : 0; ; i += dir) if (new Date(add(i)).getUTCDay() === dow) return add(i); };
const plan = async (d) => (await q('SELECT workday, overnight_end::text e FROM private.day_plan($1,$2)', [U, d]))[0];
const week = (o) => JSON.stringify(Object.fromEntries([0,1,2,3,4,5,6].map((d) => [d, d in o ? o[d] : S])));
await q('UPDATE profiles SET shift_schedule=$1 WHERE id=$2', [week({ 2: 'off' }), U]);       // Selasa libur, Minggu masuk
await q('UPDATE profiles SET shift_schedule=$1 WHERE id=$2', [week({ 2: 'off', 3: 'off' }), U]); // ubah lagi hari sama
let h = await hist(); assert.equal(h.length, 1); assert.equal(h[0].before, T); assert.equal(h[0].schedule, null);
assert.equal((await plan(find(2, -1))).workday, true); assert.equal((await plan(find(0, -1))).workday, false); // lampau: jam kantor
assert.equal((await plan(find(2, 1))).workday, false); assert.equal((await plan(find(0, 1))).workday, true);
await q(`UPDATE profiles SET shift_history='[]' WHERE id=$1`, [U]); assert.equal((await hist()).length, 1, 'API tidak bisa menghapus riwayat');
await q(`SELECT set_config('app.uid','',false)`);
await q(`UPDATE profiles SET shift_history='[]' WHERE id=$1`, [U]); // seolah jadwal dipasang sejak lama
await q(`SELECT set_config('app.uid',$1,false)`, [U]);
await q(`UPDATE shifts SET name='Malam 2' WHERE id=$1`, [S]); assert.equal((await hist()).length, 0, 'ganti nama tidak dicatat');
await q(`UPDATE shifts SET start_time='08:00', end_time='16:00' WHERE id=$1`, [S]);
assert.match((await plan(find(0, -1))).e, /06:00/); assert.equal((await plan(find(0, 1))).e, null);
await q('DELETE FROM shifts WHERE id=$1', [S]);
h = await hist(); assert.equal(h.length, 1); assert.equal(h[0].shifts[0].start_time, '22:00');
assert.equal((await plan(find(0, -1))).workday, true, 'Minggu lampau tetap kerja setelah shift dihapus'); assert.equal((await plan(find(0, 1))).workday, false);
const S2 = (await q(`INSERT INTO shifts(company_id,start_time,end_time,late_deadline) VALUES ($1,'07:00','15:00','07:15') RETURNING id`, [C]))[0].id;
await q('UPDATE profiles SET shift_id=$1 WHERE id=$2', [S2, U]);
// Jam kantor
await db.exec(readFileSync(M + '20261229000000_office_hours_history.sql', 'utf8'));
const office = async (h) => (await q("INSERT INTO office_settings(company_id,work_start_time,work_end_time,late_deadline) VALUES ($1,$2,'17:00','08:10') RETURNING id", [C, h]))[0].id;
const hours = async () => q('SELECT before::text, offices FROM office_hours_history');
const o1 = await office('07:50'); assert.equal((await hours()).length, 0, 'kantor pertama: belum ada jam lama');
await q("UPDATE office_settings SET work_start_time='09:00', updated_at=now() WHERE id=$1", [o1]);
await q("UPDATE office_settings SET work_start_time='10:00', updated_at=now() WHERE id=$1", [o1]);
const o2 = await office('06:00');
await q('DELETE FROM office_settings WHERE id=$1', [o1]);
let oh = await hours(); assert.equal(oh.length, 1); assert.equal(oh[0].before, T); assert.deepEqual(oh[0].offices.map((o) => o.work_start_time), ['07:50']);
await q("UPDATE office_hours_history SET before = before - 5"); // seolah perubahan tadi 5 hari lalu
await q('DELETE FROM office_settings WHERE id=$1', [o2]);
oh = await hours(); assert.deepEqual(oh.map((h) => h.offices[0].work_start_time).sort(), ['06:00', '07:50']);
await office('08:00');
await q('DELETE FROM companies WHERE id=$1', [C]); assert.equal((await q('SELECT 1 FROM shifts')).length, 0, 'hapus PT tetap bisa');
console.log('SQL OK');
