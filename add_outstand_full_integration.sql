-- Full Outstand.so Integration Migration for Sawaqly CRM
-- Run in Supabase SQL Editor. Idempotent and safe for repeated execution.

-- 1. Extend client_social_accounts
-- client_id is temporarily nullable ONLY while a synced Outstand account awaits assignment to a CRM client record.
ALTER TABLE public.client_social_accounts
  ALTER COLUMN client_id DROP NOT NULL;

ALTER TABLE public.client_social_accounts
  ADD COLUMN IF NOT EXISTS outstand_account_id text,
  ADD COLUMN IF NOT EXISTS org_id text,
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS username text,
  ADD COLUMN IF NOT EXISTS nickname text,
  ADD COLUMN IF NOT EXISTS account_type text,
  ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS has_messaging_scope boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS token_status text DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS token_error text,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_import_at timestamptz,
  ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csa_outstand_account_id
  ON public.client_social_accounts (outstand_account_id)
  WHERE outstand_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_csa_client_id
  ON public.client_social_accounts (client_id);

-- 2. Extend client_social_analytics_daily
ALTER TABLE public.client_social_analytics_daily
  ALTER COLUMN client_id DROP NOT NULL;

ALTER TABLE public.client_social_analytics_daily
  ADD COLUMN IF NOT EXISTS social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS views int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS saves int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_interactions int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS accounts_engaged int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS followers_gained int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS followers_lost int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_follower_change int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS following_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS posts_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reels_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stories_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS story_views int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS story_interactions int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS demographics_json jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS platform_specific_json jsonb DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csad_account_date_platform
  ON public.client_social_analytics_daily (account_id, record_date, platform);

CREATE INDEX IF NOT EXISTS idx_csad_client_date
  ON public.client_social_analytics_daily (client_id, record_date DESC);

-- 3. Extend client_social_posts
ALTER TABLE public.client_social_posts
  ALTER COLUMN client_id DROP NOT NULL;

ALTER TABLE public.client_social_posts
  ADD COLUMN IF NOT EXISTS social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS content_id uuid REFERENCES public.contents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS outstand_post_id text,
  ADD COLUMN IF NOT EXISTS post_type text DEFAULT 'post',
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'outstand',
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS reach int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS impressions int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shares_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS saves_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS engagement_rate numeric(8,4),
  ADD COLUMN IF NOT EXISTS total_plays int4,
  ADD COLUMN IF NOT EXISTS replays int4,
  ADD COLUMN IF NOT EXISTS avg_watch_time_ms int4,
  ADD COLUMN IF NOT EXISTS total_watch_time_ms bigint,
  ADD COLUMN IF NOT EXISTS followers_gained int4,
  ADD COLUMN IF NOT EXISTS analytics_json jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_metrics_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS story_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csp_account_post_id
  ON public.client_social_posts (account_id, post_id);

CREATE INDEX IF NOT EXISTS idx_csp_client_posted_at
  ON public.client_social_posts (client_id, posted_at DESC);

-- 4. Extend contents for Content Hub multi-platform scheduling
ALTER TABLE public.contents
  ADD COLUMN IF NOT EXISTS outstand_post_id text,
  ADD COLUMN IF NOT EXISTS target_account_ids jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS publish_mode text DEFAULT 'crm_only',
  ADD COLUMN IF NOT EXISTS publish_status text DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS publish_results jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS first_comment text,
  ADD COLUMN IF NOT EXISTS process_media boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS network_options jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS media_alt_texts jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by uuid;

CREATE INDEX IF NOT EXISTS idx_contents_outstand_post_id
  ON public.contents (outstand_post_id)
  WHERE outstand_post_id IS NOT NULL;

-- 5. Extend client_reports for Outstand monthly report sync
ALTER TABLE public.client_reports
  ADD COLUMN IF NOT EXISTS follower_growth int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS followers_total int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reach int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS likes int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comments_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shares_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS saves_count int4 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS synced_from_outstand_at timestamptz,
  ADD COLUMN IF NOT EXISTS sync_source text DEFAULT 'manual';

