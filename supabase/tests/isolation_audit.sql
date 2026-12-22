-- Audit isolasi antar-PT. Jalankan utuh di SQL Editor; selalu berakhir error "HASIL: ..." sehingga tidak ada yang tersimpan.
-- Hasil aman: hanya baris 'secdef fn', 'anon fn', 'no RLS=-', 'open policies=-'. Baris "admin read X" / "UPDATE X" = bocor.
BEGIN;
CREATE TEMP TABLE r (k TEXT, v TEXT) ON COMMIT DROP;
GRANT ALL ON r TO authenticated;
INSERT INTO public.companies (id, name, plan_code) VALUES ('aaaaaaaa-0000-0000-0000-00000000000a', 'ZZ Audit A', 'starter');
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
VALUES ('aaaaaaaa-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-adm@audit.test', '', now(), now()),
       ('aaaaaaaa-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zz-emp@audit.test', '', now(), now());
INSERT INTO public.profiles (id, email, full_name, role, department, company_id) VALUES
 ('aaaaaaaa-0000-0000-0000-0000000000ad', 'zz-adm@audit.test', 'ZZ Adm', 'admin', 'HR', 'aaaaaaaa-0000-0000-0000-00000000000a'),
 ('aaaaaaaa-0000-0000-0000-0000000000e1', 'zz-emp@audit.test', 'ZZ Emp', 'employee', 'HR', 'aaaaaaaa-0000-0000-0000-00000000000a');
SET LOCAL ROLE authenticated;
DO $$
DECLARE who TEXT; uid UUID; t TEXT; n INT;
BEGIN
  FOREACH who IN ARRAY ARRAY['admin', 'employee'] LOOP
    uid := CASE who WHEN 'admin' THEN 'aaaaaaaa-0000-0000-0000-0000000000ad'::uuid ELSE 'aaaaaaaa-0000-0000-0000-0000000000e1'::uuid END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    EXECUTE 'SELECT count(*) FROM public.companies WHERE id <> ''aaaaaaaa-0000-0000-0000-00000000000a''' INTO n;
    IF n > 0 THEN INSERT INTO r VALUES (who || ' read companies', n::text); END IF;
    FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN pg_tables p ON p.tablename = c.table_name AND p.schemaname = 'public'
             WHERE c.table_schema = 'public' AND c.column_name = 'company_id' LOOP
      BEGIN
        EXECUTE format('SELECT count(*) FROM public.%I WHERE company_id IS DISTINCT FROM ''aaaaaaaa-0000-0000-0000-00000000000a''', t) INTO n;
        IF n > 0 THEN INSERT INTO r VALUES (who || ' read ' || t, n::text); END IF;
        EXECUTE format('WITH x AS (UPDATE public.%I SET company_id = company_id WHERE company_id IS DISTINCT FROM ''aaaaaaaa-0000-0000-0000-00000000000a'' RETURNING 1) SELECT count(*) FROM x', t) INTO n;
        IF n > 0 THEN INSERT INTO r VALUES (who || ' UPDATE ' || t, n::text); END IF;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
        WHEN others THEN INSERT INTO r VALUES (who || ' err ' || t, SQLERRM);
      END;
    END LOOP;
  END LOOP;
END $$;
RESET ROLE;
INSERT INTO r SELECT 'secdef fn', string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND has_function_privilege('authenticated', p.oid, 'EXECUTE');
INSERT INTO r SELECT 'anon fn', string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE');
INSERT INTO r SELECT 'no RLS', coalesce(string_agg(tablename, ', '), '-') FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity;
INSERT INTO r SELECT 'open policies', coalesce(string_agg(tablename || '.' || policyname, ', '), '-') FROM pg_policies
  WHERE schemaname = 'public' AND (qual = 'true' OR with_check = 'true') AND tablename <> 'plans';
DO $$ BEGIN RAISE EXCEPTION 'HASIL: %', (SELECT string_agg(k || '=' || v, ' | ') FROM r); END $$;
