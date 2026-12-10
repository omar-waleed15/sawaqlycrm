-- Team Models Contact Directory Schema for Sawaqly CRM
-- Run in Supabase SQL Editor. Idempotent and safe for repeated execution.

CREATE TABLE IF NOT EXISTS public.team_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  notes text,
  cover_photo_url text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.team_model_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id uuid NOT NULL REFERENCES public.team_models(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  public_url text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_models_created
  ON public.team_models (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_model_photos_model
  ON public.team_model_photos (model_id, is_primary DESC, sort_order ASC, created_at ASC);

-- Only the CRM server (service role) reads and writes these tables, matching clients and reports.
ALTER TABLE public.team_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_model_photos ENABLE ROW LEVEL SECURITY;
