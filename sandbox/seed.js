// Data contoh satu sandbox: admin, 12 karyawan, 2 shift, absen 60 hari.
const crypto = require('crypto');

const NAMES = ['Andi Saputra', 'Budi Santoso', 'Citra Lestari', 'Dewi Anggraini', 'Eko Prasetyo', 'Fitri Handayani',
  'Gilang Ramadhan', 'Hana Permata', 'Indra Wijaya', 'Joko Susilo', 'Kartika Sari', 'Lukman Hakim'];
const DEPTS = ['HR', 'Engineering', 'Sales'];

async function addUser(db, companyId, email, name, role, dept, shiftId = null) {
  const id = crypto.randomUUID();
  // Kolom token harus string kosong: GoTrue gagal login bila NULL.
  await db.query(
    `INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data,
       raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
     VALUES ($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'',now(),
       '{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','')`, [id, email]);
  await db.query(
    `INSERT INTO auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
     VALUES ($1,$2,'email',$3,now(),now())`, [id, id, JSON.stringify({ sub: id, email })]);
  await db.query(
    'INSERT INTO public.profiles (id, email, full_name, role, department, company_id, shift_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id, email, name, role, dept, companyId, shiftId]);
  return id;
}

module.exports = async function seed(db, companyId, slug) {
  // Klien harus bisa mencoba absen kapan saja.
  await db.query('UPDATE public.companies SET early_checkin_minutes=NULL WHERE id=$1', [companyId]);
  for (const d of DEPTS) await db.query('INSERT INTO public.departments (name, company_id) VALUES ($1,$2)', [d, companyId]);
  await db.query(
    "INSERT INTO public.office_settings (office_name, latitude, longitude, radius_meters, color, company_id) VALUES ('Kantor Pusat', -7.2575, 112.7521, 150, '#0061A4', $1)",
    [companyId]);
  const shift = async (name, start, end, late) => (await db.query(
    'INSERT INTO public.shifts (company_id, department, name, start_time, end_time, late_deadline) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [companyId, 'Engineering', name, start, end, late])).rows[0].id;
  const shifts = [await shift('Pagi', '07:00', '15:00', '07:15'), await shift('Siang', '14:00', '22:00', '14:15')];
  await addUser(db, companyId, `admin@${slug}.sandbox.test`, 'Admin Sandbox', 'admin', 'HR');

  const wib = new Date(Date.now() + 7 * 3600e3);
  const nowTime = wib.toISOString().slice(11, 16);
  const rows = [];
  for (let i = 0; i < NAMES.length; i++) {
    const first = NAMES[i].split(' ')[0].toLowerCase();
    const dept = DEPTS[i % DEPTS.length];
    const email = `${first}@${slug}.sandbox.test`;
    const id = await addUser(db, companyId, email, NAMES[i], 'employee', dept, dept === 'Engineering' ? shifts[(i >> 2) % 2] : null);
    // Karyawan pertama tidak diberi absen hari ini supaya klien bisa mencoba sendiri.
    for (let back = 60; back >= (i === 0 ? 1 : 0); back--) {
      const day = new Date(wib.getTime() - back * 86400e3);
      if (day.getUTCDay() % 6 === 0) continue;
      const date = day.toISOString().slice(0, 10);
      const roll = crypto.randomInt(100);
      if (roll < 4) continue;
      const add = (type, session, status, time, reason, approval) => {
        if (back === 0 && time > nowTime) return; // jam yang belum terjadi
        const leave = session === 'izin_sakit';
        rows.push({ user_id: id, user_name: NAMES[i], user_email: email, type, session_type: session, status, date,
          clock_in_time: `${date}T${time}:00+07:00`, office_name: leave ? null : 'Kantor Pusat', reason,
          start_date: leave ? date : null, end_date: leave ? date : null, approval_status: approval, company_id: companyId });
      };
      if (roll < 8) {
        add('izin_sakit', 'izin_sakit', 'sakit', '00:01', 'Demam, istirahat di rumah', back < 2 ? 'pending' : 'approved');
        continue;
      }
      const late = roll < 18;
      const min = String(crypto.randomInt(10, 59)).padStart(2, '0');
      add('luring', 'masuk', 'hadir', late ? `10:${min}` : `07:${min}`, late ? 'Terlambat (> 10:00 WIB)' : null, 'approved');
      if (back > 0) add('luring', 'pulang', 'hadir', `17:${min}`, null, 'approved');
    }
  }
  const cols = Object.keys(rows[0]).join(',');
  await db.query(`INSERT INTO public.attendances (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::public.attendances, $1)`,
    [JSON.stringify(rows)]);
};
