-- Tagihan bulanan, masa aktif, kunci telat bayar, dan impor PT dari trial. Semua aksi hanya superadmin.
-- companies.active_until NULL = tidak dibatasi (PT lama tetap jalan sampai superadmin membuat tagihan).
-- Lewat active_until + 7 hari: semua tulis data PT itu ditolak (baca tetap boleh), kecuali superadmin.

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS active_until DATE;

CREATE TABLE IF NOT EXISTS public.invoices (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  users INT NOT NULL,
  plan_name TEXT NOT NULL,
  addons TEXT[] NOT NULL DEFAULT '{}',
  amount INT NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
-- Satu tagihan belum lunas per PT, supaya klik ganda tidak menagih dua kali.
CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_unpaid ON public.invoices (company_id) WHERE status = 'unpaid';

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoices FROM anon, authenticated;
GRANT SELECT ON public.invoices TO authenticated;
DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices FOR SELECT TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));

-- Admin PT tidak boleh memperpanjang masa aktifnya sendiri.
CREATE OR REPLACE FUNCTION public.guard_company_plan() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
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

CREATE OR REPLACE FUNCTION public.today_wib() RETURNS DATE
LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date $$;

CREATE OR REPLACE FUNCTION public.company_locked(p_company UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT active_until + 7 < public.today_wib() FROM public.companies WHERE id = p_company), false)
$$;
REVOKE ALL ON FUNCTION public.company_locked(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_locked(UUID) TO authenticated;

-- Kunci tulis di setiap tabel yang punya company_id. RESTRICTIVE: berlaku di atas policy yang sudah ada.
DO $$
DECLARE t TEXT; op TEXT;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name = 'company_id' AND table_name NOT IN ('invoices')
           AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
    FOREACH op IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS billing_lock_%s ON public.%I', op, t);
      IF op = 'insert' THEN
        EXECUTE format('CREATE POLICY billing_lock_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated
          WITH CHECK (public.is_superadmin() OR NOT public.company_locked(company_id))', t);
      ELSE
        EXECUTE format('CREATE POLICY billing_lock_%s ON public.%I AS RESTRICTIVE FOR %s TO authenticated
          USING (public.is_superadmin() OR NOT public.company_locked(company_id))', op, t, upper(op));
      END IF;
    END LOOP;
  END LOOP;
END $$;
DROP POLICY IF EXISTS billing_lock_update ON public.companies;
CREATE POLICY billing_lock_update ON public.companies AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_superadmin() OR NOT public.company_locked(id));

-- Harga add-on gaji per user per bulan.
CREATE OR REPLACE FUNCTION public.payroll_price() RETURNS INT LANGUAGE sql IMMUTABLE AS $$ SELECT 2000 $$;

CREATE OR REPLACE FUNCTION public.create_invoice(p_company UUID) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c RECORD;
  v_users INT;
  v_start DATE;
  v_id INT;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Hanya superadmin.'; END IF;
  SELECT co.*, p.name AS plan_name, p.price_per_user INTO c
  FROM public.companies co JOIN public.plans p ON p.code = co.plan_code WHERE co.id = p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'PT tidak ditemukan.'; END IF;
  IF EXISTS (SELECT 1 FROM public.invoices WHERE company_id = p_company AND status = 'unpaid') THEN
    RAISE EXCEPTION 'PT ini masih punya tagihan yang belum lunas.';
  END IF;
  SELECT count(*) INTO v_users FROM public.profiles WHERE company_id = p_company AND role = 'employee';
  v_start := greatest(coalesce(c.active_until + 1, public.today_wib()), public.today_wib());
  INSERT INTO public.invoices (company_id, period_start, period_end, users, plan_name, addons, amount)
  VALUES (p_company, v_start, (v_start + interval '1 month' - interval '1 day')::date, v_users, c.plan_name,
          c.addons, v_users * (c.price_per_user + CASE WHEN 'payroll' = ANY (c.addons) THEN public.payroll_price() ELSE 0 END))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_invoice(p_invoice INT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv RECORD;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Hanya superadmin.'; END IF;
  UPDATE public.invoices SET status = 'paid', paid_at = now()
  WHERE id = p_invoice AND status = 'unpaid' RETURNING * INTO inv;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tagihan tidak ditemukan atau sudah lunas.'; END IF;
  UPDATE public.companies SET active_until = greatest(coalesce(active_until, inv.period_end), inv.period_end)
  WHERE id = inv.company_id;
END;
$$;

-- Salin baris JSON ke tabel, hanya kolom yang ada di file (sisanya memakai default), dan hanya milik PT ini.
CREATE OR REPLACE FUNCTION private.import_rows(p_table TEXT, p_rows JSONB, p_company UUID) RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE cols TEXT;
BEGIN
  IF jsonb_array_length(coalesce(p_rows, '[]')) = 0 THEN RETURN; END IF;
  SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = p_table AND p_rows->0 ? column_name AND is_generated = 'NEVER';
  EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %2$s FROM jsonb_populate_recordset(NULL::public.%1$I, $1) r WHERE r.company_id = $2',
    p_table, cols) USING p_rows, p_company;
END;
$$;
REVOKE ALL ON FUNCTION private.import_rows(TEXT, JSONB, UUID) FROM PUBLIC;

-- Impor PT dari project trial. p_data dibuat oleh endpoint ekspor sandbox (format presensipro-trial-1).
-- ID tetap sama (UUID unik global). Akun contoh sudah dibuang saat ekspor; admin pertama diganti email/sandinya.
CREATE OR REPLACE FUNCTION public.import_trial(p_data JSONB, p_admin_email TEXT, p_admin_password TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_company UUID;
  v_admin UUID;
  u JSONB;
  v_email TEXT;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Hanya superadmin.'; END IF;
  IF p_data->>'format' IS DISTINCT FROM 'presensipro-trial-1' THEN RAISE EXCEPTION 'Bukan file ekspor trial PresensiPro.'; END IF;
  IF p_admin_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Email admin tidak valid.'; END IF;
  IF length(coalesce(p_admin_password, '')) < 8 THEN RAISE EXCEPTION 'Kata sandi admin minimal 8 karakter.'; END IF;

  v_company := (p_data->'company'->>'id')::uuid;
  IF EXISTS (SELECT 1 FROM public.companies WHERE id = v_company OR name = p_data->'company'->>'name') THEN
    RAISE EXCEPTION 'PT ini sudah pernah diimpor.';
  END IF;
  INSERT INTO public.companies (id, name, early_checkin_minutes, plan_code, extra_users, addons, active_until)
  SELECT v_company, r.name, r.early_checkin_minutes, coalesce(r.plan_code, 'starter'), 0, coalesce(r.addons, '{}'), public.today_wib()
  FROM jsonb_populate_record(NULL::public.companies, p_data->'company') r;

  PERFORM private.import_rows('departments', p_data->'departments', v_company);
  PERFORM private.import_rows('shifts', p_data->'shifts', v_company);
  PERFORM private.import_rows('office_settings', p_data->'offices', v_company);

  v_admin := (p_data->>'adminId')::uuid;
  FOR u IN SELECT * FROM jsonb_array_elements(p_data->'users') LOOP
    IF u->'profile'->>'role' NOT IN ('admin', 'employee') THEN RAISE EXCEPTION 'Peran akun di file tidak valid.'; END IF;
    v_email := CASE WHEN (u->>'id')::uuid = v_admin THEN lower(p_admin_email) ELSE lower(u->>'email') END;
    IF EXISTS (SELECT 1 FROM auth.users WHERE email = v_email) THEN
      RAISE EXCEPTION 'Email % sudah dipakai di PresensiPro.', v_email;
    END IF;
    -- Kolom token harus string kosong: GoTrue gagal login bila NULL.
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data,
      raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    VALUES ((u->>'id')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_email,
      CASE WHEN (u->>'id')::uuid = v_admin THEN extensions.crypt(p_admin_password, extensions.gen_salt('bf'))
           ELSE coalesce(u->>'password_hash', '') END,
      now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    INSERT INTO auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
    VALUES ((u->>'id')::uuid, u->>'id', 'email', jsonb_build_object('sub', u->>'id', 'email', v_email), now(), now());
    PERFORM private.import_rows('profiles', jsonb_build_array((u->'profile') - 'device_id' - 'device_model' - 'face_descriptor'
      || jsonb_build_object('id', u->>'id', 'email', v_email, 'company_id', v_company)), v_company);
  END LOOP;

  PERFORM private.import_rows('attendances', p_data->'attendances', v_company);
  PERFORM private.import_rows('activities', p_data->'activities', v_company);
  RETURN v_company;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice(UUID), public.pay_invoice(INT), public.import_trial(JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice(UUID), public.pay_invoice(INT), public.import_trial(JSONB, TEXT, TEXT) TO authenticated;