-- 6. Social Conversations (DM Inbox Threads)
CREATE TABLE IF NOT EXISTS public.social_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outstand_conversation_id text NOT NULL UNIQUE,
  social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  outstand_account_id text NOT NULL,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  network text NOT NULL,
  participant_id text,
  participant_username text,
  participant_name text,
  participant_avatar_url text,
  status text DEFAULT 'open',
  unread_count int4 DEFAULT 0,
  last_message_preview text,
  last_message_at timestamptz,
  last_inbound_at timestamptz,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.social_conversations DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_sc_client_last_msg
  ON public.social_conversations (client_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_sc_account_last_msg
  ON public.social_conversations (outstand_account_id, last_message_at DESC);

-- 7. Social Messages (DM Timeline including webhook-captured native_app messages)
CREATE TABLE IF NOT EXISTS public.social_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_uuid uuid NOT NULL REFERENCES public.social_conversations(id) ON DELETE CASCADE,
  outstand_conversation_id text NOT NULL,
  outstand_message_id text,
  platform_message_id text,
  direction text NOT NULL,
  source text DEFAULT 'api',
  status text DEFAULT 'received',
  content text,
  attachments jsonb DEFAULT '[]'::jsonb,
  cached_media_urls jsonb DEFAULT '[]'::jsonb,
  story_ref jsonb,
  quick_replies jsonb,
  buttons jsonb,
  reaction text,
  error_message text,
  scheduled_at timestamptz,
  sent_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.social_messages DISABLE ROW LEVEL SECURITY;

-- Full (non-partial) unique constraint: required by ON CONFLICT (outstand_message_id) upserts.
ALTER TABLE public.social_messages
  DROP CONSTRAINT IF EXISTS social_messages_outstand_message_id_key;
ALTER TABLE public.social_messages
  ADD CONSTRAINT social_messages_outstand_message_id_key UNIQUE (outstand_message_id);

CREATE INDEX IF NOT EXISTS idx_sm_conv_created
  ON public.social_messages (conversation_uuid, created_at ASC);

-- 8. Social Comments (Comment Moderation Feed + Comment-to-DM)
CREATE TABLE IF NOT EXISTS public.social_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outstand_account_id text NOT NULL,
  social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  network text NOT NULL,
  outstand_post_id text,
  platform_post_id text NOT NULL,
  comment_id text NOT NULL,
  parent_comment_id text,
  is_live boolean DEFAULT false,
  author_id text,
  author_username text,
  author_name text,
  text text,
  is_hidden boolean DEFAULT false,
  is_deleted boolean DEFAULT false,
  private_reply_sent boolean DEFAULT false,
  private_reply_conversation_id text,
  replied_count int4 DEFAULT 0,
  status text DEFAULT 'open',
  commented_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  UNIQUE (outstand_account_id, comment_id)
);
ALTER TABLE public.social_comments DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_scomm_client_date
  ON public.social_comments (client_id, commented_at DESC);

-- 9. Moderator Reply Audit Log
CREATE TABLE IF NOT EXISTS public.social_reply_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reply_kind text NOT NULL,
  network text NOT NULL,
  target_id text NOT NULL,
  outstand_account_id text,
  body_preview text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.social_reply_logs DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_srl_user_date
  ON public.social_reply_logs (user_id, created_at DESC);

-- 10. Outstand Historical Import Jobs
CREATE TABLE IF NOT EXISTS public.social_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outstand_import_id text NOT NULL UNIQUE,
  social_account_uuid uuid REFERENCES public.client_social_accounts(id) ON DELETE CASCADE,
  outstand_account_id text NOT NULL,
  since timestamptz,
  until timestamptz,
  post_limit int4,
  status text DEFAULT 'queued',
  imported_count int4 DEFAULT 0,
  skipped_count int4 DEFAULT 0,
  failed_count int4 DEFAULT 0,
  error text,
  triggered_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  completed_at timestamptz
);
ALTER TABLE public.social_import_jobs DISABLE ROW LEVEL SECURITY;

-- 11. Webhook Event Idempotency Log
CREATE TABLE IF NOT EXISTS public.social_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  payload_hash text NOT NULL,
  payload jsonb NOT NULL,
  processed boolean DEFAULT false,
  error text,
  received_at timestamptz DEFAULT now(),
  UNIQUE (event_type, payload_hash)
);
ALTER TABLE public.social_webhook_events DISABLE ROW LEVEL SECURITY;
