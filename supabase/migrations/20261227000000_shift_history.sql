-- Perubahan jadwal shift hanya berlaku mulai hari diubah; tanggal sebelumnya tetap memakai jadwal lama.
-- profiles.shift_history: [{before, shift_id, schedule, shifts}] urut tanggal. Satu entri berlaku untuk tanggal
-- sebelum `before`, dan `shifts` menyimpan jam shift saat itu supaya ubah jam/hapus shift tidak mengubah masa lalu.
ALTER TABLE public.profiles ADD COLUMN shift_history JSONB NOT NULL DEFAULT '[]';

CREATE FUNCTION private.push_shift_history(p_history JSONB, p_shift UUID, p_schedule JSONB) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    -- Perubahan kedua di hari yang sama: jadwal sebelum hari ini sudah tersimpan
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(p_history) e WHERE e->>'before' = t.today) THEN p_history
    ELSE p_history || jsonb_build_object('before', t.today, 'shift_id', p_shift, 'schedule', p_schedule, 'shifts',
      (SELECT COALESCE(jsonb_agg(to_jsonb(s)), '[]') FROM public.shifts s
       WHERE s.id = p_shift OR EXISTS (SELECT 1 FROM jsonb_each_text(p_schedule) d WHERE d.value = s.id::text)))
  END
  FROM (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date::text AS today) t
$$;

CREATE FUNCTION private.keep_shift_history() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Riwayat hanya ditulis trigger (kedalaman > 1 = dari trigger shifts di bawah), bukan lewat API.
  IF auth.uid() IS NOT NULL AND pg_trigger_depth() = 1 THEN NEW.shift_history := OLD.shift_history; END IF;
  IF NEW.shift_id IS DISTINCT FROM OLD.shift_id OR NEW.shift_schedule IS DISTINCT FROM OLD.shift_schedule THEN
    NEW.shift_history := private.push_shift_history(NEW.shift_history, OLD.shift_id, OLD.shift_schedule);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_keep_shift_history BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.keep_shift_history();

-- Jam shift diubah atau shift dihapus: simpan dulu jadwal lama semua karyawan yang memakainya.
CREATE FUNCTION private.keep_shift_times() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (NEW.start_time, NEW.end_time, NEW.late_deadline) IS DISTINCT FROM (OLD.start_time, OLD.end_time, OLD.late_deadline) THEN
    UPDATE public.profiles p SET shift_history = private.push_shift_history(p.shift_history, p.shift_id, p.shift_schedule)
    WHERE p.shift_id = OLD.id OR strpos(p.shift_schedule::text, OLD.id::text) > 0;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_keep_shift_times BEFORE UPDATE OR DELETE ON public.shifts
  FOR EACH ROW EXECUTE FUNCTION private.keep_shift_times();

-- Shift menurut simpanan riwayat; bila tidak ada di sana, shift yang berlaku sekarang.
CREATE FUNCTION private.shift_at(p_entry JSONB, p_id TEXT) RETURNS public.shifts
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x FROM (
    SELECT jsonb_populate_record(NULL::public.shifts, e) AS x, 0 AS o FROM jsonb_array_elements(p_entry->'shifts') e WHERE e->>'id' = p_id
    UNION ALL
    SELECT s, 1 FROM public.shifts s WHERE s.id::text = p_id
  ) y ORDER BY o LIMIT 1
$$;

-- Sama seperti versi 20261203180000, ditambah langkah riwayat. Padanan scheduleFor() di src/utils/payroll.ts.
CREATE OR REPLACE FUNCTION private.day_plan(p_user UUID, p_date DATE, OUT workday BOOLEAN, OUT overnight_end TIMESTAMP)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.profiles;
  past JSONB;
  sw RECORD;
  sh public.shifts;
  dow TEXT := extract(dow FROM p_date)::int::text;
  planned TEXT;
  explicit_day BOOLEAN := false;
  is_off BOOLEAN := false;
  dur INT;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = p_user;
  -- 0. Tanggal sebelum perubahan memakai jadwal lama
  SELECT e INTO past FROM jsonb_array_elements(p.shift_history) e
  WHERE (e->>'before')::date > p_date ORDER BY e->>'before' LIMIT 1;
  IF past IS NOT NULL THEN
    p.shift_id := (past->>'shift_id')::uuid;
    p.shift_schedule := NULLIF(past->'schedule', 'null'::jsonb);
  END IF;
  -- 1. Tukar shift yang disetujui
  SELECT CASE WHEN s.requester_id = p_user THEN s.partner_shift_id ELSE s.requester_shift_id END AS sid,
         CASE WHEN s.requester_id = p_user THEN s.partner_off ELSE s.requester_off END AS off
  INTO sw FROM public.shift_swaps s
  WHERE s.status = 'approved' AND s.swap_date = p_date AND p_user IN (s.requester_id, s.partner_id)
  ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN
    is_off := sw.off;
    IF NOT is_off THEN
      sh := private.shift_at(past, sw.sid::text);
      explicit_day := sh.id IS NOT NULL;
    END IF;
  END IF;
  -- 2. Jadwal mingguan; shift yang sudah dihapus diabaikan. 3. Shift tetap (data lama).
  IF NOT is_off AND sh.id IS NULL THEN
    planned := p.shift_schedule ->> dow;
    IF planned = 'off' THEN
      is_off := true;
    ELSE
      sh := private.shift_at(past, planned);
      explicit_day := sh.id IS NOT NULL;
      IF sh.id IS NULL AND NOT (COALESCE(p.shift_schedule ? dow, false) AND planned IS NULL) THEN
        sh := private.shift_at(past, p.shift_id::text);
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

REVOKE ALL ON FUNCTION private.push_shift_history(JSONB, UUID, JSONB), private.shift_at(JSONB, TEXT),
  private.keep_shift_history(), private.keep_shift_times() FROM PUBLIC;

-- Peringkat karyawan juga menghitung hari yang sudah lewat, jadi butuh riwayatnya.
DROP FUNCTION public.company_colleagues();
CREATE FUNCTION public.company_colleagues()
RETURNS TABLE (id UUID, full_name TEXT, role TEXT, department TEXT, company_id UUID, avatar_url TEXT,
               shift_id UUID, shift_schedule JSONB, shift_history JSONB, work_minutes INTEGER, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.full_name, p.role, p.department, p.company_id, p.avatar_url,
         p.shift_id, p.shift_schedule, p.shift_history, p.work_minutes, p.created_at
  FROM public.profiles p WHERE p.company_id = public.my_company_id()
$$;
REVOKE ALL ON FUNCTION public.company_colleagues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_colleagues() TO authenticated;
