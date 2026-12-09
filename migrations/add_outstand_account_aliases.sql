-- Outstand can hold more than one account record for the same Facebook/Instagram page
-- (for example after a page is reconnected). Each one has its own Outstand ID, and DMs,
-- comments and webhooks may arrive on any of them. The CRM keeps one row per page and
-- stores the extra Outstand IDs here so every lookup can resolve them to that row.

ALTER TABLE public.client_social_accounts
  ADD COLUMN IF NOT EXISTS outstand_account_aliases text[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_csa_outstand_aliases
  ON public.client_social_accounts USING gin (outstand_account_aliases);

CREATE INDEX IF NOT EXISTS idx_csa_platform_page
  ON public.client_social_accounts (platform, account_id);
