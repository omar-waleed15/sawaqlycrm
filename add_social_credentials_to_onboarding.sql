-- =========================================================================
-- UPDATE: Add encrypted social_credentials column to client_onboarding
-- Run this script in the Supabase SQL Editor (https://supabase.com)
-- =========================================================================

ALTER TABLE public.client_onboarding
ADD COLUMN IF NOT EXISTS social_credentials jsonb DEFAULT '{}'::jsonb;
