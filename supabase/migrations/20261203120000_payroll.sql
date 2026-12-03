-- Payroll: data gaji, aturan potongan/lembur per PT, dan slip gaji yang sudah difinalkan.
-- Gaji sengaja di tabel terpisah: profiles bisa dibaca semua rekan satu PT.

CREATE TABLE public.salaries (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  base BIGINT NOT NULL DEFAULT 0 CHECK (base >= 0),
  allowance BIGINT NOT NULL DEFAULT 0 CHECK (allowance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.payroll_rules (
  company_id UUID PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  alpha_per_day BIGINT NOT NULL DEFAULT 0 CHECK (alpha_per_day >= 0),
  late_per_event BIGINT NOT NULL DEFAULT 0 CHECK (late_per_event >= 0),
  overtime_per_hour BIGINT NOT NULL DEFAULT 0 CHECK (overtime_per_hour >= 0)
);

-- Salinan angka saat difinalkan; tidak ikut berubah bila jadwal/absen/aturan diubah belakangan.
CREATE TABLE public.payslips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL, -- slip tetap ada walau akun dihapus
  user_name TEXT NOT NULL,
  department TEXT,
  month TEXT NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  attendance JSONB NOT NULL,
  base BIGINT NOT NULL CHECK (base >= 0),
  allowance BIGINT NOT NULL CHECK (allowance >= 0),
  overtime BIGINT NOT NULL CHECK (overtime >= 0),
  bonus BIGINT NOT NULL CHECK (bonus >= 0),
  alpha_cut BIGINT NOT NULL CHECK (alpha_cut >= 0),
  late_cut BIGINT NOT NULL CHECK (late_cut >= 0),
  other_cut BIGINT NOT NULL CHECK (other_cut >= 0),
  note TEXT,
  total BIGINT GENERATED ALWAYS AS (base + allowance + overtime + bonus - alpha_cut - late_cut - other_cut) STORED CHECK (total >= 0),
  finalized_by UUID DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, month)
);
CREATE INDEX payslips_company_month ON public.payslips (company_id, month);

ALTER TABLE public.salaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salaries, public.payroll_rules, public.payslips FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.salaries, public.payroll_rules TO authenticated;
-- Tanpa UPDATE: slip final hanya bisa dibatalkan (hapus) lalu difinalkan ulang.
GRANT SELECT, INSERT, DELETE ON public.payslips TO authenticated;

CREATE POLICY salaries_admin ON public.salaries FOR ALL TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK ((public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = salaries.user_id AND p.company_id = salaries.company_id));
CREATE POLICY payroll_rules_admin ON public.payroll_rules FOR ALL TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
  WITH CHECK (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));
CREATE POLICY payslips_select ON public.payslips FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));
CREATE POLICY payslips_insert ON public.payslips FOR INSERT TO authenticated
  WITH CHECK ((public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()))
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = payslips.user_id AND p.company_id = payslips.company_id));
CREATE POLICY payslips_delete ON public.payslips FOR DELETE TO authenticated
  USING (public.is_superadmin() OR (public.is_admin() AND company_id = public.my_company_id()));

-- Absen menentukan gaji: karyawan tidak boleh menyetujui pengajuannya sendiri atau mengubah/menghapus absen.
CREATE OR REPLACE FUNCTION public.guard_attendance() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.session_type <> 'izin_sakit' OR NEW.approval_status = 'pending') THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' AND OLD.session_type = 'izin_sakit' THEN RETURN OLD; END IF; -- membatalkan pengajuan
  RAISE EXCEPTION 'Data presensi hanya bisa diubah oleh admin.';
END $$;
DROP TRIGGER IF EXISTS trg_guard_attendance ON public.attendances;
CREATE TRIGGER trg_guard_attendance BEFORE INSERT OR UPDATE OR DELETE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance();
