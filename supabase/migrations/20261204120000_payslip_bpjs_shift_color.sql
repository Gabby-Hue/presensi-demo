-- Slip gaji: rincian pendapatan tambahan, BPJS otomatis, dan warna shift pilihan admin.
-- Jalankan setelah 20261203200000_payslip_cuts.sql. Data lama tidak berubah.

-- bpjs: persen yang dipotong dari gaji karyawan ini tiap bulan, mis. {"kes": 1, "jht": 2, "jp": 1}. Kosong = tidak dipotong.
-- drafts: isian slip per bulan yang disimpan tapi belum final, {"2026-11": {"adds": [], "cuts": [], "note": ""}}.
ALTER TABLE public.salaries
  ADD COLUMN IF NOT EXISTS bpjs JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(bpjs) = 'object'),
  ADD COLUMN IF NOT EXISTS drafts JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(drafts) = 'object');

-- Rincian [{"label": text, "amount": number}]. Jumlah adds tetap di bonus, jumlah cuts tetap di other_cut, jadi rumus total tidak berubah.
ALTER TABLE public.payslips
  ADD COLUMN IF NOT EXISTS adds JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(adds) = 'array');

-- Nama warna dari src/utils/shifts.ts (SHIFT_COLOR_KEYS). NULL = belum dipilih.
ALTER TABLE public.shifts ADD COLUMN IF NOT EXISTS color TEXT;
-- Shift lama dikunci ke warna yang sudah terlihat sekarang, supaya mengganti satu warna tidak menggeser warna lain.
UPDATE public.shifts s SET color = (ARRAY['biru', 'kuning', 'oranye', 'hijau', 'ungu', 'toska', 'cokelat', 'abu'])[(r.n - 1) % 8 + 1]
FROM (SELECT id, row_number() OVER (PARTITION BY company_id, department ORDER BY start_time, created_at) AS n FROM public.shifts) r
WHERE r.id = s.id AND s.color IS NULL;
