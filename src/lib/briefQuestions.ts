import crypto from 'crypto';
import { supabaseAdmin } from './supabase';

export const DEFAULT_BRIEF_QUESTIONS_KEY = 'default_client_brief_questions';

export type BriefQuestionType = 'text' | 'textarea' | 'age_gender_pair' | 'select';

export interface BriefQuestionItem {
  id: string;
  label_en: string;
  label_ar: string;
  placeholder_en?: string;
  placeholder_ar?: string;
  helper_text_en?: string;
  helper_text_ar?: string;
  type: BriefQuestionType;
  options?: string[];
  required?: boolean;
  is_active?: boolean;
  is_system?: boolean;
  legacy_binding?: string;
  sort_order: number;
}

export type BriefAnswerValue = string | { age_range?: string; gender?: string };
export type BriefAnswersMap = Record<string, BriefAnswerValue>;

const VALID_TYPES = new Set<BriefQuestionType>([
  'text',
  'textarea',
  'age_gender_pair',
  'select',
]);

/**
 * Built-in canonical 13 brief questions preserving legacy JSONB mappings on client_onboarding.
 */
export const DEFAULT_BRIEF_QUESTIONS: BriefQuestionItem[] = [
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

const SYSTEM_BINDING_BY_ID = new Map<string, string>(
  DEFAULT_BRIEF_QUESTIONS.filter((q) => q.legacy_binding).map((q) => [
    q.id,
    q.legacy_binding as string,
  ])
);

function cloneDefaults(): BriefQuestionItem[] {
  return DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }));
}

/**
 * Validate, normalize, and order an arbitrary list of BriefQuestionItem entries.
 */
export function sanitizeBriefQuestions(input: unknown): BriefQuestionItem[] {
  if (!Array.isArray(input)) {
    return cloneDefaults();
  }

  const seenIds = new Set<string>();
  const normalized: BriefQuestionItem[] = [];

  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;

    const rawEn = typeof item.label_en === 'string' ? item.label_en.trim() : '';
    const rawAr = typeof item.label_ar === 'string' ? item.label_ar.trim() : '';
    const fallbackLabel = typeof item.label === 'string' ? item.label.trim() : '';

    const label_en = rawEn || rawAr || fallbackLabel;
    const label_ar = rawAr || rawEn || fallbackLabel;
    if (!label_en && !label_ar) continue;

    let id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
        : `q_${crypto.randomBytes(6).toString('hex')}`;
    while (seenIds.has(id)) {
      id = `${id}_${normalized.length}`;
    }
    seenIds.add(id);

    const rawType = typeof item.type === 'string' ? (item.type as BriefQuestionType) : 'textarea';
    const type: BriefQuestionType = VALID_TYPES.has(rawType) ? rawType : 'textarea';

    const options =
      type === 'select' && Array.isArray(item.options)
        ? Array.from(
            new Set(
              item.options
                .filter((opt): opt is string => typeof opt === 'string')
                .map((opt) => opt.trim())
                .filter(Boolean)
            )
          )
        : undefined;

    const systemBinding = SYSTEM_BINDING_BY_ID.get(id);
    const legacy_binding =
      typeof item.legacy_binding === 'string' && item.legacy_binding.trim()
        ? item.legacy_binding.trim()
        : systemBinding;

    const cleanItem: BriefQuestionItem = {
      id,
      label_en,
      label_ar,
      type,
      required: Boolean(item.required),
      is_active: item.is_active !== false,
      is_system: Boolean(item.is_system) || Boolean(systemBinding),
      sort_order: normalized.length,
    };

    if (typeof item.placeholder_en === 'string' && item.placeholder_en.trim()) {
      cleanItem.placeholder_en = item.placeholder_en.trim();
    }
    if (typeof item.placeholder_ar === 'string' && item.placeholder_ar.trim()) {
      cleanItem.placeholder_ar = item.placeholder_ar.trim();
    }
    if (typeof item.helper_text_en === 'string' && item.helper_text_en.trim()) {
      cleanItem.helper_text_en = item.helper_text_en.trim();
    }
    if (typeof item.helper_text_ar === 'string' && item.helper_text_ar.trim()) {
      cleanItem.helper_text_ar = item.helper_text_ar.trim();
    }
    if (options && options.length > 0) {
      cleanItem.options = options;
    }
    if (legacy_binding) {
      cleanItem.legacy_binding = legacy_binding;
    }

    normalized.push(cleanItem);
  }

  return normalized;
}

