import {
  BriefAnswersMap,
  BriefAnswerValue,
  BriefQuestionItem,
  ClientOnboarding,
} from '@/types';

/**
 * Fallback canonical 13 questions (mirrors backend DEFAULT_BRIEF_QUESTIONS).
 */
export const FALLBACK_DEFAULT_BRIEF_QUESTIONS: BriefQuestionItem[] = [
  {
    id: 'q_business_name',
    label_en: 'Business Name',
    label_ar: 'اسم النشاط التجاري (Business Name)',
    placeholder_en: 'e.g. Acme Agency',
    placeholder_ar: 'أدخل اسم النشاط التجاري...',
    type: 'text',
    required: true,
    is_active: true,
    is_system: true,
    legacy_binding: 'client_overview.business_name',
    sort_order: 0,
  },
  {
    id: 'q_business_description',
    label_en: 'Business Description',
    label_ar: 'وصف النشاط التجاري (Business Description)',
    placeholder_en: 'Brief description of the business...',
    placeholder_ar: 'ملخص قصير عن النشاط التجاري وشغفه...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'client_overview.business_description',
    sort_order: 1,
  },
  {
    id: 'q_what_business_does',
    label_en: 'What the Business Does',
    label_ar: 'ماذا يقدم أو يفعل البزنس؟ (What the Business Does)',
    placeholder_en: 'Detail what the business specializes in and how it operates...',
    placeholder_ar: 'اشرح بالتفصيل ماذا يفعل النشاط التجاري وكيف يخدم عملائه...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.about.description',
    sort_order: 2,
  },
  {
    id: 'q_products_services',
    label_en: 'Products / Services Offered',
    label_ar: 'المنتجات أو الخدمات المعروضة (Products or Services Offered)',
    placeholder_en: 'List the main products or services offered...',
    placeholder_ar: 'اذكر المنتجات أو الخدمات الرئيسية التي يقدمها البزنس...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.about.products',
    sort_order: 3,
  },
  {
    id: 'q_usp',
    label_en: 'Unique Selling Proposition (USP)',
    label_ar: 'الميزة التنافسية الفريدة (USP)',
    placeholder_en: 'What makes this business unique compared to competitors?',
    placeholder_ar: 'ما الذي يميز هذا البزنس عن غيره في السوق؟',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.about.usp',
    sort_order: 4,
  },
  {
    id: 'q_why_hired',
    label_en: 'Why Did The Client Hire Us',
    label_ar: 'لماذا قام العميل بالتعاقد معنا؟ (Why Did Client Hire Us)',
    placeholder_en: 'The primary reason the client hired our agency...',
    placeholder_ar: 'السبب الرئيسي الذي جعل العميل يختار شركتنا...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.goals.why_hired',
    sort_order: 5,
  },
  {
    id: 'q_main_objective',
    label_en: 'Main Business Objective',
    label_ar: 'الهدف الرئيسي للبزنس (Main Business Objective)',
    placeholder_en: 'e.g. Increase qualified leads by 30%, build brand awareness...',
    placeholder_ar: 'مثال: زيادة المبيعات بنسبة 30%، بناء الوعي بالعلامة التجارية...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.goals.main_objective',
    sort_order: 6,
  },
  {
    id: 'q_pain_points',
    label_en: 'Pain Points & Challenges',
    label_ar: 'نقاط الألم والمشاكل الحالية (Pain Points)',
    placeholder_en: 'Describe the key pain points or obstacles the business currently faces...',
    placeholder_ar: 'ما هي أبرز المشاكل أو العقبات التي يواجهها العميل حالياً؟',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'business_discovery.pain_points_notes',
    sort_order: 7,
  },
  {
    id: 'q_brand_voice',
    label_en: 'Tone of Voice (TOV) / Brand Voice',
    label_ar: 'نبرة الصوت والصوت المؤسسي (TOV / Brand Voice)',
    placeholder_en: 'e.g. Professional, Friendly, Authoritative, Inspiring',
    placeholder_ar: 'مثال: احترافي، ودود، يلهم الثقة، حماسي...',
    type: 'text',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'content_strategy.brand_voice',
    sort_order: 8,
  },
  {
    id: 'q_target_audience',
    label_en: 'Target Audience (Age & Gender)',
    label_ar: 'الجمهور المستهدف (العمر والجنس)',
    placeholder_en: 'e.g. 25-45 years',
    placeholder_ar: 'مثال: 25 - 45',
    type: 'age_gender_pair',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'target_audience.primary_audience.age_gender',
    sort_order: 9,
  },
  {
    id: 'q_competitors',
    label_en: 'Competitors Name',
    label_ar: 'أسماء المنافسين (Competitors Name)',
    placeholder_en: 'List key competitor names...',
    placeholder_ar: 'اذكر أسماء أهم المنافسين في السوق...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'competitor_analysis.competitor_names',
    sort_order: 10,
  },
  {
    id: 'q_content_style',
    label_en: 'Content Style',
    label_ar: 'أسلوب المحتوى (Content Style)',
    placeholder_en: 'e.g. Short-form Reels, Minimalist design, Educational posts',
    placeholder_ar: 'مثال: فيديوهات قصيرة Reels، تصاميم بسيطة Minimalist، تعليمي...',
    type: 'text',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'content_strategy.content_style',
    sort_order: 11,
  },
  {
    id: 'q_what_to_avoid',
    label_en: 'What to Avoid / Constraints',
    label_ar: 'ما يجب تجنبه والمحظورات (What to Avoid)',
    placeholder_en: 'Topics, styles, colors, or phrasing that must strictly be avoided...',
    placeholder_ar: 'أذكر الكلمات، الأساليب، المواضيع، أو الأشكال المطلوبة تجنبها تماماً...',
    type: 'textarea',
    required: false,
    is_active: true,
    is_system: true,
    legacy_binding: 'content_strategy.things_to_avoid',
    sort_order: 12,
  },
];

