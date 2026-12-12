import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { ownerOnly } from '../middleware/roleCheck';
import { requireAnyFeature } from '../middleware/featureAccess';
import { isFeatureEnabledForUser } from '../lib/featureAccess';
import {
  decryptSocialCredentials,
  encryptSocialCredentials,
  hasAnySocialCredentials,
} from '../lib/crypto';
import {
  canAccessSocialCredentials,
  getSocialCredentialsAccessPolicy,
  saveSocialCredentialsAccessPolicy,
} from '../lib/credentialsAccess';
import {
  DEFAULT_BRIEF_QUESTIONS,
  applyBriefAnswersToLegacyColumns,
  buildMergedBriefAnswers,
  getDefaultBriefQuestions,
  mergeNewDefaultQuestions,
  sanitizeBriefAnswers,
  sanitizeBriefQuestions,
  saveDefaultBriefQuestions,
} from '../lib/briefQuestions';
import multer from 'multer';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
});

// Step field mapping for partial step updates (Step 1: Brief, Step 2: Advanced Data)
const STEP_KEY_MAP: Record<number, string> = {
  1: 'brief',
  2: 'advanced',
  3: 'business_discovery',
  4: 'target_audience',
  5: 'competitor_analysis',
  6: 'social_media_audit',
  7: 'content_strategy',
};

/**
 * Strip or decrypt social_credentials on an onboarding record based on caller permission.
 */
/** Standard (global) questions in Settings: owners and team leaders (Agency settings access is checked separately). */
function canEditStandardQuestions(user: AuthRequest['user']): boolean {
  return user?.role === 'owner' || user?.role === 'team_leader';
}

/**
 * One client's own onboarding questions: anyone who can open that client's onboarding (the route checks access),
 * so the team can adjust questions for this client before the meeting. The standard questions stay unchanged.
 */
function canEditBriefQuestions(user: AuthRequest['user']): boolean {
  return Boolean(user);
}

/**
 * Resolve brief_questions & brief_answers on an onboarding response.
 * Existing records without brief_questions fall back to built-in 13 defaults
 * so global template edits only affect new clients unless explicitly synced.
 */
function prepareOnboardingResponse(
  onboarding: Record<string, any>,
  canView: boolean,
  resolvedQuestions = Array.isArray(onboarding?.brief_questions) && onboarding.brief_questions.length > 0
    ? sanitizeBriefQuestions(onboarding.brief_questions)
    : DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }))
) {
  const sanitized: Record<string, any> = {
    ...onboarding,
    brief_questions: resolvedQuestions,
    brief_answers: buildMergedBriefAnswers(onboarding, resolvedQuestions),
  };
  if (canView) {
    sanitized.social_credentials = decryptSocialCredentials(onboarding?.social_credentials);
  } else {
    delete sanitized.social_credentials;
  }
  return sanitized;
}

const onboardingAccess = requireAnyFeature(['closed_clients.onboarding', 'clients']);
const briefTemplateReadAccess = requireAnyFeature(['closed_clients.onboarding', 'settings.tab.agency', 'calendar', 'sales_calendar']);

// GET /api/client-onboarding/brief-template — Load global default Client Brief questions
router.get(
  '/brief-template',
  authMiddleware,
  briefTemplateReadAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const questions = await getDefaultBriefQuestions();
      res.json({
        questions,
        can_edit: canEditStandardQuestions(req.user) || (await isFeatureEnabledForUser(req.user, 'settings.tab.agency')),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load default brief questions' });
    }
  }
);

// PUT /api/client-onboarding/brief-template — Save global default Client Brief questions
router.put(
  '/brief-template',
  authMiddleware,
  briefTemplateReadAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!canEditStandardQuestions(req.user) && !(await isFeatureEnabledForUser(req.user, 'settings.tab.agency'))) {
      res.status(403).json({ error: 'Access denied. Agency Settings access required to edit brief questions.' });
      return;
    }

    try {
      const questions = await saveDefaultBriefQuestions(req.body?.questions);
      res.json({ questions });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Failed to save default brief questions' });
    }
  }
);