/**
 * Load the global default brief questions template from system_settings.
 */
export async function getDefaultBriefQuestions(): Promise<BriefQuestionItem[]> {
  const { data, error } = await supabaseAdmin
    .from('system_settings')
    .select('value')
    .eq('key', DEFAULT_BRIEF_QUESTIONS_KEY)
    .maybeSingle();

  if (error || !data?.value) {
    return cloneDefaults();
  }

  try {
    const parsed = JSON.parse(data.value);
    const sanitized = sanitizeBriefQuestions(parsed);
    return sanitized.length > 0 ? sanitized : cloneDefaults();
  } catch {
    return cloneDefaults();
  }
}

/**
 * Save the global default brief questions template into system_settings.
 */
export async function saveDefaultBriefQuestions(
  input: unknown
): Promise<BriefQuestionItem[]> {
  if (!Array.isArray(input)) {
    throw new Error('questions array is required');
  }
  const sanitized = sanitizeBriefQuestions(input);
  if (sanitized.length === 0) {
    throw new Error('At least one brief question is required');
  }

  const { error } = await supabaseAdmin
    .from('system_settings')
    .upsert(
      {
        key: DEFAULT_BRIEF_QUESTIONS_KEY,
        value: JSON.stringify(sanitized),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

  if (error) {
    throw new Error(error.message);
  }

  return sanitized;
}

/**
 * Sanitize brief_answers object (preserving strings and age_gender_pair objects).
 */
export function sanitizeBriefAnswers(input: unknown): BriefAnswersMap {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }

  const out: BriefAnswersMap = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (!key) continue;
    if (typeof val === 'string') {
      out[key] = val;
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      const pair = val as Record<string, unknown>;
      out[key] = {
        age_range: typeof pair.age_range === 'string' ? pair.age_range : '',
        gender: typeof pair.gender === 'string' ? pair.gender : '',
      };
    }
  }
  return out;
}

/**
 * Resolve legacy onboarding JSONB value for a legacy_binding path.
 */
