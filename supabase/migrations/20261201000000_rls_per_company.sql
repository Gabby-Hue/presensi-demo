-- RLS per company: ganti semua policy USING(true) supaya data antar PT tidak saling terlihat,
-- dan hapus profiles.plain_password (password teks biasa).
-- Aturan: superadmin lihat semua; admin kelola PT-nya sendiri; karyawan lihat PT-nya, ubah data miliknya.

-- 1. Helper. SECURITY DEFINER supaya membaca profiles tanpa memicu RLS (hindari rekursi).
CREATE OR REPLACE FUNCTION public.my_company_id() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT company_id FROM public.profiles WHERE id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.my_role() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.is_superadmin() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(public.my_role() = 'superadmin', false)
$$;

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(public.my_role() IN ('admin', 'superadmin'), false)
$$;

REVOKE ALL ON FUNCTION public.my_company_id(), public.my_role(), public.is_superadmin(), public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_company_id(), public.my_role(), public.is_superadmin(), public.is_admin() TO authenticated;

-- 2. Login pakai username/nama: dulu query profiles tanpa login, sekarang lewat RPC sempit.
CREATE OR REPLACE FUNCTION public.login_email_for(identifier TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT email FROM public.profiles
  WHERE email ILIKE identifier OR full_name ILIKE identifier OR email ILIKE identifier || '@%'
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.login_email_for(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_email_for(TEXT) TO anon, authenticated;

-- 3. Hapus semua policy terbuka lama.
DROP POLICY IF EXISTS "Companies public access" ON public.companies;
DROP POLICY IF EXISTS "Departments public access" ON public.departments;
DROP POLICY IF EXISTS "Profiles public access" ON public.profiles;
DROP POLICY IF EXISTS "Office settings public access" ON public.office_settings;
DROP POLICY IF EXISTS "Attendances public access" ON public.attendances;
DROP POLICY IF EXISTS "Audit logs public access" ON public.audit_logs;
DROP POLICY IF EXISTS "Activities public access" ON public.activities;
DROP POLICY IF EXISTS "Shifts public access" ON public.shifts;
DROP POLICY IF EXISTS "Shift swaps public access" ON public.shift_swaps;
DROP POLICY IF EXISTS "Notifications public access" ON public.notifications;
DROP POLICY IF EXISTS "Push subs public access" ON public.push_subscriptions;

-- 4. companies: semua lihat PT sendiri; admin ubah PT sendiri (jam absen awal); superadmin penuh.
CREATE POLICY companies_select ON public.companies FOR SELECT TO authenticated
  USING (public.is_superadmin() OR id = public.my_company_id());
CREATE POLICY companies_update ON public.companies FOR UPDATE TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND id = public.my_company_id()));
CREATE POLICY companies_insert ON public.companies FOR INSERT TO authenticated WITH CHECK (public.is_superadmin());
CREATE POLICY companies_delete ON public.companies FOR DELETE TO authenticated USING (public.is_superadmin());

-- 5. Master data PT (departments, office_settings, shifts): lihat PT sendiri, tulis hanya admin PT itu.
CREATE POLICY departments_select ON public.departments FOR SELECT TO authenticated
  USING (public.is_superadmin() OR company_id = public.my_company_id());
CREATE POLICY departments_write ON public.departments FOR ALL TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));

CREATE POLICY office_settings_select ON public.office_settings FOR SELECT TO authenticated
  USING (public.is_superadmin() OR company_id = public.my_company_id());
CREATE POLICY office_settings_write ON public.office_settings FOR ALL TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));

CREATE POLICY shifts_select ON public.shifts FOR SELECT TO authenticated
  USING (public.is_superadmin() OR company_id = public.my_company_id());
CREATE POLICY shifts_write ON public.shifts FOR ALL TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));

-- 6. profiles: lihat rekan satu PT + diri sendiri; admin kelola karyawan PT-nya; karyawan ubah dirinya.
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (public.is_superadmin() OR id = auth.uid() OR company_id = public.my_company_id());
CREATE POLICY profiles_insert ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));
CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_superadmin() OR id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()));
CREATE POLICY profiles_delete ON public.profiles FOR DELETE TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id() AND id <> auth.uid()));

