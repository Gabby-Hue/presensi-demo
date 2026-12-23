-- Identitas PT untuk halaman login: logo, nomor admin, dan kode link (?pt=kode).
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS admin_phone TEXT CHECK (admin_phone ~ '^[0-9+ -]{6,20}$');

-- Dibaca sebelum login, jadi hanya kolom publik yang keluar.
CREATE OR REPLACE FUNCTION public.company_branding(p_slug TEXT)
RETURNS TABLE (name TEXT, logo_url TEXT, admin_phone TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.name, c.logo_url, c.admin_phone FROM public.companies c WHERE c.slug = lower(p_slug)
$$;
REVOKE ALL ON FUNCTION public.company_branding(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_branding(TEXT) TO anon, authenticated;
