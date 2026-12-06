-- Additive Multi-Account Month-to-Month Social Analytics Migration
-- Run in Supabase SQL Editor. Idempotent and safe for repeated execution.

CREATE TABLE IF NOT EXISTS public.client_social_monthly_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  platform text NOT NULL,
  month_key text NOT NULL, -- 'YYYY-MM'
  month_start date NOT NULL,
  month_end date NOT NULL,
  followers_count int4 DEFAULT 0,
  following_count int4 DEFAULT 0,
  followers_gained int4 DEFAULT 0,
  followers_lost int4 DEFAULT 0,
  net_follower_change int4 DEFAULT 0,
  views int4 DEFAULT 0,
  impressions int4 DEFAULT 0,
  reach int4 DEFAULT 0,
  total_interactions int4 DEFAULT 0,
  likes int4 DEFAULT 0,
  comments_count int4 DEFAULT 0,
  shares int4 DEFAULT 0,
  saves int4 DEFAULT 0,
  engagement_rate numeric(8,4) DEFAULT 0,
  posts_count int4 DEFAULT 0,
  reels_count int4 DEFAULT 0,
  stories_count int4 DEFAULT 0,
  carousels_count int4 DEFAULT 0,
  videos_count int4 DEFAULT 0,
  messages_received int4 DEFAULT 0,
  metrics_json jsonb DEFAULT '{}'::jsonb,
  synced_at timestamptz DEFAULT now()
);

ALTER TABLE public.client_social_monthly_metrics DISABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csmm_account_month_platform
  ON public.client_social_monthly_metrics (account_id, month_key, platform);

CREATE INDEX IF NOT EXISTS idx_csmm_client_month
  ON public.client_social_monthly_metrics (client_id, month_key DESC);
