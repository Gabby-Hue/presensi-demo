-- Notifikasi HP membuka tab yang sesuai, bukan selalu halaman awal. Daftarnya sama dengan TAB_OF di ui/NotificationBell.tsx.
CREATE OR REPLACE FUNCTION private.on_notification_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cfg RECORD;
BEGIN
  SELECT * INTO cfg FROM private.push_config WHERE id = 1;
  PERFORM net.http_post(
    url := cfg.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.push_secret),
    body := jsonb_build_object('user_id', NEW.user_id, 'title', NEW.title, 'body', NEW.body, 'url', CASE
      WHEN NEW.kind IN ('leave_new', 'swap_admin') THEN '/#approval'
      WHEN NEW.kind IN ('leave_decided', 'swap_request', 'swap_update') THEN '/#izin'
      WHEN NEW.kind = 'payslip' THEN '/#slip'
      WHEN NEW.kind IN ('remind_in', 'remind_out') THEN '/#presensi'
      ELSE COALESCE(NEW.url, '/') END)
  );
  RETURN NEW;
END $$;
