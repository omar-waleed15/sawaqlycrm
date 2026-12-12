-- =========================================================================
-- ADD: clients.engagement_type — a won client is a main (retainer) account
-- or a one-off project. Additive: existing clients become 'account'.
-- =========================================================================

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS engagement_type TEXT NOT NULL DEFAULT 'account'
  CHECK (engagement_type IN ('account', 'project'));
