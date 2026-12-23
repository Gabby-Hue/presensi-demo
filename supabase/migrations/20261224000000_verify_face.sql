-- Cek wajah saat pindai, sebelum foto diambil, supaya wajah orang lain langsung ditolak di layar.
-- Trigger check_attendance_face tetap jadi penjaga terakhir saat absen disimpan.
-- Hanya membandingkan dengan wajah akun yang sedang login; NULL kalau belum terdaftar.
CREATE OR REPLACE FUNCTION public.verify_face(p_probe REAL[]) RETURNS REAL
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT sqrt(sum((a - b) ^ 2))::REAL
  FROM public.profiles p, unnest(p.face_descriptor, p_probe) AS t(a, b)
  WHERE p.id = auth.uid() AND cardinality(p_probe) = 128 AND p.face_descriptor IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.verify_face(REAL[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_face(REAL[]) TO authenticated;
