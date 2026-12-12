-- =========================================================================
-- CREATE: Monthly KPI targets per client (set by the Owner)
-- Additive only: a new table, nothing existing is changed.
-- The backend reads and writes it with the service role; RLS stays on with
-- no public policies, so browsers cannot reach it directly.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.client_kpi_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  month VARCHAR(7) NOT NULL,                 -- 'YYYY-MM'
  target_reach INTEGER CHECK (target_reach IS NULL OR target_reach >= 0),
  target_follower_growth INTEGER CHECK (target_follower_growth IS NULL OR target_follower_growth >= 0),
  target_interactions INTEGER CHECK (target_interactions IS NULL OR target_interactions >= 0),
  target_views INTEGER CHECK (target_views IS NULL OR target_views >= 0),
  target_messages INTEGER CHECK (target_messages IS NULL OR target_messages >= 0),
  notes TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (client_id, month)
);

ALTER TABLE public.client_kpi_targets ENABLE ROW LEVEL SECURITY;
