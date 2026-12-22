-- Absen wajah (add-on 'face' per PT). Wajah disimpan sebagai 128 angka (descriptor face-api), bukan foto.
-- Pencocokan di server: klien mengirim face_probe, trigger menghitung jaraknya lalu membuangnya.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS face_descriptor REAL[];
ALTER TABLE public.attendances
  ADD COLUMN IF NOT EXISTS face_probe REAL[],
  ADD COLUMN IF NOT EXISTS face_distance REAL;

-- Karyawan boleh mendaftarkan wajah sekali; menggantinya harus lewat admin (sama seperti device_id).
CREATE OR REPLACE FUNCTION public.guard_profile_fields() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  own TEXT[] := ARRAY['phone_number', 'birth_date', 'address', 'emergency_contact', 'avatar_url', 'device_id', 'device_model', 'face_descriptor'];
BEGIN
  IF NEW.face_descriptor IS NOT NULL AND cardinality(NEW.face_descriptor) <> 128 THEN
    RAISE EXCEPTION 'Data wajah tidak valid.';
  END IF;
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
      OR (OLD.face_descriptor IS NOT NULL AND NEW.face_descriptor IS DISTINCT FROM OLD.face_descriptor)
    ) THEN
      RAISE EXCEPTION 'Data ini hanya bisa diubah oleh admin.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.check_attendance_face() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ref REAL[];
  probe REAL[] := NEW.face_probe;
BEGIN
  NEW.face_probe := NULL;
  NEW.face_distance := NULL;
  -- Dibaca lewat jsonb supaya tetap jalan sebelum migration paket (kolom addons) terpasang.
  IF auth.uid() IS NULL OR public.is_admin() OR NEW.session_type NOT IN ('masuk', 'pulang')
     OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = NEW.company_id AND COALESCE(to_jsonb(c) -> 'addons', '[]'::jsonb) ? 'face') THEN
    RETURN NEW;
  END IF;
  SELECT face_descriptor INTO ref FROM public.profiles WHERE id = NEW.user_id;
  IF ref IS NULL THEN
    RAISE EXCEPTION 'Daftarkan wajah Anda dulu di menu Profil.';
  END IF;
  IF cardinality(probe) IS DISTINCT FROM 128 THEN
    RAISE EXCEPTION 'Verifikasi wajah diperlukan untuk absen. Gunakan versi web terbaru.';
  END IF;
  SELECT sqrt(sum((a - b) ^ 2)) INTO NEW.face_distance FROM unnest(ref, probe) AS t(a, b);
  -- 0.5 lebih ketat dari saran face-api (0.6): lebih sering minta ulang, lebih susah ditembus orang lain.
  IF NEW.face_distance > 0.5 THEN
    RAISE EXCEPTION 'Wajah tidak cocok dengan data terdaftar. Coba lagi di tempat yang lebih terang.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_check_attendance_face ON public.attendances;
CREATE TRIGGER trg_check_attendance_face BEFORE INSERT ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.check_attendance_face();
