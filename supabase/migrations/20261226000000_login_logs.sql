-- Log login dan masa aktif yang mulai dihitung dari login pertama admin PT.
CREATE TABLE IF NOT EXISTS public.login_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id UUID REFERENCES public.companies(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  user_name TEXT,
  device TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_logs_company_at ON public.login_logs (company_id, at DESC);
CREATE INDEX IF NOT EXISTS login_logs_role_at ON public.login_logs (role, at DESC);

-- Tidak ada insert langsung: baris hanya lewat record_login supaya tidak bisa dipalsukan.
ALTER TABLE public.login_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.login_logs FROM authenticated;
DROP POLICY IF EXISTS login_logs_select ON public.login_logs;
CREATE POLICY login_logs_select ON public.login_logs FOR SELECT TO authenticated
  USING (
    (public.is_superadmin() AND role = 'admin')
    OR (public.my_role() = 'admin' AND company_id = public.my_company_id() AND role IN ('admin', 'employee'))
  );

-- Jalur sistem (record_login) boleh mengisi active_until pertama kali.
CREATE OR REPLACE FUNCTION public.guard_company_plan() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() OR current_setting('presensi.system', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.plan_code IS DISTINCT FROM OLD.plan_code
     OR NEW.extra_users IS DISTINCT FROM OLD.extra_users
     OR NEW.addons IS DISTINCT FROM OLD.addons
     OR NEW.active_until IS DISTINCT FROM OLD.active_until THEN
    RAISE EXCEPTION 'Paket hanya bisa diubah oleh PresensiPro.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_login(p_device TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.profiles;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = auth.uid();
  IF p.id IS NULL THEN RETURN; END IF;
  INSERT INTO public.login_logs (user_id, company_id, role, user_name, device)
  VALUES (p.id, p.company_id, p.role, p.full_name, left(p_device, 120));
  -- Login pertama admin PT memulai masa aktif satu bulan.
  IF p.role = 'admin' AND p.company_id IS NOT NULL THEN
    PERFORM set_config('presensi.system', 'on', true);
    UPDATE public.companies SET active_until = public.today_wib() + interval '1 month'
    WHERE id = p.company_id AND active_until IS NULL;
    PERFORM set_config('presensi.system', 'off', true);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_login(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_login(TEXT) TO authenticated;
