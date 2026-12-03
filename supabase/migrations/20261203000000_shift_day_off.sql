-- Hari libur di jadwal shift + tukar shift langsung ke admin.
-- profiles.shift_schedule: {"0".."6" (Minggu..Sabtu): shift_id | 'off' (libur) | null (jam kantor)}.
-- Alur tukar shift: pemohon mengajukan (pending_admin) -> admin memutuskan. Rekan diberi tahu dan
-- boleh menolak selama admin belum memutuskan.

-- Libur bisa ikut ditukar (shift_id NULL saja tidak cukup: itu juga berarti shift sudah dihapus).
ALTER TABLE public.shift_swaps
  ADD COLUMN IF NOT EXISTS requester_off BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS partner_off BOOLEAN NOT NULL DEFAULT false;

UPDATE public.shift_swaps SET status = 'pending_admin' WHERE status = 'pending_partner';
ALTER TABLE public.shift_swaps ALTER COLUMN status SET DEFAULT 'pending_admin';
ALTER TABLE public.shift_swaps DROP CONSTRAINT IF EXISTS shift_swaps_status_check;
ALTER TABLE public.shift_swaps ADD CONSTRAINT shift_swaps_status_check
  CHECK (status IN ('pending_admin', 'approved', 'rejected', 'cancelled'));

-- Karyawan tidak boleh menyetujui pengajuannya sendiri: pemohon hanya membatalkan, rekan hanya menolak.
CREATE OR REPLACE FUNCTION public.guard_shift_swap() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.requester_id = auth.uid() AND NEW.status = 'pending_admin' AND NEW.decided_by IS NULL
       AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.partner_id AND p.company_id = NEW.company_id) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'pending_admin'
       AND (to_jsonb(NEW) - ARRAY['status', 'decided_by', 'decided_at']) = (to_jsonb(OLD) - ARRAY['status', 'decided_by', 'decided_at'])
       AND ((auth.uid() = OLD.requester_id AND NEW.status = 'cancelled')
         OR (auth.uid() = OLD.partner_id AND NEW.status = 'rejected')) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Tukar shift hanya bisa diputuskan oleh admin.';
END $$;
DROP TRIGGER IF EXISTS trg_guard_shift_swap ON public.shift_swaps;
CREATE TRIGGER trg_guard_shift_swap BEFORE INSERT OR UPDATE OR DELETE ON public.shift_swaps
  FOR EACH ROW EXECUTE FUNCTION public.guard_shift_swap();

-- Notifikasi: pengajuan baru -> admin + rekan; keputusan -> kedua karyawan.
CREATE OR REPLACE FUNCTION private.on_shift_swap_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  req_name TEXT;
  par_name TEXT;
  tgl TEXT := to_char(NEW.swap_date, 'DD Mon YYYY');
BEGIN
  SELECT full_name INTO req_name FROM public.profiles WHERE id = NEW.requester_id;
  SELECT full_name INTO par_name FROM public.profiles WHERE id = NEW.partner_id;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.notifications (user_id, kind, title, body, url)
    SELECT p.id, 'swap_admin', 'Tukar shift menunggu persetujuan',
           COALESCE(req_name, '-') || ' mengajukan tukar shift dengan ' || COALESCE(par_name, '-') || ' tanggal ' || tgl || '.', '/'
    FROM public.profiles p WHERE p.role = 'admin' AND p.company_id IS NOT DISTINCT FROM NEW.company_id;
    INSERT INTO public.notifications (user_id, kind, title, body, url)
    VALUES (NEW.partner_id, 'swap_request', 'Anda diajukan tukar shift',
            COALESCE(req_name, 'Rekan') || ' mengajukan tukar shift dengan Anda tanggal ' || tgl || '. Bila keberatan, tolak di menu Pengajuan sebelum admin menyetujui.', '/');
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
    INSERT INTO public.notifications (user_id, kind, title, body, url)
    SELECT uid, 'swap_update',
           CASE WHEN NEW.status = 'approved' THEN 'Tukar shift disetujui' ELSE 'Tukar shift ditolak' END,
           'Tukar shift ' || COALESCE(req_name, '-') || ' dengan ' || COALESCE(par_name, '-') || ' tanggal ' || tgl ||
           CASE WHEN NEW.status = 'approved' THEN ' telah disetujui.' ELSE ' ditolak.' END, '/'
    FROM unnest(ARRAY[NEW.requester_id, NEW.partner_id]) AS uid;
  END IF;
  RETURN NEW;
END $$;

-- Pengingat absen: lewati hari libur shift.
CREATE OR REPLACE FUNCTION private.send_attendance_reminders()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  now_wib TIMESTAMP := (now() AT TIME ZONE 'Asia/Jakarta');
  r RECORD;
