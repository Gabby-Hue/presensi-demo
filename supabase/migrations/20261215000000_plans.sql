-- Paket SaaS per PT: satu aplikasi, batasnya ditentukan baris di tabel plans.
-- User = akun karyawan (admin tidak dihitung). Cabang = titik kantor (office_settings).
-- Kuota user = plans.max_users + companies.extra_users (user tambahan, ditagih per bulan).
-- Payroll adalah add-on: companies.addons berisi 'payroll'.

CREATE TABLE IF NOT EXISTS public.plans (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_per_user INT NOT NULL CHECK (price_per_user >= 0),
  max_users INT NOT NULL CHECK (max_users > 0),
  max_offices INT NOT NULL CHECK (max_offices > 0),
  sort INT NOT NULL DEFAULT 0
);

INSERT INTO public.plans (code, name, price_per_user, max_users, max_offices, sort) VALUES
  ('starter', 'Starter', 6000, 50, 1, 1),
  ('growth', 'Growth', 8000, 150, 3, 2),
  ('enterprise', 'Enterprise', 10000, 300, 5, 3)
ON CONFLICT (code) DO NOTHING;

-- Harga dan batas hanya diubah lewat SQL Editor; aplikasi cukup membaca.
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plans FROM anon, authenticated;
GRANT SELECT ON public.plans TO authenticated;
DROP POLICY IF EXISTS plans_select ON public.plans;
CREATE POLICY plans_select ON public.plans FOR SELECT TO authenticated USING (true);

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS plan_code TEXT REFERENCES public.plans(code),
  ADD COLUMN IF NOT EXISTS extra_users INT NOT NULL DEFAULT 0 CHECK (extra_users >= 0),
  ADD COLUMN IF NOT EXISTS addons TEXT[] NOT NULL DEFAULT '{}';

-- PT yang sudah ada sebelum paket: tetap seperti sekarang (batas terbesar, payroll menyala).
UPDATE public.companies SET plan_code = 'enterprise', addons = '{payroll}' WHERE plan_code IS NULL;
ALTER TABLE public.companies ALTER COLUMN plan_code SET DEFAULT 'starter';
ALTER TABLE public.companies ALTER COLUMN plan_code SET NOT NULL;

-- Admin PT boleh mengubah PT-nya (jam absen awal), tetapi paket hanya diatur superadmin.
CREATE OR REPLACE FUNCTION public.guard_company_plan() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW; -- service role / SQL editor / superadmin
  END IF;
  IF NEW.plan_code IS DISTINCT FROM OLD.plan_code
     OR NEW.extra_users IS DISTINCT FROM OLD.extra_users
     OR NEW.addons IS DISTINCT FROM OLD.addons THEN
    RAISE EXCEPTION 'Paket hanya bisa diubah oleh PresensiPro.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_company_plan ON public.companies;
CREATE TRIGGER trg_guard_company_plan BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.guard_company_plan();

-- Kuota user. SECURITY DEFINER supaya hitungannya tidak terpotong RLS.
CREATE OR REPLACE FUNCTION public.enforce_user_quota() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_limit INT;
  v_plan TEXT;
  v_used INT;
BEGIN
  IF NEW.company_id IS NULL OR NEW.role <> 'employee' THEN
    RETURN NEW;
  END IF;
  -- Hanya saat akun mulai memakai satu kursi di PT ini. Upsert atas akun yang sudah ada tidak dihitung ulang.
  IF TG_OP = 'UPDATE' AND OLD.role = 'employee' AND OLD.company_id IS NOT DISTINCT FROM NEW.company_id THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.profiles
      WHERE id = NEW.id AND role = 'employee' AND company_id = NEW.company_id) THEN
    RETURN NEW;
  END IF;

  -- Kunci baris PT: dua pendaftaran bersamaan tidak bisa sama-sama lolos di kursi terakhir.
  SELECT p.max_users + c.extra_users, p.name INTO v_limit, v_plan
  FROM public.companies c JOIN public.plans p ON p.code = c.plan_code
  WHERE c.id = NEW.company_id FOR UPDATE OF c;

  SELECT count(*) INTO v_used FROM public.profiles
  WHERE company_id = NEW.company_id AND role = 'employee' AND id <> NEW.id;

  IF v_used >= v_limit THEN
    RAISE EXCEPTION 'Kuota paket % sudah penuh (% user). Hubungi PresensiPro untuk menambah user.', v_plan, v_limit;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_enforce_user_quota ON public.profiles;
CREATE TRIGGER trg_enforce_user_quota BEFORE INSERT OR UPDATE OF company_id, role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_user_quota();

-- Kuota cabang (titik kantor).
CREATE OR REPLACE FUNCTION public.enforce_office_quota() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_limit INT;
  v_plan TEXT;
  v_used INT;
BEGIN
  IF NEW.company_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.company_id IS NOT DISTINCT FROM NEW.company_id THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.office_settings
      WHERE id = NEW.id AND company_id = NEW.company_id) THEN
    RETURN NEW;
  END IF;

  SELECT p.max_offices, p.name INTO v_limit, v_plan
  FROM public.companies c JOIN public.plans p ON p.code = c.plan_code
  WHERE c.id = NEW.company_id FOR UPDATE OF c;

  SELECT count(*) INTO v_used FROM public.office_settings
  WHERE company_id = NEW.company_id AND id <> NEW.id;

  IF v_used >= v_limit THEN
    RAISE EXCEPTION 'Paket % hanya untuk % titik kantor. Naik paket untuk menambah kantor.', v_plan, v_limit;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_enforce_office_quota ON public.office_settings;
CREATE TRIGGER trg_enforce_office_quota BEFORE INSERT OR UPDATE OF company_id ON public.office_settings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_office_quota();

-- Add-on payroll: tanpa add-on, tabel gaji tertutup untuk PT itu (menu di aplikasi juga disembunyikan).
CREATE OR REPLACE FUNCTION public.company_has_addon(p_company UUID, p_addon TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.companies WHERE id = p_company AND p_addon = ANY (addons))
$$;
REVOKE ALL ON FUNCTION public.company_has_addon(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_has_addon(UUID, TEXT) TO authenticated;

DROP POLICY IF EXISTS salaries_addon ON public.salaries;
CREATE POLICY salaries_addon ON public.salaries AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'))
  WITH CHECK (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'));
DROP POLICY IF EXISTS payroll_rules_addon ON public.payroll_rules;
CREATE POLICY payroll_rules_addon ON public.payroll_rules AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'))
  WITH CHECK (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'));
DROP POLICY IF EXISTS payslips_addon ON public.payslips;
CREATE POLICY payslips_addon ON public.payslips AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'))
  WITH CHECK (public.is_superadmin() OR public.company_has_addon(company_id, 'payroll'));