export function getLocalizedQuestionLabel(q: BriefQuestionItem, isAr: boolean): string {
  return isAr ? q.label_ar || q.label_en : q.label_en || q.label_ar;
}

export function getLocalizedQuestionPlaceholder(q: BriefQuestionItem, isAr: boolean): string {
  return isAr ? q.placeholder_ar || q.placeholder_en || '' : q.placeholder_en || q.placeholder_ar || '';
}

export function getLocalizedQuestionHelper(q: BriefQuestionItem, isAr: boolean): string {
  return isAr ? q.helper_text_ar || q.helper_text_en || '' : q.helper_text_en || q.helper_text_ar || '';
}

/**
 * Read current answer for a question from onboarding (preferring legacy binding when present).
 */
export function getQuestionAnswerFromOnboarding(
  onboarding: ClientOnboarding,
  q: BriefQuestionItem
): BriefAnswerValue {
  const answers = onboarding.brief_answers || {};
  const overview = onboarding.client_overview || {};
  const discovery = onboarding.business_discovery || {};
  const targetAudience = onboarding.target_audience || {};
  const competitorAnalysis = onboarding.competitor_analysis || {};
  const contentStrategy = onboarding.content_strategy || {};

  if (q.legacy_binding) {
    switch (q.legacy_binding) {
      case 'client_overview.business_name':
        return overview.business_name || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'client_overview.business_description':
        return overview.business_description || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.about.description':
        return discovery.about?.description || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.about.products':
        return discovery.about?.products || discovery.about?.services || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.about.usp':
        return discovery.about?.usp || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.goals.why_hired':
        return discovery.goals?.why_hired || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.goals.main_objective':
        return discovery.goals?.main_objective || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'business_discovery.pain_points_notes':
        return discovery.pain_points_notes || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'content_strategy.brand_voice':
        return Array.isArray(contentStrategy.brand_voice)
          ? contentStrategy.brand_voice.join(', ')
          : contentStrategy.brand_voice || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'target_audience.primary_audience.age_gender': {
        const storedPair =
          answers[q.id] && typeof answers[q.id] === 'object'
            ? (answers[q.id] as { age_range?: string; gender?: string })
            : {};
        return {
          age_range: targetAudience.primary_audience?.age_range || storedPair.age_range || '',
          gender: targetAudience.primary_audience?.gender || storedPair.gender || '',
        };
      }
      case 'competitor_analysis.competitor_names':
        return competitorAnalysis.competitor_names || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'content_strategy.content_style':
        return Array.isArray(contentStrategy.content_style)
          ? contentStrategy.content_style.join(', ')
          : contentStrategy.content_style || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
      case 'content_strategy.things_to_avoid':
        return contentStrategy.things_to_avoid || (typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '');
    }
  }

  if (q.type === 'age_gender_pair') {
    const val = answers[q.id];
    return val && typeof val === 'object' ? val : { age_range: '', gender: '' };
  }
  return typeof answers[q.id] === 'string' ? (answers[q.id] as string) : '';
}

