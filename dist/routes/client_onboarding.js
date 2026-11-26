"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../lib/supabase");
const auth_1 = require("../middleware/auth");
const roleCheck_1 = require("../middleware/roleCheck");
const crypto_1 = require("../lib/crypto");
const credentialsAccess_1 = require("../lib/credentialsAccess");
const briefQuestions_1 = require("../lib/briefQuestions");
const multer_1 = __importDefault(require("multer"));
const router = (0, express_1.Router)();
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
});
// Step field mapping for partial step updates (Step 1: Brief, Step 2: Advanced Data)
const STEP_KEY_MAP = {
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
function canEditBriefQuestions(user) {
    return user?.role === 'owner' || user?.role === 'team_leader';
}
/**
 * Resolve brief_questions & brief_answers on an onboarding response.
 * Existing records without brief_questions fall back to built-in 13 defaults
 * so global template edits only affect new clients unless explicitly synced.
 */
function prepareOnboardingResponse(onboarding, canView, resolvedQuestions = Array.isArray(onboarding?.brief_questions) && onboarding.brief_questions.length > 0
    ? (0, briefQuestions_1.sanitizeBriefQuestions)(onboarding.brief_questions)
    : briefQuestions_1.DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }))) {
    const sanitized = {
        ...onboarding,
        brief_questions: resolvedQuestions,
        brief_answers: (0, briefQuestions_1.buildMergedBriefAnswers)(onboarding, resolvedQuestions),
    };
    if (canView) {
        sanitized.social_credentials = (0, crypto_1.decryptSocialCredentials)(onboarding?.social_credentials);
    }
    else {
        delete sanitized.social_credentials;
    }
    return sanitized;
}
// GET /api/client-onboarding/brief-template — Load global default Client Brief questions
router.get('/brief-template', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    try {
        const questions = await (0, briefQuestions_1.getDefaultBriefQuestions)();
        res.json({
            questions,
            can_edit: canEditBriefQuestions(req.user),
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to load default brief questions' });
    }
});
// PUT /api/client-onboarding/brief-template — Save global default Client Brief questions (owner or team_leader only)
router.put('/brief-template', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    if (!canEditBriefQuestions(req.user)) {
        res.status(403).json({ error: 'Access denied. Only Owner and Team Leader can edit brief questions.' });
        return;
    }
    try {
        const questions = await (0, briefQuestions_1.saveDefaultBriefQuestions)(req.body?.questions);
        res.json({ questions });
    }
    catch (err) {
        res.status(400).json({ error: err.message || 'Failed to save default brief questions' });
    }
});
// POST /api/client-onboarding/brief-template/reset — Reset global default brief questions to built-in 13
router.post('/brief-template/reset', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    if (!canEditBriefQuestions(req.user)) {
        res.status(403).json({ error: 'Access denied. Only Owner and Team Leader can reset brief questions.' });
        return;
    }
    try {
        const questions = await (0, briefQuestions_1.saveDefaultBriefQuestions)(briefQuestions_1.DEFAULT_BRIEF_QUESTIONS);
        res.json({ questions });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to reset default brief questions' });
    }
});
// GET /api/client-onboarding/credentials-access — Check viewer permission (and return full policy to owner)
router.get('/credentials-access', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    try {
        const policy = await (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)();
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        res.json({
            can_view: canView,
            ...(req.user?.role === 'owner' ? { policy } : {}),
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to load credentials access policy' });
    }
});
// PUT /api/client-onboarding/credentials-access — Configure who can see client FB/IG/TT passwords (owner only)
router.put('/credentials-access', auth_1.authMiddleware, roleCheck_1.ownerOnly, async (req, res) => {
    try {
        const policy = await (0, credentialsAccess_1.saveSocialCredentialsAccessPolicy)(req.body);
        res.json({ policy });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to save credentials access policy' });
    }
});
// GET /api/client-onboarding/:clientId
router.get('/:clientId', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    const clientId = req.params.clientId;
    try {
        // 1. Fetch client info & credentials access policy
        const [{ data: client, error: clientErr }, policy] = await Promise.all([
            supabase_1.supabaseAdmin
                .from('clients')
                .select('*, sales_rep:profiles!clients_sales_rep_id_fkey(id, name)')
                .eq('id', clientId)
                .single(),
            (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)(),
        ]);
        if (clientErr || !client) {
            res.status(404).json({ error: 'Client not found' });
            return;
        }
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        // 2. Fetch onboarding record
        let { data: onboarding, error: onboardingErr } = await supabase_1.supabaseAdmin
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
        let resolvedNewDefaults;
        if (!onboarding) {
            resolvedNewDefaults = await (0, briefQuestions_1.getDefaultBriefQuestions)();
            const initialOverview = {
                business_name: client.company || client.name || '',
                email: client.email || '',
                phone: client.phone || '',
                address: client.address || '',
                company_status: client.status === 'active' ? 'Active Client' : 'Discovery',
            };
            let { data: newOnboarding, error: createErr } = await supabase_1.supabaseAdmin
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
                const retryCreate = await supabase_1.supabaseAdmin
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
            if (createErr) {
                res.status(500).json({ error: createErr.message });
                return;
            }
            onboarding = newOnboarding;
        }
        // Load client meetings summary (gracefully empty if table not migrated yet)
        const { data: meetingsData, error: meetingsErr } = await supabase_1.supabaseAdmin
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
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to fetch client onboarding profile' });
    }
});
// PUT /api/client-onboarding/:clientId — Upsert full or partial onboarding
router.put('/:clientId', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    const clientId = req.params.clientId;
    const { current_step, completed_steps, client_overview, brand_assets, business_discovery, target_audience, competitor_analysis, social_media_audit, content_strategy, social_credentials, brief_questions, brief_answers, } = req.body;
    try {
        const [{ data: existingOnboarding }, policy] = await Promise.all([
            supabase_1.supabaseAdmin
                .from('client_onboarding')
                .select('*')
                .eq('client_id', clientId)
                .maybeSingle(),
            (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)(),
        ]);
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        const canEditQuestions = canEditBriefQuestions(req.user);
        const baseQuestions = existingOnboarding &&
            Array.isArray(existingOnboarding.brief_questions) &&
            existingOnboarding.brief_questions.length > 0
            ? (0, briefQuestions_1.sanitizeBriefQuestions)(existingOnboarding.brief_questions)
            : existingOnboarding
                ? briefQuestions_1.DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }))
                : await (0, briefQuestions_1.getDefaultBriefQuestions)();
        let activeQuestions = baseQuestions;
        const updates = {
            updated_at: new Date().toISOString(),
        };
        if (brief_questions !== undefined) {
            const sanitizedIncomingQuestions = (0, briefQuestions_1.sanitizeBriefQuestions)(brief_questions);
            const questionsChanged = JSON.stringify(sanitizedIncomingQuestions) !== JSON.stringify(baseQuestions);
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
        }
        else if (!existingOnboarding) {
            updates.brief_questions = baseQuestions;
        }
        if (current_step !== undefined)
            updates.current_step = current_step;
        if (completed_steps !== undefined)
            updates.completed_steps = completed_steps;
        if (client_overview !== undefined)
            updates.client_overview = client_overview;
        if (brand_assets !== undefined)
            updates.brand_assets = brand_assets;
        if (business_discovery !== undefined)
            updates.business_discovery = business_discovery;
        if (target_audience !== undefined)
            updates.target_audience = target_audience;
        if (competitor_analysis !== undefined)
            updates.competitor_analysis = competitor_analysis;
        if (social_media_audit !== undefined)
            updates.social_media_audit = social_media_audit;
        if (content_strategy !== undefined)
            updates.content_strategy = content_strategy;
        if (brief_answers !== undefined) {
            const sanitizedAnswers = (0, briefQuestions_1.sanitizeBriefAnswers)(brief_answers);
            updates.brief_answers = sanitizedAnswers;
            const legacyPatch = (0, briefQuestions_1.applyBriefAnswersToLegacyColumns)({
                ...existingOnboarding,
                ...(client_overview !== undefined ? { client_overview } : {}),
                ...(business_discovery !== undefined ? { business_discovery } : {}),
                ...(target_audience !== undefined ? { target_audience } : {}),
                ...(competitor_analysis !== undefined ? { competitor_analysis } : {}),
                ...(content_strategy !== undefined ? { content_strategy } : {}),
            }, activeQuestions, sanitizedAnswers);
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
        const hasIncomingCredentials = (0, crypto_1.hasAnySocialCredentials)(social_credentials);
        if (canView && social_credentials !== undefined) {
            updates.social_credentials = (0, crypto_1.encryptSocialCredentials)(social_credentials);
        }
        let { data: onboarding, error } = await supabase_1.supabaseAdmin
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
            if (error.message?.includes('social_credentials'))
                delete fallbackUpdates.social_credentials;
            if (error.message?.includes('brief_questions'))
                delete fallbackUpdates.brief_questions;
            if (error.message?.includes('brief_answers'))
                delete fallbackUpdates.brief_answers;
            const retry = await supabase_1.supabaseAdmin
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
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to save onboarding data' });
    }
});
// POST /api/client-onboarding/:clientId/brief-questions/sync-defaults — Pull newly added default questions into this client
router.post('/:clientId/brief-questions/sync-defaults', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    if (!canEditBriefQuestions(req.user)) {
        res.status(403).json({
            error: 'Access denied. Only Owner and Team Leader can edit client brief questions.',
        });
        return;
    }
    const clientId = req.params.clientId;
    try {
        const [{ data: current }, defaultQuestions, policy] = await Promise.all([
            supabase_1.supabaseAdmin
                .from('client_onboarding')
                .select('*')
                .eq('client_id', clientId)
                .maybeSingle(),
            (0, briefQuestions_1.getDefaultBriefQuestions)(),
            (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)(),
        ]);
        const currentQuestions = current && Array.isArray(current.brief_questions) && current.brief_questions.length > 0
            ? (0, briefQuestions_1.sanitizeBriefQuestions)(current.brief_questions)
            : briefQuestions_1.DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }));
        const { merged, addedCount } = (0, briefQuestions_1.mergeNewDefaultQuestions)(currentQuestions, defaultQuestions);
        const { data: updated, error } = await supabase_1.supabaseAdmin
            .from('client_onboarding')
            .upsert({
            client_id: clientId,
            brief_questions: merged,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'client_id' })
            .select()
            .single();
        if (error || !updated) {
            res.status(500).json({ error: error?.message || 'Failed to sync default questions' });
            return;
        }
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        res.json({
            onboarding: prepareOnboardingResponse(updated, canView, merged),
            added_count: addedCount,
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to sync default questions' });
    }
});
// POST /api/client-onboarding/:clientId/brief-questions/reset — Reset client's brief questions to current global default template (keeps answers)
router.post('/:clientId/brief-questions/reset', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    if (!canEditBriefQuestions(req.user)) {
        res.status(403).json({
            error: 'Access denied. Only Owner and Team Leader can reset client brief questions.',
        });
        return;
    }
    const clientId = req.params.clientId;
    try {
        const [defaultQuestions, policy] = await Promise.all([
            (0, briefQuestions_1.getDefaultBriefQuestions)(),
            (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)(),
        ]);
        const { data: updated, error } = await supabase_1.supabaseAdmin
            .from('client_onboarding')
            .upsert({
            client_id: clientId,
            brief_questions: defaultQuestions,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'client_id' })
            .select()
            .single();
        if (error || !updated) {
            res.status(500).json({ error: error?.message || 'Failed to reset client brief questions' });
            return;
        }
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        res.json({
            onboarding: prepareOnboardingResponse(updated, canView, defaultQuestions),
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to reset client brief questions' });
    }
});
// PUT /api/client-onboarding/:clientId/step/:stepNum — Update specific step
router.put('/:clientId/step/:stepNum', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    const clientId = req.params.clientId;
    const stepNum = req.params.stepNum;
    const stepNumber = parseInt(stepNum, 10);
    const stepKey = STEP_KEY_MAP[stepNumber];
    if (!stepKey) {
        res.status(400).json({ error: 'Invalid step number' });
        return;
    }
    const { stepData, completedSteps, currentStep } = req.body;
    try {
        const policy = await (0, credentialsAccess_1.getSocialCredentialsAccessPolicy)();
        const canView = (0, credentialsAccess_1.canAccessSocialCredentials)(req.user, policy);
        // 1. Fetch current onboarding to merge steps
        const { data: current, error: fetchErr } = await supabase_1.supabaseAdmin
            .from('client_onboarding')
            .select('*')
            .eq('client_id', clientId)
            .maybeSingle();
        if (fetchErr) {
            res.status(500).json({ error: fetchErr.message });
            return;
        }
        let existingCompleted = current?.completed_steps || [];
        if (completedSteps && Array.isArray(completedSteps)) {
            existingCompleted = completedSteps;
        }
        else if (!existingCompleted.includes(stepNumber)) {
            existingCompleted = [...existingCompleted, stepNumber];
        }
        const payload = {
            client_id: clientId,
            [stepKey]: stepData || {},
            completed_steps: existingCompleted,
            current_step: currentStep || stepNumber,
            updated_at: new Date().toISOString(),
        };
        const { data: onboarding, error } = await supabase_1.supabaseAdmin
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
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to save step' });
    }
});
// POST /api/client-onboarding/:clientId/upload — Upload asset file
router.post('/:clientId/upload', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, upload.single('file'), async (req, res) => {
    const clientId = req.params.clientId;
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
        const { error: uploadError } = await supabase_1.supabaseAdmin.storage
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
        const { data: urlData } = supabase_1.supabaseAdmin.storage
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
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to upload asset file' });
    }
});
// DELETE /api/client-onboarding/:clientId/upload — Delete asset file
router.delete('/:clientId/upload', auth_1.authMiddleware, roleCheck_1.ownerOrSalesOrTeamLeaderOrAccountManagerOrModeratorOrContentCreator, async (req, res) => {
    const { storage_path } = req.body;
    if (!storage_path) {
        res.status(400).json({ error: 'storage_path is required' });
        return;
    }
    try {
        const { error } = await supabase_1.supabaseAdmin.storage
            .from('attachments')
            .remove([storage_path]);
        if (error) {
            res.status(500).json({ error: error.message });
            return;
        }
        res.json({ message: 'File deleted successfully' });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Failed to delete file' });
    }
});
exports.default = router;