-- Cegah naik pangkat sendiri: hanya superadmin boleh mengubah role/PT, admin tidak bisa membuat superadmin,
-- karyawan tidak bisa mengubah role, PT, kuota cuti, shift, atau kunci perangkatnya sendiri.
CREATE OR REPLACE FUNCTION public.guard_profile_fields() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW; -- service role / SQL editor / superadmin
  END IF;
  IF NEW.role = 'superadmin' THEN
    RAISE EXCEPTION 'Tidak boleh membuat atau mengubah akun menjadi superadmin.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      RAISE EXCEPTION 'PT akun tidak bisa dipindah.';
    END IF;
    IF NOT public.is_admin() AND (
      NEW.role IS DISTINCT FROM OLD.role
      OR NEW.leave_quota IS DISTINCT FROM OLD.leave_quota
      OR NEW.shift_id IS DISTINCT FROM OLD.shift_id
      OR NEW.shift_schedule IS DISTINCT FROM OLD.shift_schedule
      OR (OLD.device_id IS NOT NULL AND NEW.device_id IS DISTINCT FROM OLD.device_id)
    ) THEN
      RAISE EXCEPTION 'Data ini hanya bisa diubah oleh admin.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_fields BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_fields();

-- 7. Data transaksi (attendances, activities): lihat PT sendiri / milik sendiri; tulis milik sendiri atau admin PT.
CREATE POLICY attendances_select ON public.attendances FOR SELECT TO authenticated
  USING (public.is_superadmin() OR user_id = auth.uid() OR company_id = public.my_company_id());
CREATE POLICY attendances_write ON public.attendances FOR ALL TO authenticated
  USING (public.is_superadmin() OR user_id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin()
    OR (user_id = auth.uid() AND company_id IS NOT DISTINCT FROM public.my_company_id())
    OR (public.is_admin() AND company_id = public.my_company_id()));

CREATE POLICY activities_select ON public.activities FOR SELECT TO authenticated
  USING (public.is_superadmin() OR user_id = auth.uid() OR company_id = public.my_company_id());
CREATE POLICY activities_write ON public.activities FOR ALL TO authenticated
  USING (public.is_superadmin() OR user_id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin()
    OR (user_id = auth.uid() AND company_id IS NOT DISTINCT FROM public.my_company_id())
    OR (public.is_admin() AND company_id = public.my_company_id()));

-- 8. audit_logs: semua user boleh menulis log atas namanya; hanya admin PT yang membaca.
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- 9. shift_swaps: satu PT bisa lihat; pihak terkait atau admin PT yang mengubah.
CREATE POLICY shift_swaps_select ON public.shift_swaps FOR SELECT TO authenticated
  USING (public.is_superadmin() OR company_id = public.my_company_id());
CREATE POLICY shift_swaps_write ON public.shift_swaps FOR ALL TO authenticated
  USING (public.is_superadmin() OR (company_id = public.my_company_id()
    AND (public.is_admin() OR auth.uid() IN (requester_id, partner_id))))
  WITH CHECK (public.is_superadmin() OR (company_id = public.my_company_id()
    AND (public.is_admin() OR auth.uid() IN (requester_id, partner_id))));

-- 10. Notifikasi & push: hanya milik sendiri. Insert notifikasi dilakukan trigger SECURITY DEFINER.
CREATE POLICY notifications_own ON public.notifications FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY push_subscriptions_own ON public.push_subscriptions FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- 11. Storage: baca tetap publik (bucket publik, URL dipakai di <img>), tulis wajib login.
-- shortcut: URL foto/dokumen masih bisa dibuka siapa saja yang tahu link-nya; ganti ke bucket privat + signed URL kalau perlu.
DROP POLICY IF EXISTS "Allow all storage inserts" ON storage.objects;
DROP POLICY IF EXISTS "Allow all storage updates" ON storage.objects;
DROP POLICY IF EXISTS "Allow all storage deletes" ON storage.objects;
CREATE POLICY storage_insert_auth ON storage.objects FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY storage_update_owner ON storage.objects FOR UPDATE TO authenticated USING (owner = auth.uid());
CREATE POLICY storage_delete_owner ON storage.objects FOR DELETE TO authenticated USING (owner = auth.uid());

-- 12. Password teks biasa dibuang. Reset password lewat Edge Function admin-set-password.
ALTER TABLE public.profiles DROP COLUMN IF EXISTS plain_password;
