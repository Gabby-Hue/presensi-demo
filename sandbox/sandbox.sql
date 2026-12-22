-- Khusus project sandbox. Dijalankan setelah semua migrasi aplikasi.

-- Skema dasar membuat superadmin admin@admin.com / 123456 dan PT contoh: tidak boleh ada di sandbox publik.
DELETE FROM auth.users WHERE email = 'admin@admin.com';
DELETE FROM public.companies WHERE id = '00000000-0000-0000-0000-000000000001';

CREATE TABLE IF NOT EXISTS private.sandboxes (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  active_until TIMESTAMPTZ NOT NULL,
  delete_after TIMESTAMPTZ NOT NULL,
  last_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Akun hanya berlaku bila PT-nya punya sandbox aktif. Pendaftar liar (tanpa profil) juga tertolak.
CREATE OR REPLACE FUNCTION public.sandbox_ok() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p JOIN private.sandboxes s ON s.company_id = p.company_id
                 WHERE p.id = auth.uid() AND s.active_until > now())
$$;
GRANT EXECUTE ON FUNCTION public.sandbox_ok() TO authenticated;

-- Fungsi SECURITY DEFINER aplikasi (peringkat, rekan) melewati RLS, jadi identitasnya ikut dikunci.
CREATE OR REPLACE FUNCTION public.my_company_id() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT company_id FROM public.profiles WHERE id = auth.uid() AND public.sandbox_ok()
$$;
CREATE OR REPLACE FUNCTION public.my_role() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND public.sandbox_ok()
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS sandbox_gate ON public.%I', t);
    EXECUTE format('CREATE POLICY sandbox_gate ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.sandbox_ok()) WITH CHECK (public.sandbox_ok())', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS sandbox_gate ON storage.objects;
CREATE POLICY sandbox_gate ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.sandbox_ok());

-- Durasi trial dipilih sales (1-60 hari), dipakai ulang saat perpanjang.
ALTER TABLE private.sandboxes ADD COLUMN IF NOT EXISTS days INT NOT NULL DEFAULT 7;
