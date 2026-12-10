import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature } from '../middleware/featureAccess';
import {
  DEFAULT_BRIEF_QUESTIONS,
  applyBriefAnswersToLegacyColumns,
  buildMergedBriefAnswers,
  getDefaultBriefQuestions,
  sanitizeBriefAnswers,
  sanitizeBriefQuestions,
} from '../lib/briefQuestions';

const router = Router();
const meetingsReadAccess = requireAnyFeature(['closed_clients.tab.meetings', 'calendar', 'sales_calendar', 'closed_clients.tab.overview']);
const meetingsWriteAccess = requireAnyFeature(['closed_clients.tab.meetings', 'calendar', 'sales_calendar']);

const VALID_MEETING_TYPES = new Set([
  'discovery',
  'onboarding',
  'monthly_review',
  'follow_up',
  'other',
]);

const VALID_MEETING_STATUSES = new Set(['scheduled', 'completed', 'cancelled']);

/**
 * A meeting's own questions: anyone who can schedule or edit meetings (the route checks access).
 * Editing them never changes the standard questions, and only reaches the client's questions on request.
 */
function canEditBriefQuestions(user: AuthRequest['user']): boolean {
  return Boolean(user);
}

function getClientEffectiveBrief(
  onboarding: Record<string, any> | null,
  globalDefaults: ReturnType<typeof sanitizeBriefQuestions>
) {
  const questions =
    onboarding && Array.isArray(onboarding.brief_questions) && onboarding.brief_questions.length > 0
      ? sanitizeBriefQuestions(onboarding.brief_questions)
      : onboarding
        ? DEFAULT_BRIEF_QUESTIONS.map((q) => ({ ...q }))
        : globalDefaults;

  const answers = buildMergedBriefAnswers(onboarding, questions);
  return { questions, answers };
}