// POST /api/client-onboarding/brief-template/reset — Reset global default brief questions to built-in 13
router.post(
  '/brief-template/reset',
  authMiddleware,
  briefTemplateReadAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!canEditStandardQuestions(req.user) && !(await isFeatureEnabledForUser(req.user, 'settings.tab.agency'))) {
      res.status(403).json({ error: 'Access denied. Agency Settings access required to reset brief questions.' });
      return;
    }

    try {
      const questions = await saveDefaultBriefQuestions(DEFAULT_BRIEF_QUESTIONS);
      res.json({ questions });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to reset default brief questions' });
    }
  }
);

// GET /api/client-onboarding/credentials-access — Check viewer permission (and return full policy to owner)
router.get(
  '/credentials-access',
  authMiddleware,
  onboardingAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const policy = await getSocialCredentialsAccessPolicy();
      const canView = canAccessSocialCredentials(req.user, policy);
      res.json({
        can_view: canView,
        ...(req.user?.role === 'owner' ? { policy } : {}),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load credentials access policy' });
    }
  }
);

// PUT /api/client-onboarding/credentials-access — Configure who can see client FB/IG/TT passwords (owner only)
router.put(
  '/credentials-access',
  authMiddleware,
  ownerOnly,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const policy = await saveSocialCredentialsAccessPolicy(req.body);
      res.json({ policy });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save credentials access policy' });
    }
  }
);

