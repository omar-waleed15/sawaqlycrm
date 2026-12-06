-- Dynamic CRM Feature Access Control storage
-- Uses system_settings for atomic JSON policy persistence (same pattern as social_credentials_access & global_default_brief_questions)
-- Plus an optional audit log table for tracking Owner permission changes.

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feature_access_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  changed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL DEFAULT 'update_policy',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_access_audit_logs ENABLE ROW LEVEL SECURITY;

-- Restrict direct client writes on system_settings to owners (backend uses supabaseAdmin service role)
DROP POLICY IF EXISTS "Allow authenticated read and write on system_settings" ON system_settings;

DROP POLICY IF EXISTS "Allow authenticated read on system_settings" ON system_settings;
CREATE POLICY "Allow authenticated read on system_settings"
  ON system_settings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow owner write on system_settings" ON system_settings;
CREATE POLICY "Allow owner write on system_settings"
  ON system_settings
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'owner'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'owner'
    )
  );

DROP POLICY IF EXISTS "Allow owner read on feature_access_audit_logs" ON feature_access_audit_logs;
CREATE POLICY "Allow owner read on feature_access_audit_logs"
  ON feature_access_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'owner'
    )
  );

NOTIFY pgrst, 'reload schema';
