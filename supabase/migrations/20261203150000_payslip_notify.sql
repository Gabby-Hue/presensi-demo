-- Notifikasi saat slip gaji difinalkan. Nominal sengaja tidak ditulis: notifikasi bisa terbaca di layar kunci.
CREATE OR REPLACE FUNCTION private.on_payslip_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.notifications (user_id, kind, title, body, url)
  VALUES (NEW.user_id, 'payslip', 'Slip gaji sudah terbit',
          'Slip gaji periode ' || right(NEW.month, 2) || '/' || left(NEW.month, 4) || ' bisa dilihat di Profil.', '/');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payslips_notify ON public.payslips;
CREATE TRIGGER payslips_notify AFTER INSERT ON public.payslips
  FOR EACH ROW EXECUTE FUNCTION private.on_payslip_insert();