// GET /api/client-onboarding/:clientId
router.get('/:clientId', authMiddleware, onboardingAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const clientId = req.params.clientId as string;

  try {
    // 1. Fetch client info & credentials access policy
    const [{ data: client, error: clientErr }, policy] = await Promise.all([
      supabaseAdmin
        .from('clients')
        .select('*, sales_rep:profiles!clients_sales_rep_id_fkey(id, name)')
        .eq('id', clientId)
        .single(),
      getSocialCredentialsAccessPolicy(),
    ]);

    if (clientErr || !client) {
      res.status(404).json({ error: 'Client not found' });
      return;
    }

    const canView = canAccessSocialCredentials(req.user, policy);

    // 2. Fetch onboarding record
    let { data: onboarding, error: onboardingErr } = await supabaseAdmin
      .from('client_onboarding')
      .select('*')
      .eq('client_id', clientId)
      .maybeSingle();

    if (onboardingErr) {
      res.status(500).json({ error: onboardingErr.message });
      return;
    }

    // If no onboarding record exists yet, create an initial default empty record
    // using the current global default brief questions template.
    let resolvedNewDefaults: ReturnType<typeof sanitizeBriefQuestions> | undefined;
    if (!onboarding) {
      resolvedNewDefaults = await getDefaultBriefQuestions();
      const initialOverview = {
        business_name: client.company || client.name || '',
        email: client.email || '',
        phone: client.phone || '',
        address: client.address || '',
        company_status: client.status === 'active' ? 'Active Client' : 'Discovery',
      };

      let { data: newOnboarding, error: createErr } = await supabaseAdmin
        .from('client_onboarding')
        .insert({
          client_id: clientId,
          current_step: 1,
          completed_steps: [],
          client_overview: initialOverview,
          brief_questions: resolvedNewDefaults,
          brief_answers: { q_business_name: initialOverview.business_name },
        })
        .select()
        .single();

      if (createErr && (createErr.message?.includes('brief_questions') || createErr.message?.includes('brief_answers'))) {
        const retryCreate = await supabaseAdmin
          .from('client_onboarding')
          .insert({
            client_id: clientId,
            current_step: 1,
            completed_steps: [],
            client_overview: initialOverview,
          })
          .select()
          .single();
        newOnboarding = retryCreate.data;
        createErr = retryCreate.error;
      }

      // A new client's page fires several onboarding requests at once (onboarding page,
      // meetings tab), so another request may have created the row first. Use that row.
      if (createErr && createErr.code === '23505') {
        const existing = await supabaseAdmin
          .from('client_onboarding')
          .select('*')
          .eq('client_id', clientId)
          .maybeSingle();
        newOnboarding = existing.data;
        createErr = existing.error;
        resolvedNewDefaults = undefined;
      }

      if (createErr || !newOnboarding) {
        res.status(500).json({ error: createErr?.message || 'Failed to create onboarding record' });
        return;
      }
      onboarding = newOnboarding;
    }

    // Load client meetings summary (gracefully empty if table not migrated yet)
    const { data: meetingsData, error: meetingsErr } = await supabaseAdmin
      .from('client_meetings')
      .select('id, client_id, title, meeting_type, scheduled_at, location_or_link, notes, attendee_ids, status, brief_questions, brief_answers, brief_customized, created_at, updated_at')
      .eq('client_id', clientId)
      .order('scheduled_at', { ascending: false });

    const meetings = !meetingsErr && Array.isArray(meetingsData) ? meetingsData : [];

    res.json({
      client,
      onboarding: prepareOnboardingResponse(onboarding, canView, resolvedNewDefaults),
      can_view_social_credentials: canView,
      can_edit_brief_questions: canEditBriefQuestions(req.user),
      meetings,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch client onboarding profile' });
  }
});

// PUT /api/client-onboarding/:clientId — Upsert full or partial onboarding
router.put('/:clientId', authMiddleware, onboardingAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const clientId = req.params.clientId as string;
  const {
    current_step,
    completed_steps,
    client_overview,
    brand_assets,
    business_discovery,
    target_audience,
    competitor_analysis,
    social_media_audit,
    content_strategy,
    social_credentials,
    brief_questions,
    brief_answers,
  } = req.body;

  try {
    const [{ data: existingOnboarding }, policy] = await Promise.all([
      supabaseAdmin
        .from('client_onboarding')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle(),
      getSocialCredentialsAccessPolicy(),
    ]);

    const canView = canAccessSocialCredentials(req.user, policy);
    const canEditQuestions = canEditBriefQuestions(req.user);

    const baseQuestions =
      existingOnboarding &&
      Array.isArray(existingOnboarding.brief_questions) &&
      existingOnboarding.brief_questions.length > 0
        ? sanitizeBriefQuestions(existingOnboarding.brief_questions)
        : existingOnboarding
          ? DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }))
          : await getDefaultBriefQuestions();

    let activeQuestions = baseQuestions;

    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (brief_questions !== undefined) {
      const sanitizedIncomingQuestions = sanitizeBriefQuestions(brief_questions);
      const questionsChanged =
        JSON.stringify(sanitizedIncomingQuestions) !== JSON.stringify(baseQuestions);

      if (questionsChanged) {
        if (!canEditQuestions) {
          res.status(403).json({
            error: 'Access denied. Only Owner and Team Leader can edit client brief questions.',
          });
          return;
        }
        activeQuestions = sanitizedIncomingQuestions;
        updates.brief_questions = sanitizedIncomingQuestions;
      }
    } else if (!existingOnboarding) {
      updates.brief_questions = baseQuestions;
    }

    if (current_step !== undefined) updates.current_step = current_step;
    if (completed_steps !== undefined) updates.completed_steps = completed_steps;
    if (client_overview !== undefined) updates.client_overview = client_overview;
    if (brand_assets !== undefined) updates.brand_assets = brand_assets;
    if (business_discovery !== undefined) updates.business_discovery = business_discovery;
    if (target_audience !== undefined) updates.target_audience = target_audience;
    if (competitor_analysis !== undefined) updates.competitor_analysis = competitor_analysis;
    if (social_media_audit !== undefined) updates.social_media_audit = social_media_audit;
    if (content_strategy !== undefined) updates.content_strategy = content_strategy;

    if (brief_answers !== undefined) {
      const sanitizedAnswers = sanitizeBriefAnswers(brief_answers);
      updates.brief_answers = sanitizedAnswers;

      const legacyPatch = applyBriefAnswersToLegacyColumns(
        {
          ...existingOnboarding,
          ...(client_overview !== undefined ? { client_overview } : {}),
          ...(business_discovery !== undefined ? { business_discovery } : {}),
          ...(target_audience !== undefined ? { target_audience } : {}),
          ...(competitor_analysis !== undefined ? { competitor_analysis } : {}),
          ...(content_strategy !== undefined ? { content_strategy } : {}),
        },
        activeQuestions,
        sanitizedAnswers
      );
      if (legacyPatch.client_overview !== undefined && client_overview === undefined) {
        updates.client_overview = legacyPatch.client_overview;
      }
      if (legacyPatch.business_discovery !== undefined && business_discovery === undefined) {
        updates.business_discovery = legacyPatch.business_discovery;
      }
      if (legacyPatch.target_audience !== undefined && target_audience === undefined) {
        updates.target_audience = legacyPatch.target_audience;
      }
      if (legacyPatch.competitor_analysis !== undefined && competitor_analysis === undefined) {
        updates.competitor_analysis = legacyPatch.competitor_analysis;
      }
      if (legacyPatch.content_strategy !== undefined && content_strategy === undefined) {
        updates.content_strategy = legacyPatch.content_strategy;
      }
    }

    const hasIncomingCredentials = hasAnySocialCredentials(social_credentials);
    if (canView && social_credentials !== undefined) {
      updates.social_credentials = encryptSocialCredentials(social_credentials);
    }

    let { data: onboarding, error } = await supabaseAdmin
      .from('client_onboarding')
      .upsert({ client_id: clientId, ...updates }, { onConflict: 'client_id' })
      .select()
      .single();

    // Graceful fallback if social_credentials or brief_* columns have not been migrated yet
    if (error && (error.message?.includes('social_credentials') || error.message?.includes('brief_questions') || error.message?.includes('brief_answers'))) {
      if (error.message?.includes('social_credentials') && hasIncomingCredentials) {
        res.status(500).json({
          error: 'Database is missing the social_credentials column on client_onboarding. Run add_social_credentials_to_onboarding.sql in Supabase SQL Editor.',
        });
        return;
      }
      const fallbackUpdates = { ...updates };
      if (error.message?.includes('social_credentials')) delete fallbackUpdates.social_credentials;
      if (error.message?.includes('brief_questions')) delete fallbackUpdates.brief_questions;
      if (error.message?.includes('brief_answers')) delete fallbackUpdates.brief_answers;

      const retry = await supabaseAdmin
        .from('client_onboarding')
        .upsert({ client_id: clientId, ...fallbackUpdates }, { onConflict: 'client_id' })
        .select()
        .single();
      onboarding = retry.data;
      error = retry.error;
    }

    if (error || !onboarding) {
      res.status(500).json({ error: error?.message || 'Failed to save onboarding data' });
      return;
    }

    res.json({
      onboarding: prepareOnboardingResponse(onboarding, canView, activeQuestions),
      can_view_social_credentials: canView,
      can_edit_brief_questions: canEditQuestions,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to save onboarding data' });
  }
});

