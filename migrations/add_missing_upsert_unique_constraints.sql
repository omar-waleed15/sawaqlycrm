-- The server saves these tables with upsert(..., { onConflict: ... }), which Postgres only
-- accepts when a matching unique constraint exists. Without them every save fails with
-- "there is no unique or exclusion constraint matching the ON CONFLICT specification".
--   client_onboarding  (client_id)                -> closed-client onboarding form
--   client_reports     (client_id, report_month)  -> monthly client reports
--   role_descriptions  (role_key)                 -> role descriptions
-- Safe to run more than once.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_onboarding_client_id_key') THEN
    ALTER TABLE public.client_onboarding
      ADD CONSTRAINT client_onboarding_client_id_key UNIQUE (client_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_reports_client_id_report_month_key') THEN
    ALTER TABLE public.client_reports
      ADD CONSTRAINT client_reports_client_id_report_month_key UNIQUE (client_id, report_month);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'role_descriptions_role_key_key') THEN
    ALTER TABLE public.role_descriptions
      ADD CONSTRAINT role_descriptions_role_key_key UNIQUE (role_key);
  END IF;
END $$;
