-- Account Manager ownership for clients (one AM per client)
-- Run in Supabase SQL Editor. Idempotent and safe for repeated execution.
--
-- Deleting the AM's profile leaves the client unassigned (SET NULL) instead of
-- deleting the client, unlike clients.sales_rep_id which cascades.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS account_manager_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clients_account_manager_id_fkey'
  ) THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_account_manager_id_fkey
      FOREIGN KEY (account_manager_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_clients_account_manager
  ON public.clients (account_manager_id);

NOTIFY pgrst, 'reload schema';