// POST /api/client-onboarding/:clientId/brief-questions/sync-defaults — Pull newly added default questions into this client
router.post(
  '/:clientId/brief-questions/sync-defaults',
  authMiddleware,
  onboardingAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!canEditBriefQuestions(req.user)) {
      res.status(403).json({
        error: 'Access denied. Only Owner and Team Leader can edit client brief questions.',
      });
      return;
    }

    const clientId = req.params.clientId as string;

    try {
      const [{ data: current }, defaultQuestions, policy] = await Promise.all([
        supabaseAdmin
          .from('client_onboarding')
          .select('*')
          .eq('client_id', clientId)
          .maybeSingle(),
        getDefaultBriefQuestions(),
        getSocialCredentialsAccessPolicy(),
      ]);

      const currentQuestions =
        current && Array.isArray(current.brief_questions) && current.brief_questions.length > 0
          ? sanitizeBriefQuestions(current.brief_questions)
          : DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }));

      const { merged, addedCount } = mergeNewDefaultQuestions(currentQuestions, defaultQuestions);

      const { data: updated, error } = await supabaseAdmin
        .from('client_onboarding')
        .upsert(
          {
            client_id: clientId,
            brief_questions: merged,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'client_id' }
        )
        .select()
        .single();

      if (error || !updated) {
        res.status(500).json({ error: error?.message || 'Failed to sync default questions' });
        return;
      }

      const canView = canAccessSocialCredentials(req.user, policy);
      res.json({
        onboarding: prepareOnboardingResponse(updated, canView, merged),
        added_count: addedCount,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to sync default questions' });
    }
  }
);