// GET /api/client-meetings — List meetings (optionally filtered by clientId, status, upcoming)
router.get(
  '/',
  authMiddleware,
  meetingsReadAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const upcoming = req.query.upcoming === 'true';

      let query = supabaseAdmin
        .from('client_meetings')
        .select('*, client:clients(id, name, company, phone, pipeline_stage, sales_rep_id)')
        .order('scheduled_at', { ascending: upcoming });

      if (clientId) {
        query = query.eq('client_id', clientId);
      }
      if (status && VALID_MEETING_STATUSES.has(status)) {
        query = query.eq('status', status);
      }
      if (upcoming) {
        query = query.gte('scheduled_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      }

      const { data, error } = await query;
      if (error) {
        if (error.message?.includes('client_meetings')) {
          res.json({ meetings: [], migration_required: true });
          return;
        }
        res.status(500).json({ error: error.message });
        return;
      }

      let meetings = data || [];
      if (req.user?.role === 'sales') {
        const uid = req.user.id;
        meetings = meetings.filter(
          (m: any) =>
            m.created_by === uid ||
            (Array.isArray(m.attendee_ids) && m.attendee_ids.includes(uid)) ||
            !m.client?.sales_rep_id ||
            m.client?.sales_rep_id === uid
        );
      }

      // Resolve any backfilled meetings that have empty brief_questions arrays
      const needsResolution = meetings.some(
        (m: any) => !Array.isArray(m.brief_questions) || m.brief_questions.length === 0
      );
      if (needsResolution && meetings.length > 0) {
        const clientIds = Array.from(new Set(meetings.map((m: any) => m.client_id).filter(Boolean)));
        const [{ data: onbRows }, globalDefaults] = await Promise.all([
          supabaseAdmin
            .from('client_onboarding')
            .select('*')
            .in('client_id', clientIds),
          getDefaultBriefQuestions(),
        ]);
        const onboardingByClientId = new Map<string, Record<string, any>>(
          (onbRows || []).map((row: any) => [row.client_id, row])
        );

        meetings = meetings.map((m: any) => {
          if (Array.isArray(m.brief_questions) && m.brief_questions.length > 0) {
            return m;
          }
          const clientOnb = onboardingByClientId.get(m.client_id) || null;
          const { questions: resolvedQ, answers: resolvedA } = getClientEffectiveBrief(
            clientOnb,
            globalDefaults
          );
          return {
            ...m,
            brief_questions: resolvedQ,
            brief_answers: {
              ...resolvedA,
              ...sanitizeBriefAnswers(m.brief_answers),
            },
          };
        });
      }

      res.json({
        meetings,
        can_edit_brief_questions: canEditBriefQuestions(req.user),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to fetch meetings' });
    }
  }
);

// GET /api/client-meetings/:meetingId — Fetch meeting details & pre-meeting brief
router.get(
  '/:meetingId',
  authMiddleware,
  meetingsReadAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const meetingId = req.params.meetingId as string;

    try {
      const { data: meeting, error } = await supabaseAdmin
        .from('client_meetings')
        .select('*, client:clients(id, name, company, phone, email, pipeline_stage, sales_rep_id)')
        .eq('id', meetingId)
        .single();

      if (error || !meeting) {
        res.status(404).json({ error: 'Meeting not found' });
        return;
      }

      const [{ data: onboarding }, globalDefaults] = await Promise.all([
        supabaseAdmin
          .from('client_onboarding')
          .select('*')
          .eq('client_id', meeting.client_id)
          .maybeSingle(),
        getDefaultBriefQuestions(),
      ]);

      const { questions: clientQuestions, answers: clientMasterAnswers } = getClientEffectiveBrief(
        onboarding,
        globalDefaults
      );

      const meetingQuestions =
        Array.isArray(meeting.brief_questions) && meeting.brief_questions.length > 0
          ? sanitizeBriefQuestions(meeting.brief_questions)
          : clientQuestions;

      const meetingAnswers = {
        ...clientMasterAnswers,
        ...sanitizeBriefAnswers(meeting.brief_answers),
      };

      res.json({
        meeting: {
          ...meeting,
          brief_questions: meetingQuestions,
          brief_answers: meetingAnswers,
        },
        client: meeting.client || null,
        client_brief_questions: clientQuestions,
        client_master_answers: clientMasterAnswers,
        can_edit_brief_questions: canEditBriefQuestions(req.user),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to fetch meeting brief' });
    }
  }
);

// POST /api/client-meetings — Schedule a meeting with brief snapshot
router.post(
  '/',
  authMiddleware,
  meetingsWriteAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const {
      client_id,
      title,
      meeting_type,
      scheduled_at,
      location_or_link,
      notes,
      attendee_ids,
      brief_questions,
      brief_answers,
      prefill_from_client,
    } = req.body;

    if (!client_id || !scheduled_at) {
      res.status(400).json({ error: 'client_id and scheduled_at are required' });
      return;
    }

    const canEdit = canEditBriefQuestions(req.user);

    try {
      const [{ data: client, error: clientErr }, { data: onboarding }, globalDefaults] =
        await Promise.all([
          supabaseAdmin.from('clients').select('id, name, company').eq('id', client_id).single(),
          supabaseAdmin
            .from('client_onboarding')
            .select('*')
            .eq('client_id', client_id)
            .maybeSingle(),
          getDefaultBriefQuestions(),
        ]);

      if (clientErr || !client) {
        res.status(404).json({ error: 'Client not found' });
        return;
      }

      const { questions: clientQuestions, answers: clientMasterAnswers } = getClientEffectiveBrief(
        onboarding,
        globalDefaults
      );

      let finalQuestions = clientQuestions;
      let briefCustomized = false;

      if (brief_questions !== undefined) {
        const sanitizedIncoming = sanitizeBriefQuestions(brief_questions);
        const changed = JSON.stringify(sanitizedIncoming) !== JSON.stringify(clientQuestions);
        if (changed) {
          if (!canEdit) {
            res.status(403).json({
              error: 'Access denied. Only Owner and Team Leader can customize brief questions.',
            });
            return;
          }
          finalQuestions = sanitizedIncoming;
          briefCustomized = true;
        }
      }

      const incomingAnswers = sanitizeBriefAnswers(brief_answers);
      const finalAnswers =
        prefill_from_client !== false
          ? { ...clientMasterAnswers, ...incomingAnswers }
          : incomingAnswers;

      const safeType = VALID_MEETING_TYPES.has(meeting_type) ? meeting_type : 'discovery';
      const safeTitle =
        typeof title === 'string' && title.trim()
          ? title.trim()
          : `${client.company || client.name} — Meeting`;

      const attendees = Array.isArray(attendee_ids) ? attendee_ids.filter(Boolean) : [];

      const { data: meeting, error: insertErr } = await supabaseAdmin
        .from('client_meetings')
        .insert({
          client_id,
          title: safeTitle,
          meeting_type: safeType,
          scheduled_at,
          location_or_link: location_or_link || null,
          notes: notes || null,
          attendee_ids: attendees,
          status: 'scheduled',
          brief_questions: finalQuestions,
          brief_answers: finalAnswers,
          brief_customized: briefCustomized,
          created_by: req.user?.id || null,
        })
        .select('*, client:clients(id, name, company, phone, pipeline_stage, sales_rep_id)')
        .single();

      if (insertErr) {
        res.status(500).json({ error: insertErr.message });
        return;
      }

      // Auto-create reminders for invited attendees
      if (attendees.length > 0 && req.user?.id) {
        const senderName = req.user.name || 'A team member';
        const reminderText = `📅 Meeting & Pre-Meeting Brief: "${safeTitle}" for ${client.company || client.name} scheduled by ${senderName}.${location_or_link ? ` Location/Link: ${location_or_link}` : ''}`;
        const rows = attendees.map((uid: string) => ({
          sender_id: req.user!.id,
          receiver_id: uid,
          content: reminderText,
        }));
        try {
          await supabaseAdmin.from('reminders').insert(rows);
        } catch {
          /* ignore reminder notification failures */
        }
      }

      res.status(201).json({
        meeting,
        can_edit_brief_questions: canEdit,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to schedule meeting' });
    }
  }
);

// PUT /api/client-meetings/:meetingId — Update meeting, edit meeting brief questions, & save/sync answers
router.put(
  '/:meetingId',
  authMiddleware,
  meetingsWriteAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const meetingId = req.params.meetingId as string;
    const {
      title,
      meeting_type,
      scheduled_at,
      location_or_link,
      notes,
      attendee_ids,
      status,
      brief_questions,
      brief_answers,
      sync_answers_to_client_brief,
      sync_questions_to_client_brief,
    } = req.body;

    const canEdit = canEditBriefQuestions(req.user);

    try {
      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('client_meetings')
        .select('*')
        .eq('id', meetingId)
        .single();

      if (fetchErr || !existing) {
        res.status(404).json({ error: 'Meeting not found' });
        return;
      }

      const updates: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };

      if (typeof title === 'string' && title.trim()) updates.title = title.trim();
      if (meeting_type && VALID_MEETING_TYPES.has(meeting_type)) {
        updates.meeting_type = meeting_type;
      }
      if (scheduled_at) updates.scheduled_at = scheduled_at;
      if (location_or_link !== undefined) updates.location_or_link = location_or_link || null;
      if (notes !== undefined) updates.notes = notes || null;
      if (Array.isArray(attendee_ids)) updates.attendee_ids = attendee_ids.filter(Boolean);
      if (status && VALID_MEETING_STATUSES.has(status)) updates.status = status;

      const [{ data: currentOnboarding }, globalDefaults] = await Promise.all([
        supabaseAdmin
          .from('client_onboarding')
          .select('*')
          .eq('client_id', existing.client_id)
          .maybeSingle(),
        getDefaultBriefQuestions(),
      ]);

      const { questions: clientDefaultQuestions } = getClientEffectiveBrief(
        currentOnboarding,
        globalDefaults
      );

      const existingHasQuestions =
        Array.isArray(existing.brief_questions) && existing.brief_questions.length > 0;

      let resolvedQuestions = existingHasQuestions
        ? sanitizeBriefQuestions(existing.brief_questions)
        : clientDefaultQuestions;

      if (brief_questions !== undefined) {
        const sanitizedIncoming = sanitizeBriefQuestions(brief_questions);
        const existingSerialized = JSON.stringify(resolvedQuestions);
        const incomingSerialized = JSON.stringify(sanitizedIncoming);

        if (incomingSerialized !== existingSerialized) {
          if (!canEdit) {
            res.status(403).json({
              error: 'Access denied. Only Owner and Team Leader can edit meeting brief questions.',
            });
            return;
          }
          resolvedQuestions = sanitizedIncoming;
          updates.brief_questions = sanitizedIncoming;
          updates.brief_customized = true;
        } else if (!existingHasQuestions) {
          // Materialize inherited questions on first edit without flagging brief_customized
          updates.brief_questions = resolvedQuestions;
        }
      } else if (!existingHasQuestions && brief_answers !== undefined) {
        updates.brief_questions = resolvedQuestions;
      }

      let mergedAnswers = sanitizeBriefAnswers(existing.brief_answers);
      if (brief_answers !== undefined) {
        mergedAnswers = {
          ...mergedAnswers,
          ...sanitizeBriefAnswers(brief_answers),
        };
        updates.brief_answers = mergedAnswers;
      }

      const { data: updatedMeeting, error: updateErr } = await supabaseAdmin
        .from('client_meetings')
        .update(updates)
        .eq('id', meetingId)
        .select('*, client:clients(id, name, company, phone, email, pipeline_stage, sales_rep_id)')
        .single();

      if (updateErr || !updatedMeeting) {
        res.status(500).json({ error: updateErr?.message || 'Failed to update meeting' });
        return;
      }

      const shouldSyncAnswers =
        sync_answers_to_client_brief !== undefined
          ? Boolean(sync_answers_to_client_brief)
          : !updatedMeeting.brief_customized;
      const shouldSyncQuestions = canEdit && Boolean(sync_questions_to_client_brief);

      if (shouldSyncAnswers || shouldSyncQuestions) {
        const baseAnswers = sanitizeBriefAnswers(currentOnboarding?.brief_answers);

        const nextClientQuestions = shouldSyncQuestions ? resolvedQuestions : clientDefaultQuestions;
        const nextClientAnswers = shouldSyncAnswers
          ? { ...baseAnswers, ...mergedAnswers }
          : baseAnswers;

        const legacyPatch = shouldSyncAnswers
          ? applyBriefAnswersToLegacyColumns(currentOnboarding, nextClientQuestions, nextClientAnswers)
          : {};

        const onboardingPayload: Record<string, any> = {
          client_id: updatedMeeting.client_id,
          updated_at: new Date().toISOString(),
          ...(currentOnboarding ? {} : { current_step: 1, completed_steps: [] }),
          ...(shouldSyncQuestions || !currentOnboarding ? { brief_questions: nextClientQuestions } : {}),
          ...(shouldSyncAnswers ? { brief_answers: nextClientAnswers, ...legacyPatch } : {}),
        };

        await supabaseAdmin
          .from('client_onboarding')
          .upsert(onboardingPayload, { onConflict: 'client_id' });

        // Sync client name/company if business_name was updated
        const nextBizName = legacyPatch.client_overview?.business_name?.trim?.();
        if (shouldSyncAnswers && nextBizName) {
          await supabaseAdmin
            .from('clients')
            .update({ name: nextBizName, company: nextBizName })
            .eq('id', updatedMeeting.client_id);
        }
      }

      res.json({
        meeting: updatedMeeting,
        can_edit_brief_questions: canEdit,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to update meeting' });
    }
  }
);

// DELETE /api/client-meetings/:meetingId — Delete a meeting
router.delete(
  '/:meetingId',
  authMiddleware,
  meetingsWriteAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const meetingId = req.params.meetingId as string;

    try {
      const { error } = await supabaseAdmin
        .from('client_meetings')
        .delete()
        .eq('id', meetingId);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ message: 'Meeting deleted successfully' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete meeting' });
    }
  }
);

export default router;