BEGIN
  FOR r IN
    WITH days AS (
      SELECT (now_wib::date - 1) AS d UNION ALL SELECT now_wib::date
    ),
    sched AS (
      SELECT p.id AS user_id, p.company_id, p.work_minutes, dd.d,
             COALESCE(
               sw.sid,
               CASE WHEN p.shift_schedule ? extract(dow FROM dd.d)::int::text
                     AND (p.shift_schedule ->> extract(dow FROM dd.d)::int::text IS NULL
                          OR EXISTS (SELECT 1 FROM public.shifts x WHERE x.id::text = p.shift_schedule ->> extract(dow FROM dd.d)::int::text))
                    THEN NULLIF(p.shift_schedule ->> extract(dow FROM dd.d)::int::text, '')::uuid
                    ELSE p.shift_id END
             ) AS sid,
             (sw.sid IS NOT NULL OR p.shift_schedule ? extract(dow FROM dd.d)::int::text) AS explicit_day,
             COALESCE(sw.sid IS NULL AND (sw.off OR p.shift_schedule ->> extract(dow FROM dd.d)::int::text = 'off'), false) AS is_off
      FROM public.profiles p
      CROSS JOIN days dd
      LEFT JOIN LATERAL (
        SELECT CASE WHEN s.requester_id = p.id THEN s.partner_shift_id ELSE s.requester_shift_id END AS sid,
               CASE WHEN s.requester_id = p.id THEN s.partner_off ELSE s.requester_off END AS off
        FROM public.shift_swaps s
        WHERE s.status = 'approved' AND s.swap_date = dd.d AND (s.requester_id = p.id OR s.partner_id = p.id)
        ORDER BY s.created_at DESC LIMIT 1
      ) sw ON true
      WHERE p.role = 'employee'
    ),
    timed AS (
      SELECT s.user_id, s.d, s.work_minutes,
             COALESCE(sh.start_time, o.work_start_time, '08:00') AS st,
             COALESCE(sh.end_time, o.work_end_time, '17:00') AS et,
             NOT s.is_off AND ((sh.id IS NOT NULL AND s.explicit_day) OR extract(isodow FROM s.d) < 6) AS workday
      FROM sched s
      LEFT JOIN public.shifts sh ON sh.id = s.sid
      LEFT JOIN LATERAL (
        SELECT work_start_time, work_end_time FROM public.office_settings os
        WHERE os.company_id IS NOT DISTINCT FROM s.company_id ORDER BY os.updated_at LIMIT 1
      ) o ON true
    )
    SELECT t.user_id, t.d,
           (t.d + t.st::time) AS start_at,
           CASE WHEN t.work_minutes IS NOT NULL THEN (t.d + t.st::time) + make_interval(mins => t.work_minutes)
                ELSE (t.d + t.et::time) + CASE WHEN t.et::time <= t.st::time THEN interval '1 day' ELSE interval '0' END
           END AS end_at,
           t.workday
    FROM timed t
  LOOP
    CONTINUE WHEN NOT r.workday;
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.user_id = r.user_id AND a.session_type = 'izin_sakit' AND a.approval_status = 'approved'
        AND a.reason NOT LIKE '[LEMBUR]%' AND a.reason NOT LIKE '[TELAT%'
        AND r.d BETWEEN COALESCE(a.start_date, a.date) AND COALESCE(a.end_date, a.date)
    );

    IF now_wib BETWEEN r.start_at - interval '15 minutes' AND r.start_at
       AND NOT EXISTS (SELECT 1 FROM public.attendances a WHERE a.user_id = r.user_id AND a.date = r.d AND a.session_type = 'masuk') THEN
      INSERT INTO public.notifications (user_id, kind, title, body, url, dedup_key)
      VALUES (r.user_id, 'remind_in', 'Jangan lupa absen masuk',
              'Jam masuk Anda pukul ' || to_char(r.start_at, 'HH24:MI') || ' WIB.', '/', 'in:' || r.user_id || ':' || r.d)
      ON CONFLICT (dedup_key) DO NOTHING;
    END IF;

    IF now_wib BETWEEN r.end_at + interval '30 minutes' AND r.end_at + interval '60 minutes'
       AND EXISTS (SELECT 1 FROM public.attendances a WHERE a.user_id = r.user_id AND a.date = r.d AND a.session_type = 'masuk')
       AND NOT EXISTS (SELECT 1 FROM public.attendances a WHERE a.user_id = r.user_id AND a.date = r.d AND a.session_type = 'pulang') THEN
      INSERT INTO public.notifications (user_id, kind, title, body, url, dedup_key)
      VALUES (r.user_id, 'remind_out', 'Belum absen pulang',
              'Jam kerja Anda selesai pukul ' || to_char(r.end_at, 'HH24:MI') || ' WIB. Jangan lupa absen pulang.', '/', 'out:' || r.user_id || ':' || r.d)
      ON CONFLICT (dedup_key) DO NOTHING;
    END IF;
  END LOOP;
END $$;