// POST /api/client-onboarding/:clientId/brief-questions/reset — Reset client's brief questions to current global default template (keeps answers)
router.post(
  '/:clientId/brief-questions/reset',
  authMiddleware,
  onboardingAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!canEditBriefQuestions(req.user)) {
      res.status(403).json({
        error: 'Access denied. Only Owner and Team Leader can reset client brief questions.',
      });
      return;
    }

    const clientId = req.params.clientId as string;

    try {
      const [defaultQuestions, policy] = await Promise.all([
        getDefaultBriefQuestions(),
        getSocialCredentialsAccessPolicy(),
      ]);

      const { data: updated, error } = await supabaseAdmin
        .from('client_onboarding')
        .upsert(
          {
            client_id: clientId,
            brief_questions: defaultQuestions,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'client_id' }
        )
        .select()
        .single();

      if (error || !updated) {
        res.status(500).json({ error: error?.message || 'Failed to reset client brief questions' });
        return;
      }

      const canView = canAccessSocialCredentials(req.user, policy);
      res.json({
        onboarding: prepareOnboardingResponse(updated, canView, defaultQuestions),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to reset client brief questions' });
    }
  }
);

// PUT /api/client-onboarding/:clientId/step/:stepNum — Update specific step
router.put('/:clientId/step/:stepNum', authMiddleware, onboardingAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const clientId = req.params.clientId as string;
  const stepNum = req.params.stepNum as string;
  const stepNumber = parseInt(stepNum, 10);
  const stepKey = STEP_KEY_MAP[stepNumber];

  if (!stepKey) {
    res.status(400).json({ error: 'Invalid step number' });
    return;
  }

  const { stepData, completedSteps, currentStep } = req.body;

  try {
    const policy = await getSocialCredentialsAccessPolicy();
    const canView = canAccessSocialCredentials(req.user, policy);

    // 1. Fetch current onboarding to merge steps
    const { data: current, error: fetchErr } = await supabaseAdmin
      .from('client_onboarding')
      .select('*')
      .eq('client_id', clientId)
      .maybeSingle();

    if (fetchErr) {
      res.status(500).json({ error: fetchErr.message });
      return;
    }

    let existingCompleted: number[] = current?.completed_steps || [];
    if (completedSteps && Array.isArray(completedSteps)) {
      existingCompleted = completedSteps;
    } else if (!existingCompleted.includes(stepNumber)) {
      existingCompleted = [...existingCompleted, stepNumber];
    }

    const payload: Record<string, any> = {
      client_id: clientId,
      [stepKey]: stepData || {},
      completed_steps: existingCompleted,
      current_step: currentStep || stepNumber,
      updated_at: new Date().toISOString(),
    };

    const { data: onboarding, error } = await supabaseAdmin
      .from('client_onboarding')
      .upsert(payload, { onConflict: 'client_id' })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      onboarding: prepareOnboardingResponse(onboarding, canView),
      can_view_social_credentials: canView,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to save step' });
  }
});

// POST /api/client-onboarding/:clientId/upload — Upload asset file
router.post('/:clientId/upload', authMiddleware, onboardingAccess, upload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  const clientId = req.params.clientId as string;
  const category = (req.body.category || 'general').toLowerCase().replace(/[^a-z0-9_]/g, '_');

  if (!req.file) {
    res.status(400).json({ error: 'No file provided' });
    return;
  }

  try {
    const file = req.file;
    const sanitizedOriginalName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    const storagePath = `client_onboarding/${clientId}/${category}/${Date.now()}_${sanitizedOriginalName}`;

    // Upload to Supabase Storage in 'attachments' bucket
    const { error: uploadError } = await supabaseAdmin.storage
      .from('attachments')
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        upsert: true,
      });

    if (uploadError) {
      res.status(500).json({ error: uploadError.message });
      return;
    }

    // Get public URL
    const { data: urlData } = supabaseAdmin.storage
      .from('attachments')
      .getPublicUrl(storagePath);

    res.status(201).json({
      file: {
        name: file.originalname,
        category,
        storage_path: storagePath,
        public_url: urlData.publicUrl,
        mimetype: file.mimetype,
        size: file.size,
        uploaded_at: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to upload asset file' });
  }
});

// DELETE /api/client-onboarding/:clientId/upload — Delete asset file
router.delete('/:clientId/upload', authMiddleware, onboardingAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { storage_path } = req.body;

  if (!storage_path) {
    res.status(400).json({ error: 'storage_path is required' });
    return;
  }

  try {
    const { error } = await supabaseAdmin.storage
      .from('attachments')
      .remove([storage_path]);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ message: 'File deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete file' });
  }
});

export default router;
