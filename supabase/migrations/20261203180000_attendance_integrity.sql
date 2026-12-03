-- Absen, izin, dan profil menentukan gaji: aturannya ditegakkan di database, bukan hanya di aplikasi.

-- Salinan src/utils/holidays.ts (scripts/test-shifts.mjs memastikan keduanya sama).
CREATE TABLE private.national_holidays (d DATE PRIMARY KEY);
INSERT INTO private.national_holidays (d) VALUES
  ('2025-01-01'), ('2025-01-27'), ('2025-01-29'), ('2025-03-29'), ('2025-03-31'), ('2025-04-01'),
  ('2025-04-18'), ('2025-04-20'), ('2025-05-01'), ('2025-05-12'), ('2025-05-29'), ('2025-06-01'),
  ('2025-06-07'), ('2025-06-27'), ('2025-08-17'), ('2025-09-05'), ('2025-12-25'), ('2026-01-01'),
  ('2026-01-16'), ('2026-02-17'), ('2026-03-19'), ('2026-03-20'), ('2026-03-21'), ('2026-04-03'),
  ('2026-04-05'), ('2026-05-01'), ('2026-05-14'), ('2026-05-27'), ('2026-05-31'), ('2026-06-01'),
  ('2026-06-16'), ('2026-08-17'), ('2026-08-25'), ('2026-12-25'), ('2027-01-01'), ('2027-01-06'),
  ('2027-02-06'), ('2027-03-09'), ('2027-03-10'), ('2027-03-26'), ('2027-03-28'), ('2027-05-01'),
  ('2027-05-06'), ('2027-05-18'), ('2027-05-20'), ('2027-06-01'), ('2027-06-06'), ('2027-08-17'),
  ('2027-08-14'), ('2027-12-25');

-- Padanan scheduleFor() di src/utils/payroll.ts: hari kerja atau bukan, dan jam selesai bila shift malam.
CREATE FUNCTION private.day_plan(p_user UUID, p_date DATE, OUT workday BOOLEAN, OUT overnight_end TIMESTAMP)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.profiles;
  sw RECORD;
  sh public.shifts;
  dow TEXT := extract(dow FROM p_date)::int::text;
  planned TEXT;
  explicit_day BOOLEAN := false;
  is_off BOOLEAN := false;
  dur INT;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = p_user;
  -- 1. Tukar shift yang disetujui
  SELECT CASE WHEN s.requester_id = p_user THEN s.partner_shift_id ELSE s.requester_shift_id END AS sid,
         CASE WHEN s.requester_id = p_user THEN s.partner_off ELSE s.requester_off END AS off
  INTO sw FROM public.shift_swaps s
  WHERE s.status = 'approved' AND s.swap_date = p_date AND p_user IN (s.requester_id, s.partner_id)
  ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN
    is_off := sw.off;
    IF NOT is_off THEN
      SELECT * INTO sh FROM public.shifts WHERE id = sw.sid;
      explicit_day := sh.id IS NOT NULL;
    END IF;
  END IF;
  -- 2. Jadwal mingguan; shift yang sudah dihapus diabaikan. 3. Shift tetap (data lama).
  IF NOT is_off AND sh.id IS NULL THEN
    planned := p.shift_schedule ->> dow;
    IF planned = 'off' THEN
      is_off := true;
    ELSE
      SELECT * INTO sh FROM public.shifts WHERE id::text = planned;
      explicit_day := sh.id IS NOT NULL;
      IF sh.id IS NULL AND NOT (COALESCE(p.shift_schedule ? dow, false) AND planned IS NULL) THEN
        SELECT * INTO sh FROM public.shifts WHERE id = p.shift_id;
      END IF;
    END IF;
  END IF;
  workday := explicit_day OR (NOT is_off AND extract(isodow FROM p_date) < 6
    AND NOT EXISTS (SELECT 1 FROM private.national_holidays h WHERE h.d = p_date));
  IF sh.id IS NOT NULL THEN
    dur := COALESCE(p.work_minutes, (extract(epoch FROM sh.end_time::time - sh.start_time::time) / 60)::int);
    IF dur <= 0 THEN dur := dur + 1440; END IF;
    IF sh.start_time::time + make_interval(mins => dur) <= sh.start_time::time THEN
      overnight_end := p_date + sh.start_time::time + make_interval(mins => dur);
    END IF;
  END IF;
