-- =========================================================================
-- CREATE: account manager workflow (step-by-step follow-up per client).
-- Additive: two new tables; nothing existing is changed.
--
-- workflow_step_templates: the agency's list of steps, editable by the Admin.
--   phase 'onboarding' runs once when a client starts; due_day = days after the start.
--   phase 'monthly' repeats every month for main accounts; due_day = days after the
--   1st of that month (35 = the 5th of the next month).
--   auto_rule lets the system tick a step by itself (e.g. 'brief' when the brief is done).
--   needs_date: the step is done by entering a date (e.g. the shooting date).
-- client_workflow_steps: one row per client, step and cycle
--   (cycle = 'onboarding', 'project', or a month 'YYYY-MM').
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.workflow_step_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phase TEXT NOT NULL CHECK (phase IN ('onboarding', 'monthly')),
  title_ar TEXT NOT NULL,
  title_en TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 0 CHECK (due_day BETWEEN -31 AND 90),
  auto_rule TEXT CHECK (auto_rule IN ('agreement', 'kickoff_meeting', 'brief', 'content_plan', 'posts_scheduled', 'report')),
  needs_date BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_workflow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  template_id UUID NOT NULL REFERENCES public.workflow_step_templates(id) ON DELETE CASCADE,
  cycle VARCHAR(10) NOT NULL,
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'skipped')),
  done_at TIMESTAMPTZ,
  done_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  auto_done BOOLEAN NOT NULL DEFAULT false,
  scheduled_date DATE,
  notes TEXT,
  reminded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (client_id, template_id, cycle)
);

CREATE INDEX IF NOT EXISTS idx_client_workflow_steps_due ON public.client_workflow_steps (status, due_date);
CREATE INDEX IF NOT EXISTS idx_client_workflow_steps_client ON public.client_workflow_steps (client_id, cycle);

-- Server-only access (service role), same as the other CRM tables.
ALTER TABLE public.workflow_step_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_workflow_steps ENABLE ROW LEVEL SECURITY;

-- The starting template; the Admin can rename, reorder, retime or turn off any step.
INSERT INTO public.workflow_step_templates (phase, title_ar, title_en, position, due_day, auto_rule, needs_date)
SELECT * FROM (VALUES
  ('onboarding', 'الاتفاق والعقد مع العميل', 'Agreement with the client', 1, 0, 'agreement', false),
  ('onboarding', 'اجتماع البداية مع العميل', 'Kickoff meeting', 2, 3, 'kickoff_meeting', false),
  ('onboarding', 'البريف', 'Brief', 3, 7, 'brief', false),
  ('monthly', 'خطة المحتوى للشهر', 'Content plan for the month', 4, 3, 'content_plan', false),
  ('monthly', 'تحديد مواعيد التصوير', 'Set the shooting dates', 5, 5, NULL, true),
  ('monthly', 'التصوير اتعمل', 'Shooting done', 6, 12, NULL, false),
  ('monthly', 'التصميم والمونتاج', 'Design and editing', 7, 18, NULL, false),
  ('monthly', 'موافقة العميل على المحتوى', 'Client approval', 8, 21, NULL, false),
  ('monthly', 'جدولة النشر', 'Schedule the posts', 9, 24, 'posts_scheduled', false),
  ('monthly', 'التقرير الشهري', 'Monthly report', 10, 35, 'report', false)
) AS v(phase, title_ar, title_en, position, due_day, auto_rule, needs_date)
WHERE NOT EXISTS (SELECT 1 FROM public.workflow_step_templates);