export function readLegacyBindingValue(
  onboarding: Record<string, any> | null | undefined,
  binding?: string
): BriefAnswerValue | undefined {
  if (!onboarding || !binding) return undefined;

  const overview = onboarding.client_overview || {};
  const discovery = onboarding.business_discovery || {};
  const targetAudience = onboarding.target_audience || {};
  const competitorAnalysis = onboarding.competitor_analysis || {};
  const contentStrategy = onboarding.content_strategy || {};

  switch (binding) {
    case 'client_overview.business_name':
      return typeof overview.business_name === 'string' ? overview.business_name : '';
    case 'client_overview.business_description':
      return typeof overview.business_description === 'string' ? overview.business_description : '';
    case 'business_discovery.about.description':
      return typeof discovery.about?.description === 'string' ? discovery.about.description : '';
    case 'business_discovery.about.products':
      return typeof discovery.about?.products === 'string'
        ? discovery.about.products
        : typeof discovery.about?.services === 'string'
          ? discovery.about.services
          : '';
    case 'business_discovery.about.usp':
      return typeof discovery.about?.usp === 'string' ? discovery.about.usp : '';
    case 'business_discovery.goals.why_hired':
      return typeof discovery.goals?.why_hired === 'string' ? discovery.goals.why_hired : '';
    case 'business_discovery.goals.main_objective':
      return typeof discovery.goals?.main_objective === 'string' ? discovery.goals.main_objective : '';
    case 'business_discovery.pain_points_notes':
      return typeof discovery.pain_points_notes === 'string' ? discovery.pain_points_notes : '';
    case 'content_strategy.brand_voice':
      return Array.isArray(contentStrategy.brand_voice)
        ? contentStrategy.brand_voice.join(', ')
        : typeof contentStrategy.brand_voice === 'string'
          ? contentStrategy.brand_voice
          : '';
    case 'target_audience.primary_audience.age_gender':
      return {
        age_range: typeof targetAudience.primary_audience?.age_range === 'string'
          ? targetAudience.primary_audience.age_range
          : '',
        gender: typeof targetAudience.primary_audience?.gender === 'string'
          ? targetAudience.primary_audience.gender
          : '',
      };
    case 'competitor_analysis.competitor_names':
      return typeof competitorAnalysis.competitor_names === 'string'
        ? competitorAnalysis.competitor_names
        : '';
    case 'content_strategy.content_style':
      return Array.isArray(contentStrategy.content_style)
        ? contentStrategy.content_style.join(', ')
        : typeof contentStrategy.content_style === 'string'
          ? contentStrategy.content_style
          : '';
    case 'content_strategy.things_to_avoid':
      return typeof contentStrategy.things_to_avoid === 'string'
        ? contentStrategy.things_to_avoid
        : '';
    default:
      return undefined;
  }
}

/**
 * Build a unified brief_answers map by merging stored brief_answers with legacy JSONB columns.
 */
export function buildMergedBriefAnswers(
  onboarding: Record<string, any> | null | undefined,
  questions: BriefQuestionItem[]
): BriefAnswersMap {
  const stored = sanitizeBriefAnswers(onboarding?.brief_answers);
  const merged: BriefAnswersMap = { ...stored };

  for (const q of questions) {
    if (q.legacy_binding) {
      const legacyVal = readLegacyBindingValue(onboarding, q.legacy_binding);
      if (q.type === 'age_gender_pair') {
        const legacyPair = (legacyVal && typeof legacyVal === 'object') ? legacyVal : {};
        const storedPair = (merged[q.id] && typeof merged[q.id] === 'object')
          ? (merged[q.id] as { age_range?: string; gender?: string })
          : {};
        merged[q.id] = {
          age_range: legacyPair.age_range || storedPair.age_range || '',
          gender: legacyPair.gender || storedPair.gender || '',
        };
      } else {
        const legacyStr = typeof legacyVal === 'string' ? legacyVal : '';
        const storedStr = typeof merged[q.id] === 'string' ? (merged[q.id] as string) : '';
        merged[q.id] = legacyStr || storedStr;
      }
    }
  }

  return merged;
}

/**
 * Apply answers keyed by question id back onto legacy JSONB columns in an onboarding update payload.
 */