/**
 * Return updated ClientOnboarding with both brief_answers and matching legacy JSONB field updated.
 */
export function applyAnswerUpdateToOnboarding(
  onboarding: ClientOnboarding,
  q: BriefQuestionItem,
  value: BriefAnswerValue
): ClientOnboarding {
  const nextAnswers: BriefAnswersMap = {
    ...(onboarding.brief_answers || {}),
    [q.id]: value,
  };

  const next: ClientOnboarding = {
    ...onboarding,
    brief_answers: nextAnswers,
  };

  if (!q.legacy_binding) {
    return next;
  }

  switch (q.legacy_binding) {
    case 'client_overview.business_name':
      next.client_overview = { ...(onboarding.client_overview || {}), business_name: String(value || '') };
      break;
    case 'client_overview.business_description':
      next.client_overview = { ...(onboarding.client_overview || {}), business_description: String(value || '') };
      break;
    case 'business_discovery.about.description':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        about: { ...(onboarding.business_discovery?.about || {}), description: String(value || '') },
      };
      break;
    case 'business_discovery.about.products':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        about: {
          ...(onboarding.business_discovery?.about || {}),
          products: String(value || ''),
          services: String(value || ''),
        },
      };
      break;
    case 'business_discovery.about.usp':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        about: { ...(onboarding.business_discovery?.about || {}), usp: String(value || '') },
      };
      break;
    case 'business_discovery.goals.why_hired':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        goals: { ...(onboarding.business_discovery?.goals || {}), why_hired: String(value || '') },
      };
      break;
    case 'business_discovery.goals.main_objective':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        goals: { ...(onboarding.business_discovery?.goals || {}), main_objective: String(value || '') },
      };
      break;
    case 'business_discovery.pain_points_notes':
      next.business_discovery = {
        ...(onboarding.business_discovery || {}),
        pain_points_notes: String(value || ''),
      };
      break;
    case 'content_strategy.brand_voice':
      next.content_strategy = { ...(onboarding.content_strategy || {}), brand_voice: String(value || '') };
      break;
    case 'target_audience.primary_audience.age_gender': {
      const pair = value && typeof value === 'object' ? value : { age_range: '', gender: '' };
      next.target_audience = {
        ...(onboarding.target_audience || {}),
        primary_audience: {
          ...(onboarding.target_audience?.primary_audience || {}),
          age_range: pair.age_range || '',
          gender: pair.gender || '',
        },
      };
      break;
    }
    case 'competitor_analysis.competitor_names':
      next.competitor_analysis = {
        ...(onboarding.competitor_analysis || {}),
        competitor_names: String(value || ''),
      };
      break;
    case 'content_strategy.content_style':
      next.content_strategy = { ...(onboarding.content_strategy || {}), content_style: String(value || '') };
      break;
    case 'content_strategy.things_to_avoid':
      next.content_strategy = { ...(onboarding.content_strategy || {}), things_to_avoid: String(value || '') };
      break;
  }

  return next;
}

export function isBriefAnswerFilled(val: BriefAnswerValue | undefined): boolean {
  if (!val) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  return Boolean(val.age_range?.trim() || val.gender?.trim());
}

let customQuestionCounter = 0;

export function generateCustomQuestionId(): string {
  customQuestionCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `q_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `q_${Date.now().toString(36)}_${customQuestionCounter}`;
}