END $$;

-- Padanan leaveDaysUsed()/checkLeaveQuota(): pesan error bila kuota tidak cukup, selain itu NULL.
CREATE FUNCTION private.leave_quota_error(p_user UUID, p_start DATE, p_end DATE, p_half BOOLEAN)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  quota INT;
  y INT;
  need NUMERIC;
  used NUMERIC;
BEGIN
  SELECT leave_quota INTO quota FROM public.profiles WHERE id = p_user;
  FOR y IN extract(year FROM p_start)::int .. extract(year FROM p_end)::int LOOP
    SELECT count(*) * CASE WHEN p_half THEN 0.5 ELSE 1 END INTO need
    FROM generate_series(GREATEST(p_start, make_date(y, 1, 1)), LEAST(p_end, make_date(y, 12, 31)), interval '1 day') g
    WHERE (private.day_plan(p_user, g::date)).workday;
    SELECT COALESCE(sum(x.w), 0) INTO used FROM (
      SELECT g::date AS d, max(CASE WHEN a.reason ~* 'setengah\s*hari' THEN 0.5 ELSE 1 END) AS w
      FROM public.attendances a
      CROSS JOIN LATERAL generate_series(GREATEST(COALESCE(a.start_date, a.date), make_date(y, 1, 1)),
                                         LEAST(COALESCE(a.end_date, a.date), make_date(y, 12, 31)), interval '1 day') g
      WHERE a.user_id = p_user AND a.session_type = 'izin_sakit' AND a.approval_status <> 'rejected'
        AND a.status <> 'sakit' AND COALESCE(a.reason, '') !~ '\[(LEMBUR\]|TELAT|SAKIT)'
      GROUP BY 1
    ) x WHERE (private.day_plan(p_user, x.d)).workday;
    IF need > GREATEST(0, quota - used) THEN
      RETURN 'Kuota cuti tidak cukup: pengajuan ini butuh ' || need::float8 || ' hari di tahun ' || y
        || ', sisa kuota ' || GREATEST(0, quota - used)::float8 || ' hari. Hubungi admin bila perlu tambahan.';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION private.day_plan(UUID, DATE), private.leave_quota_error(UUID, DATE, DATE, BOOLEAN) FROM PUBLIC;