export function applyBriefAnswersToLegacyColumns(
  currentOnboarding: Record<string, any> | null | undefined,
  questions: BriefQuestionItem[],
  answers: BriefAnswersMap
): {
  client_overview?: Record<string, any>;
  business_discovery?: Record<string, any>;
  target_audience?: Record<string, any>;
  competitor_analysis?: Record<string, any>;
  content_strategy?: Record<string, any>;
} {
  const base = currentOnboarding || {};
  let overview = base.client_overview ? { ...base.client_overview } : undefined;
  let discovery = base.business_discovery ? { ...base.business_discovery } : undefined;
  let targetAudience = base.target_audience ? { ...base.target_audience } : undefined;
  let competitorAnalysis = base.competitor_analysis ? { ...base.competitor_analysis } : undefined;
  let contentStrategy = base.content_strategy ? { ...base.content_strategy } : undefined;

  for (const q of questions) {
    if (!q.legacy_binding) continue;
    if (!(q.id in answers)) continue;
    const val = answers[q.id];

    switch (q.legacy_binding) {
      case 'client_overview.business_name':
        if (typeof val === 'string') {
          overview = { ...(overview || {}), business_name: val };
        }
        break;
      case 'client_overview.business_description':
        if (typeof val === 'string') {
          overview = { ...(overview || {}), business_description: val };
        }
        break;
      case 'business_discovery.about.description':
        if (typeof val === 'string') {
          discovery = {
            ...(discovery || {}),
            about: { ...(discovery?.about || {}), description: val },
          };
        }
        break;
      case 'business_discovery.about.products':
        if (typeof val === 'string') {
          discovery = {
            ...(discovery || {}),
            about: { ...(discovery?.about || {}), products: val, services: val },
          };
        }
        break;
      case 'business_discovery.about.usp':
        if (typeof val === 'string') {
          discovery = {
            ...(discovery || {}),
            about: { ...(discovery?.about || {}), usp: val },
          };
        }
        break;
      case 'business_discovery.goals.why_hired':
        if (typeof val === 'string') {
          discovery = {
            ...(discovery || {}),
            goals: { ...(discovery?.goals || {}), why_hired: val },
          };
        }
        break;
      case 'business_discovery.goals.main_objective':
        if (typeof val === 'string') {
          discovery = {
            ...(discovery || {}),
            goals: { ...(discovery?.goals || {}), main_objective: val },
          };
        }
        break;
      case 'business_discovery.pain_points_notes':
        if (typeof val === 'string') {
          discovery = { ...(discovery || {}), pain_points_notes: val };
        }
        break;
      case 'content_strategy.brand_voice':
        if (typeof val === 'string') {
          contentStrategy = { ...(contentStrategy || {}), brand_voice: val };
        }
        break;
      case 'target_audience.primary_audience.age_gender':
        if (val && typeof val === 'object') {
          targetAudience = {
            ...(targetAudience || {}),
            primary_audience: {
              ...(targetAudience?.primary_audience || {}),
              age_range: val.age_range || '',
              gender: val.gender || '',
            },
          };
        }
        break;
      case 'competitor_analysis.competitor_names':
        if (typeof val === 'string') {
          competitorAnalysis = { ...(competitorAnalysis || {}), competitor_names: val };
        }
        break;
      case 'content_strategy.content_style':
        if (typeof val === 'string') {
          contentStrategy = { ...(contentStrategy || {}), content_style: val };
        }
        break;
      case 'content_strategy.things_to_avoid':
        if (typeof val === 'string') {
          contentStrategy = { ...(contentStrategy || {}), things_to_avoid: val };
        }
        break;
    }
  }

  const patch: Record<string, any> = {};
  if (overview !== undefined) patch.client_overview = overview;
  if (discovery !== undefined) patch.business_discovery = discovery;
  if (targetAudience !== undefined) patch.target_audience = targetAudience;
  if (competitorAnalysis !== undefined) patch.competitor_analysis = competitorAnalysis;
  if (contentStrategy !== undefined) patch.content_strategy = contentStrategy;
  return patch;
}

/**
 * Append missing questions from source list onto target list (matching by id) without removing custom edits.
 */
export function mergeNewDefaultQuestions(
  existingQuestions: BriefQuestionItem[],
  defaultQuestions: BriefQuestionItem[]
): { merged: BriefQuestionItem[]; addedCount: number } {
  const existingIds = new Set(existingQuestions.map((q) => q.id));
  const toAdd = defaultQuestions
    .filter((dq) => dq.is_active !== false && !existingIds.has(dq.id))
    .map((dq, idx) => ({
      ...dq,
      sort_order: existingQuestions.length + idx,
    }));

  return {
    merged: [...existingQuestions, ...toAdd].map((q, idx) => ({ ...q, sort_order: idx })),
    addedCount: toAdd.length,
  };
}
