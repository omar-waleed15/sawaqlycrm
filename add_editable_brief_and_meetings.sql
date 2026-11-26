-- =========================================================================
-- UPDATE: Editable Client Brief Questions (Global, Per-Client, Pre-Meeting)
-- Run this script in the Supabase SQL Editor (https://supabase.com)
-- =========================================================================

-- 1. Extend client_onboarding to hold per-client brief_questions & brief_answers
ALTER TABLE public.client_onboarding
ADD COLUMN IF NOT EXISTS brief_questions jsonb DEFAULT NULL,
ADD COLUMN IF NOT EXISTS brief_answers jsonb DEFAULT '{}'::jsonb;

-- 2. Snapshot default 13 questions onto EXISTING client_onboarding rows
--    so future global template edits only affect new clients while existing
--    clients preserve their current questions and answers intact.
UPDATE public.client_onboarding
SET brief_questions = '[
  {"id":"q_business_name","label_en":"Business Name","label_ar":"اسم النشاط التجاري (Business Name)","placeholder_en":"e.g. Acme Agency","placeholder_ar":"أدخل اسم النشاط التجاري...","type":"text","required":true,"is_active":true,"is_system":true,"legacy_binding":"client_overview.business_name","sort_order":0},
  {"id":"q_business_description","label_en":"Business Description","label_ar":"وصف النشاط التجاري (Business Description)","placeholder_en":"Brief description of the business...","placeholder_ar":"ملخص قصير عن النشاط التجاري وشغفه...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"client_overview.business_description","sort_order":1},
  {"id":"q_what_business_does","label_en":"What the Business Does","label_ar":"ماذا يقدم أو يفعل البزنس؟ (What the Business Does)","placeholder_en":"Detail what the business specializes in and how it operates...","placeholder_ar":"اشرح بالتفصيل ماذا يفعل النشاط التجاري وكيف يخدم عملائه...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.description","sort_order":2},
  {"id":"q_products_services","label_en":"Products / Services Offered","label_ar":"المنتجات أو الخدمات المعروضة (Products or Services Offered)","placeholder_en":"List the main products or services offered...","placeholder_ar":"اذكر المنتجات أو الخدمات الرئيسية التي يقدمها البزنس...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.products","sort_order":3},
  {"id":"q_usp","label_en":"Unique Selling Proposition (USP)","label_ar":"الميزة التنافسية الفريدة (USP)","placeholder_en":"What makes this business unique compared to competitors?","placeholder_ar":"ما الذي يميز هذا البزنس عن غيره في السوق؟","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.usp","sort_order":4},
  {"id":"q_why_hired","label_en":"Why Did The Client Hire Us","label_ar":"لماذا قام العميل بالتعاقد معنا؟ (Why Did Client Hire Us)","placeholder_en":"The primary reason the client hired our agency...","placeholder_ar":"السبب الرئيسي الذي جعل العميل يختار شركتنا...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.goals.why_hired","sort_order":5},
  {"id":"q_main_objective","label_en":"Main Business Objective","label_ar":"الهدف الرئيسي للبزنس (Main Business Objective)","placeholder_en":"e.g. Increase qualified leads by 30%, build brand awareness...","placeholder_ar":"مثال: زيادة المبيعات بنسبة 30%، بناء الوعي بالعلامة التجارية...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.goals.main_objective","sort_order":6},
  {"id":"q_pain_points","label_en":"Pain Points & Challenges","label_ar":"نقاط الألم والمشاكل الحالية (Pain Points)","placeholder_en":"Describe the key pain points or obstacles the business currently faces...","placeholder_ar":"ما هي أبرز المشاكل أو العقبات التي يواجهها العميل حالياً؟","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.pain_points_notes","sort_order":7},
  {"id":"q_brand_voice","label_en":"Tone of Voice (TOV) / Brand Voice","label_ar":"نبرة الصوت والصوت المؤسسي (TOV / Brand Voice)","placeholder_en":"e.g. Professional, Friendly, Authoritative, Inspiring","placeholder_ar":"مثال: احترافي، ودود، يلهم الثقة، حماسي...","type":"text","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.brand_voice","sort_order":8},
  {"id":"q_target_audience","label_en":"Target Audience (Age & Gender)","label_ar":"الجمهور المستهدف (العمر والجنس)","placeholder_en":"e.g. 25-45 years","placeholder_ar":"مثال: 25 - 45","type":"age_gender_pair","required":false,"is_active":true,"is_system":true,"legacy_binding":"target_audience.primary_audience.age_gender","sort_order":9},
  {"id":"q_competitors","label_en":"Competitors Name","label_ar":"أسماء المنافسين (Competitors Name)","placeholder_en":"List key competitor names...","placeholder_ar":"اذكر أسماء أهم المنافسين في السوق...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"competitor_analysis.competitor_names","sort_order":10},
  {"id":"q_content_style","label_en":"Content Style","label_ar":"أسلوب المحتوى (Content Style)","placeholder_en":"e.g. Short-form Reels, Minimalist design, Educational posts","placeholder_ar":"مثال: فيديوهات قصيرة Reels، تصاميم بسيطة Minimalist، تعليمي...","type":"text","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.content_style","sort_order":11},
  {"id":"q_what_to_avoid","label_en":"What to Avoid / Constraints","label_ar":"ما يجب تجنبه والمحظورات (What to Avoid)","placeholder_en":"Topics, styles, colors, or phrasing that must strictly be avoided...","placeholder_ar":"أذكر الكلمات، الأساليب، المواضيع، أو الأشكال المطلوبة تجنبها تماماً...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.things_to_avoid","sort_order":12}
]'::jsonb
WHERE brief_questions IS NULL;

-- 3. Create client_meetings table to support multiple meetings & pre-meeting brief preparation per client
CREATE TABLE IF NOT EXISTS public.client_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  title text NOT NULL,
  meeting_type text NOT NULL DEFAULT 'discovery'::text,
  scheduled_at timestamptz NOT NULL,
  location_or_link text,
  notes text,
  attendee_ids _uuid DEFAULT '{}'::uuid[],
  status text NOT NULL DEFAULT 'scheduled'::text,
  brief_questions jsonb DEFAULT '[]'::jsonb,
  brief_answers jsonb DEFAULT '{}'::jsonb,
  brief_customized bool NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_meetings_client_scheduled
  ON public.client_meetings (client_id, scheduled_at DESC);

ALTER TABLE public.client_meetings DISABLE ROW LEVEL SECURITY;

-- 4. Backfill existing scheduled meetings from clients.meeting_date idempotently
INSERT INTO public.client_meetings (
  client_id,
  title,
  meeting_type,
  scheduled_at,
  location_or_link,
  attendee_ids,
  status,
  brief_questions,
  created_by
)
SELECT
  c.id,
  COALESCE(NULLIF(trim(c.company), ''), c.name) || ' — Meeting',
  CASE WHEN c.pipeline_stage = 'won' THEN 'onboarding' ELSE 'discovery' END,
  c.meeting_date,
  c.meeting_notes,
  COALESCE(c.meeting_attendees, '{}'::uuid[]),
  CASE WHEN c.pipeline_stage = 'meeting_done' THEN 'completed' ELSE 'scheduled' END,
  COALESCE(
    NULLIF(co.brief_questions, '[]'::jsonb),
    '[
      {"id":"q_business_name","label_en":"Business Name","label_ar":"اسم النشاط التجاري (Business Name)","placeholder_en":"e.g. Acme Agency","placeholder_ar":"أدخل اسم النشاط التجاري...","type":"text","required":true,"is_active":true,"is_system":true,"legacy_binding":"client_overview.business_name","sort_order":0},
      {"id":"q_business_description","label_en":"Business Description","label_ar":"وصف النشاط التجاري (Business Description)","placeholder_en":"Brief description of the business...","placeholder_ar":"ملخص قصير عن النشاط التجاري وشغفه...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"client_overview.business_description","sort_order":1},
      {"id":"q_what_business_does","label_en":"What the Business Does","label_ar":"ماذا يقدم أو يفعل البزنس؟ (What the Business Does)","placeholder_en":"Detail what the business specializes in and how it operates...","placeholder_ar":"اشرح بالتفصيل ماذا يفعل النشاط التجاري وكيف يخدم عملائه...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.description","sort_order":2},
      {"id":"q_products_services","label_en":"Products / Services Offered","label_ar":"المنتجات أو الخدمات المعروضة (Products or Services Offered)","placeholder_en":"List the main products or services offered...","placeholder_ar":"اذكر المنتجات أو الخدمات الرئيسية التي يقدمها البزنس...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.products","sort_order":3},
      {"id":"q_usp","label_en":"Unique Selling Proposition (USP)","label_ar":"الميزة التنافسية الفريدة (USP)","placeholder_en":"What makes this business unique compared to competitors?","placeholder_ar":"ما الذي يميز هذا البزنس عن غيره في السوق؟","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.about.usp","sort_order":4},
      {"id":"q_why_hired","label_en":"Why Did The Client Hire Us","label_ar":"لماذا قام العميل بالتعاقد معنا؟ (Why Did Client Hire Us)","placeholder_en":"The primary reason the client hired our agency...","placeholder_ar":"السبب الرئيسي الذي جعل العميل يختار شركتنا...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.goals.why_hired","sort_order":5},
      {"id":"q_main_objective","label_en":"Main Business Objective","label_ar":"الهدف الرئيسي للبزنس (Main Business Objective)","placeholder_en":"e.g. Increase qualified leads by 30%, build brand awareness...","placeholder_ar":"مثال: زيادة المبيعات بنسبة 30%، بناء الوعي بالعلامة التجارية...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.goals.main_objective","sort_order":6},
      {"id":"q_pain_points","label_en":"Pain Points & Challenges","label_ar":"نقاط الألم والمشاكل الحالية (Pain Points)","placeholder_en":"Describe the key pain points or obstacles the business currently faces...","placeholder_ar":"ما هي أبرز المشاكل أو العقبات التي يواجهها العميل حالياً؟","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"business_discovery.pain_points_notes","sort_order":7},
      {"id":"q_brand_voice","label_en":"Tone of Voice (TOV) / Brand Voice","label_ar":"نبرة الصوت والصوت المؤسسي (TOV / Brand Voice)","placeholder_en":"e.g. Professional, Friendly, Authoritative, Inspiring","placeholder_ar":"مثال: احترافي، ودود، يلهم الثقة، حماسي...","type":"text","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.brand_voice","sort_order":8},
      {"id":"q_target_audience","label_en":"Target Audience (Age & Gender)","label_ar":"الجمهور المستهدف (العمر والجنس)","placeholder_en":"e.g. 25-45 years","placeholder_ar":"مثال: 25 - 45","type":"age_gender_pair","required":false,"is_active":true,"is_system":true,"legacy_binding":"target_audience.primary_audience.age_gender","sort_order":9},
      {"id":"q_competitors","label_en":"Competitors Name","label_ar":"أسماء المنافسين (Competitors Name)","placeholder_en":"List key competitor names...","placeholder_ar":"اذكر أسماء أهم المنافسين في السوق...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"competitor_analysis.competitor_names","sort_order":10},
      {"id":"q_content_style","label_en":"Content Style","label_ar":"أسلوب المحتوى (Content Style)","placeholder_en":"e.g. Short-form Reels, Minimalist design, Educational posts","placeholder_ar":"مثال: فيديوهات قصيرة Reels، تصاميم بسيطة Minimalist، تعليمي...","type":"text","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.content_style","sort_order":11},
      {"id":"q_what_to_avoid","label_en":"What to Avoid / Constraints","label_ar":"ما يجب تجنبه والمحظورات (What to Avoid)","placeholder_en":"Topics, styles, colors, or phrasing that must strictly be avoided...","placeholder_ar":"أذكر الكلمات، الأساليب، المواضيع، أو الأشكال المطلوبة تجنبها تماماً...","type":"textarea","required":false,"is_active":true,"is_system":true,"legacy_binding":"content_strategy.things_to_avoid","sort_order":12}
    ]'::jsonb
  ),
  c.sales_rep_id
FROM public.clients c
LEFT JOIN public.client_onboarding co ON co.client_id = c.id
WHERE c.meeting_date IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.client_meetings m
    WHERE m.client_id = c.id AND m.scheduled_at = c.meeting_date
  );
