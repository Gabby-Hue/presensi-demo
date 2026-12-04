-- Rincian potongan lain per slip (BPJS, PPh 21, dst): [{"label": text, "amount": number}]. Jumlahnya tetap di other_cut.
ALTER TABLE public.payslips ADD COLUMN IF NOT EXISTS cuts JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cuts) = 'array');
