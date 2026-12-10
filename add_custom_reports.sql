-- Custom Report Builder Schema for Sawaqly CRM
-- Run in Supabase SQL Editor. Idempotent and safe for repeated execution.

CREATE TABLE IF NOT EXISTS public.client_custom_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  title text NOT NULL,
  report_month text,
  period_since timestamptz NOT NULL,
  period_until timestamptz NOT NULL,
  language text NOT NULL DEFAULT 'en',
  is_template boolean NOT NULL DEFAULT false,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  manual_metrics_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ccr_client_created
  ON public.client_custom_reports (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ccr_template
  ON public.client_custom_reports (is_template, created_at DESC);

-- Only the CRM server (service role) reads and writes this table, like clients and client_reports,
-- so row level security is on with no policies for browser sessions.
ALTER TABLE public.client_custom_reports ENABLE ROW LEVEL SECURITY;
