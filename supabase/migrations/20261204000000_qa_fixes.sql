-- Perbaikan temuan QA 2026-12-03: batas lembur, koordinat, login_email_for, data rekan, audit trail, tanggal notifikasi.

-- 1. Titik kantor harus di bumi. NOT VALID: baris lama yang salah tidak menggagalkan migrasi, perubahan baru tetap dicek.
ALTER TABLE public.office_settings ADD CONSTRAINT office_settings_coords_check
  CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180) NOT VALID;

-- 2. Cocok persis, bukan ILIKE: identifier '%' dulu mengembalikan email siapa pun tanpa login.
CREATE OR REPLACE FUNCTION public.login_email_for(identifier TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT email FROM public.profiles
  WHERE lower(trim(identifier)) IN (lower(email), lower(trim(full_name)), split_part(lower(email), '@', 1))
  ORDER BY lower(email) = lower(trim(identifier)) DESC
  LIMIT 1
$$;

-- 3. Karyawan hanya membaca barisnya sendiri. Peringkat dan tukar shift memakai dua fungsi di bawah,
--    yang tidak membawa alamat, kontak, alasan izin, foto, atau lokasi.
ALTER POLICY profiles_select ON public.profiles
  USING (public.is_superadmin() OR id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()));
ALTER POLICY attendances_select ON public.attendances
  USING (public.is_superadmin() OR user_id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()));
ALTER POLICY activities_select ON public.activities
  USING (public.is_superadmin() OR user_id = auth.uid() OR (public.is_admin() AND company_id = public.my_company_id()));

CREATE FUNCTION public.company_colleagues()
RETURNS TABLE (id UUID, full_name TEXT, role TEXT, department TEXT, company_id UUID, avatar_url TEXT,
               shift_id UUID, shift_schedule JSONB, work_minutes INTEGER, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.full_name, p.role, p.department, p.company_id, p.avatar_url,
         p.shift_id, p.shift_schedule, p.work_minutes, p.created_at
  FROM public.profiles p WHERE p.company_id = public.my_company_id()
$$;

-- reason hanya berisi penanda yang dibaca utils/insights.ts, bukan teks yang ditulis karyawan.
CREATE FUNCTION public.company_attendance_brief(from_date DATE)
RETURNS TABLE (id UUID, user_id UUID, date DATE, type TEXT, session_type TEXT, status TEXT, approval_status TEXT,
               clock_in_time TIMESTAMPTZ, start_date DATE, end_date DATE, reason TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, a.user_id, a.date, a.type, a.session_type, a.status, a.approval_status,
         a.clock_in_time, a.start_date, a.end_date,
         CASE WHEN a.reason LIKE '%[LEMBUR]%' THEN '[LEMBUR]'
              WHEN a.reason LIKE '%[TELAT%' THEN '[TELAT]'
              WHEN a.session_type = 'masuk' AND a.reason ILIKE '%terlambat%' THEN 'Terlambat' END
  FROM public.attendances a
  WHERE a.company_id = public.my_company_id() AND a.date >= from_date
  ORDER BY a.clock_in_time DESC, a.id
$$;
REVOKE ALL ON FUNCTION public.company_colleagues(), public.company_attendance_brief(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_colleagues(), public.company_attendance_brief(DATE) TO authenticated;

-- 4. Audit trail keputusan admin. Ditulis trigger supaya semua jalur tercatat; login dicatat aplikasi.
CREATE FUNCTION private.audit_admin_action() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me public.profiles;
  act TEXT;
  txt TEXT;
BEGIN
  -- Kedalaman > 1: baris ikut terhapus karena akun dihapus, bukan keputusan atas pengajuan.
  IF pg_trigger_depth() > 1 OR NOT public.is_admin() THEN RETURN NULL; END IF;
  SELECT * INTO me FROM public.profiles WHERE id = auth.uid();
  IF TG_TABLE_NAME = 'profiles' THEN
    act := 'reset_device';
    txt := 'Mereset perangkat ' || OLD.full_name;
  ELSE
    act := CASE WHEN TG_OP = 'DELETE' THEN 'delete_leave' WHEN NEW.approval_status = 'approved' THEN 'approve_leave' ELSE 'reject_leave' END;
    txt := CASE act WHEN 'delete_leave' THEN 'Menghapus ' WHEN 'approve_leave' THEN 'Menyetujui ' ELSE 'Menolak ' END
      || private.leave_label(OLD.reason, OLD.status) || ' ' || COALESCE(OLD.user_name, 'karyawan')
      || ' (' || private.tgl_id(COALESCE(OLD.start_date, OLD.date)) || ')';
  END IF;
  INSERT INTO public.audit_logs (user_id, user_name, user_role, company_id, action, description)
  VALUES (me.id, COALESCE(me.full_name, 'Admin'), me.role, OLD.company_id, act, txt);
  RETURN NULL;
END $$;

-- Nama bulan Indonesia; to_char memakai bahasa server (Aug, Oct, Dec).
CREATE FUNCTION private.tgl_id(d DATE) RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT extract(day FROM d)::int || ' '
    || (ARRAY['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])[extract(month FROM d)::int]
    || ' ' || extract(year FROM d)::int
$$;

CREATE TRIGGER attendances_audit_review AFTER UPDATE OF approval_status ON public.attendances
  FOR EACH ROW WHEN (NEW.session_type = 'izin_sakit' AND NEW.approval_status IS DISTINCT FROM OLD.approval_status
                     AND NEW.approval_status <> 'pending')
  EXECUTE FUNCTION private.audit_admin_action();
CREATE TRIGGER attendances_audit_delete AFTER DELETE ON public.attendances
  FOR EACH ROW WHEN (OLD.session_type = 'izin_sakit') EXECUTE FUNCTION private.audit_admin_action();
CREATE TRIGGER profiles_audit_device AFTER UPDATE OF device_id ON public.profiles
  FOR EACH ROW WHEN (OLD.device_id IS NOT NULL AND NEW.device_id IS NULL) EXECUTE FUNCTION private.audit_admin_action();

-- 5. Ubah satu potongan di fungsi yang sudah terpasang; gagal keras bila potongannya tidak ditemukan.
CREATE FUNCTION pg_temp.patch(fn REGPROCEDURE, old_text TEXT, new_text TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(fn);
BEGIN
  IF strpos(def, old_text) = 0 THEN RAISE EXCEPTION 'Potongan tidak ditemukan di %', fn; END IF;
  EXECUTE replace(def, old_text, new_text);
END $$;

SELECT pg_temp.patch('private.on_attendance_change()', $$to_char(COALESCE(NEW.start_date, NEW.date), 'DD Mon YYYY')$$,
  'private.tgl_id(COALESCE(NEW.start_date, NEW.date))');
SELECT pg_temp.patch('private.on_shift_swap_change()', $$to_char(NEW.swap_date, 'DD Mon YYYY')$$, 'private.tgl_id(NEW.swap_date)');

-- Batas lembur (PP 35/2021): 4 jam di hari kerja, 12 jam di hari libur. Sama dengan maxOvertimeHours() di src/utils/time.ts.
SELECT pg_temp.patch('public.guard_attendance()', $$mins := extract(epoch FROM ot[2]::time - ot[1]::time) / 60;$$,
  $$mins := extract(epoch FROM ot[2]::time - ot[1]::time) / 60;
    IF mins > (CASE WHEN (private.day_plan(NEW.user_id, NEW.start_date)).workday THEN 240 ELSE 720 END) THEN
      RAISE EXCEPTION 'Lembur maksimal 4 jam di hari kerja dan 12 jam di hari libur.';
    END IF;$$);
