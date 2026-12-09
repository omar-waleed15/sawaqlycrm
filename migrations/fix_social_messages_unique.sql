-- Fix: DM messages never persisted.
-- The app upserts social_messages with ON CONFLICT (outstand_message_id), which Postgres
-- only accepts against a full (non-partial) unique constraint. Older setups created either
-- a partial unique index (WHERE outstand_message_id IS NOT NULL) or no index at all.
-- A plain UNIQUE constraint still allows any number of NULLs.

BEGIN;

-- 1. Remove duplicate rows (keep the earliest copy of each Outstand message).
DELETE FROM public.social_messages a
USING public.social_messages b
WHERE a.outstand_message_id IS NOT NULL
  AND a.outstand_message_id = b.outstand_message_id
  AND (a.created_at, a.id) > (b.created_at, b.id);

-- 2. Drop the partial index that ON CONFLICT cannot use.
DROP INDEX IF EXISTS public.idx_sm_outstand_msg_id;

-- 3. Add a real unique constraint.
ALTER TABLE public.social_messages
  DROP CONSTRAINT IF EXISTS social_messages_outstand_message_id_key;
ALTER TABLE public.social_messages
  ADD CONSTRAINT social_messages_outstand_message_id_key UNIQUE (outstand_message_id);

COMMIT;
