-- Perubahan jam kantor (juga tambah, hapus, atau edit kantor) hanya berlaku mulai hari diubah.
-- Satu baris = jam semua kantor PT itu untuk tanggal sebelum `before`, urut dari yang terakhir diedit
-- (kantor pertama adalah patokan laporan, sama dengan getOfficeList di aplikasi).
CREATE TABLE public.office_hours_history (
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  before DATE NOT NULL,
  offices JSONB NOT NULL,
  PRIMARY KEY (company_id, before)
);
ALTER TABLE public.office_hours_history ENABLE ROW LEVEL SECURITY;
-- Tanpa policy tulis: hanya trigger di bawah yang mengisi.
CREATE POLICY office_hours_history_select ON public.office_hours_history FOR SELECT TO authenticated
  USING (public.is_superadmin() OR company_id = public.my_company_id());
REVOKE ALL ON public.office_hours_history FROM anon, authenticated;
GRANT SELECT ON public.office_hours_history TO authenticated;

CREATE FUNCTION private.keep_office_hours() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN c := NEW.company_id; ELSE c := OLD.company_id; END IF;
  -- BEFORE trigger: tabel masih berisi keadaan lama. Perubahan kedua di hari yang sama tidak menimpa.
  INSERT INTO public.office_hours_history (company_id, before, offices)
  SELECT c, (now() AT TIME ZONE 'Asia/Jakarta')::date,
         jsonb_agg(jsonb_build_object('id', o.id, 'work_start_time', o.work_start_time,
                     'work_end_time', o.work_end_time, 'late_deadline', o.late_deadline)
                   ORDER BY o.updated_at DESC)
  FROM public.office_settings o
  WHERE o.company_id = c AND EXISTS (SELECT 1 FROM public.companies WHERE id = c) -- PT sedang dihapus: lewati
  HAVING count(*) > 0
  ON CONFLICT DO NOTHING;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.keep_office_hours() FROM PUBLIC;
CREATE TRIGGER trg_keep_office_hours BEFORE INSERT OR UPDATE OR DELETE ON public.office_settings
  FOR EACH ROW EXECUTE FUNCTION private.keep_office_hours();
