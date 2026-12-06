-- Salinan sandi karyawan supaya admin bisa melihatnya (permintaan pemilik aplikasi).
-- Hanya Edge Function admin-set-password (service role) yang menulis; admin PT yang sama / superadmin yang membaca.
CREATE TABLE IF NOT EXISTS public.employee_passwords (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  password TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.employee_passwords ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_passwords FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.employee_passwords FROM authenticated;

DROP POLICY IF EXISTS employee_passwords_select ON public.employee_passwords;
CREATE POLICY employee_passwords_select ON public.employee_passwords FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = employee_passwords.user_id
        AND public.is_admin()
        AND p.role <> 'superadmin'
        AND p.company_id IS NOT NULL
        AND p.company_id = public.my_company_id()
    )
  );