-- SECURITY DEFINER: perlu membaca skema private. auth.uid() tetap milik pemanggil.
CREATE OR REPLACE FUNCTION public.guard_attendance() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  now_wib TIMESTAMP := now() AT TIME ZONE 'Asia/Jakarta';
  today DATE := now_wib::date;
  ot TEXT[];
  mins INT;
  half BOOLEAN;
  msg TEXT;
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Izin yang sudah dijalani tidak boleh dihapus (kuota cuti akan kembali).
    IF OLD.session_type = 'izin_sakit' AND (OLD.approval_status <> 'approved' OR COALESCE(OLD.start_date, OLD.date) >= today) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Izin yang sudah berjalan hanya bisa dihapus oleh admin.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Kembali kerja lebih awal: sisa izin dipotong, hari yang sudah dijalani tetap tercatat.
    IF OLD.session_type = 'izin_sakit' AND OLD.approval_status = 'approved'
       AND (to_jsonb(NEW) - ARRAY['end_date', 'review_note']) = (to_jsonb(OLD) - ARRAY['end_date', 'review_note'])
       AND NEW.end_date >= today - 1 AND NEW.end_date >= OLD.start_date AND NEW.end_date < OLD.end_date THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Data presensi hanya bisa diubah oleh admin.';
  END IF;

  -- Jam selalu dari server, jam HP bisa diubah.
  NEW.clock_in_time := now();
  NEW.created_at := now();
  NEW.reviewed_by := NULL;
  NEW.reviewed_at := NULL;

  IF NEW.session_type <> 'izin_sakit' THEN
    -- Kemarin hanya untuk shift malam yang belum lewat jam selesai + tenggang 6 jam (OVERNIGHT_GRACE_MIN).
    IF NEW.date = today
       OR (NEW.date = today - 1 AND now_wib < (private.day_plan(NEW.user_id, NEW.date)).overnight_end + interval '6 hours') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Tanggal presensi tidak sesuai jadwal hari ini. Periksa tanggal di HP Anda lalu muat ulang aplikasi.';
  END IF;

  IF NEW.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'Pengajuan harus disetujui oleh admin.';
  END IF;
  NEW.start_date := COALESCE(NEW.start_date, NEW.date);
  NEW.end_date := COALESCE(NEW.end_date, NEW.start_date);
  NEW.reason := COALESCE(NEW.reason, '');
  IF NEW.end_date < NEW.start_date OR NEW.end_date - NEW.start_date > 365 THEN
    RAISE EXCEPTION 'Rentang tanggal pengajuan tidak valid.';
  END IF;

  IF NEW.reason LIKE '%[LEMBUR]%' THEN
    ot := regexp_match(NEW.reason, '^\[LEMBUR\] ((?:[01]\d|2[0-3]):[0-5]\d) - ((?:[01]\d|2[0-3]):[0-5]\d) \((\d{1,2}(?:\.\d)?) Jam\)');
    mins := extract(epoch FROM ot[2]::time - ot[1]::time) / 60;
    IF ot IS NULL OR mins <= 0 OR NEW.start_date <> NEW.end_date
       OR abs(ot[3]::numeric - GREATEST(0.5, round(mins / 60.0, 1))) > 0.1 THEN
      RAISE EXCEPTION 'Jam lembur tidak valid. Isi dengan format HH:MM, jam selesai setelah jam mulai.';
    END IF;
    RETURN NEW;
  END IF;

  half := NEW.reason ~* 'setengah\s*hari';
  IF (half OR NEW.reason LIKE '%[TELAT%') AND NEW.start_date <> NEW.end_date THEN
    RAISE EXCEPTION 'Izin telat dan izin setengah hari hanya untuk satu tanggal.';
  END IF;
  IF NEW.reason LIKE '%[TELAT%' OR NEW.status = 'sakit' OR NEW.reason LIKE '%[SAKIT%' THEN RETURN NEW; END IF;

  -- Dua pengajuan bersamaan tidak boleh sama-sama lolos.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));
  msg := private.leave_quota_error(NEW.user_id, NEW.start_date, NEW.end_date, half);
  IF msg IS NOT NULL THEN RAISE EXCEPTION '%', msg; END IF;
  RETURN NEW;
END $$;

-- Karyawan hanya boleh mengubah info pribadinya; kolom lain (termasuk yang ditambah nanti) milik admin.
CREATE OR REPLACE FUNCTION public.guard_profile_fields() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  own TEXT[] := ARRAY['phone_number', 'birth_date', 'address', 'emergency_contact', 'avatar_url', 'device_id', 'device_model'];
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW;
  END IF;
  IF NEW.role = 'superadmin' THEN
    RAISE EXCEPTION 'Tidak boleh membuat atau mengubah akun menjadi superadmin.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      RAISE EXCEPTION 'PT akun tidak bisa dipindah.';
    END IF;
    IF NOT public.is_admin() AND (
      (to_jsonb(NEW) - own) IS DISTINCT FROM (to_jsonb(OLD) - own)
      OR (OLD.device_id IS NOT NULL AND NEW.device_id IS DISTINCT FROM OLD.device_id)
    ) THEN
      RAISE EXCEPTION 'Data ini hanya bisa diubah oleh admin.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
