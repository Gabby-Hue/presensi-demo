// Ganti password login karyawan oleh admin. Hanya superadmin, atau admin di PT yang sama.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const { data: caller } = await admin.auth.getUser(token);
  if (!caller?.user) return json({ error: 'Sesi tidak valid. Silakan login ulang.' }, 401);

  const { userId, password } = await req.json().catch(() => ({}));
  if (typeof userId !== 'string' || typeof password !== 'string' || password.length < 6) {
    return json({ error: 'Kata sandi minimal 6 karakter.' }, 400);
  }

  const { data: rows } = await admin
    .from('profiles')
    .select('id, role, company_id')
    .in('id', [caller.user.id, userId]);
  const me = rows?.find((r) => r.id === caller.user.id);
  const target = rows?.find((r) => r.id === userId);
  if (!me || !target) return json({ error: 'Akun tidak ditemukan.' }, 404);

  const allowed =
    me.role === 'superadmin' ||
    me.id === target.id ||
    (me.role === 'admin' && target.role !== 'superadmin' && me.company_id && me.company_id === target.company_id);
  if (!allowed) return json({ error: 'Tidak memiliki izin mengubah sandi akun ini.' }, 403);

  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) return json({ error: error.message }, 400);
  // Salinan untuk fitur "lihat sandi" di admin; gagal simpan tidak membatalkan ganti sandi.
  await admin.from('employee_passwords').upsert({ user_id: userId, password, updated_at: new Date().toISOString() });
  return json({ success: true });
});
