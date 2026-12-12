import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature, requireFeature } from '../middleware/featureAccess';
import {
  AUTO_RULES,
  cairoToday,
  currentCycles,
  daysBetween,
  ensureSteps,
  isValidCycle,
  listOverdue,
  loadTemplates,
  resyncDueDates,
  syncAutoSteps,
  WorkflowClient,
} from '../lib/workflow';

/** Account manager workflow: step-by-step follow-up per client (see lib/workflow.ts). */
const router = Router();
const clientAccess = requireAnyFeature(['closed_clients', 'closed_clients.tab.overview', 'closed_clients.onboarding']);
const amAccess = requireFeature('team.tab.account_managers');
const EDIT_ROLES = ['owner', 'team_leader', 'account_manager'];
const CLIENT_COLS = 'id, name, status, engagement_type, start_date, created_at, account_manager_id, pipeline_stage';

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Step rows with their template, ordered for display. */
async function stepsFor(clientIds: string[], cycles?: string[]) {
  let q = supabaseAdmin
    .from('client_workflow_steps')
    .select('id, client_id, template_id, cycle, due_date, status, done_at, done_by, auto_done, scheduled_date, notes, template:workflow_step_templates(title_ar, title_en, position, phase, auto_rule, needs_date, active), done_by_profile:profiles!done_by(name)')
    .in('client_id', clientIds);
  if (cycles) q = q.in('cycle', cycles);
  const { data, error } = await q;
  if (error) throw error;
  const today = cairoToday();
  return (data || [])
    .filter((r: any) => r.template && (r.template.active || r.status !== 'pending'))
    .map((r: any) => ({
      id: r.id,
      client_id: r.client_id,
      cycle: r.cycle,
      title_ar: r.template.title_ar,
      title_en: r.template.title_en,
      position: r.template.position,
      phase: r.template.phase,
      auto_rule: r.template.auto_rule,
      needs_date: r.template.needs_date,
      due_date: r.due_date,
      status: r.status,
      done_at: r.done_at,
      done_by_name: r.done_by_profile?.name || null,
      auto_done: r.auto_done,
      scheduled_date: r.scheduled_date,
      notes: r.notes,
      overdue: r.status === 'pending' && r.due_date < today,
      days_late: r.status === 'pending' && r.due_date < today ? daysBetween(r.due_date, today) : 0,
    }))
    .sort((a: any, b: any) => (a.cycle === b.cycle ? a.position - b.position : a.cycle === 'onboarding' ? -1 : b.cycle === 'onboarding' ? 1 : a.cycle.localeCompare(b.cycle)));
}

// GET /api/workflow/templates — the agency's steps (inactive ones too, for the settings screen).
router.get('/templates', authMiddleware, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json({ templates: await loadTemplates(true) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load steps' });
  }
});

function parseTemplateBody(body: any, partial: boolean): { data?: Record<string, any>; error?: string } {
  const data: Record<string, any> = {};
  if (body.title_ar !== undefined || !partial) {
    const t = typeof body.title_ar === 'string' ? body.title_ar.trim() : '';
    if (!t || t.length > 200) return { error: 'Step name is required (up to 200 characters)' };
    data.title_ar = t;
  }
  if (body.title_en !== undefined) {
    const t = typeof body.title_en === 'string' ? body.title_en.trim() : '';
    if (t.length > 200) return { error: 'English name is too long' };
    data.title_en = t || null;
  }
  if (body.phase !== undefined || !partial) {
    if (body.phase !== 'onboarding' && body.phase !== 'monthly') return { error: "phase must be 'onboarding' or 'monthly'" };
    data.phase = body.phase;
  }
  if (body.due_day !== undefined || !partial) {
    const n = Number(body.due_day);
    if (!Number.isInteger(n) || n < -31 || n > 90) return { error: 'Days must be a whole number between -31 and 90' };
    data.due_day = n;
  }
  if (body.position !== undefined) {
    const n = Number(body.position);
    if (!Number.isInteger(n) || n < 0 || n > 1000) return { error: 'Invalid position' };
    data.position = n;
  }
  if (body.auto_rule !== undefined) {
    if (body.auto_rule !== null && !AUTO_RULES.includes(body.auto_rule)) return { error: 'Invalid automatic rule' };
    data.auto_rule = body.auto_rule;
  }
  if (body.needs_date !== undefined) data.needs_date = !!body.needs_date;
  if (body.active !== undefined) data.active = !!body.active;
  return { data };
}

// POST /api/workflow/templates — add a step (Admin only).
router.post('/templates', authMiddleware, async (req: AuthRequest, res: Response): Promise<void> => {
  if (req.user!.role !== 'owner') { res.status(403).json({ error: 'Only the Admin can change the steps' }); return; }
  const { data, error } = parseTemplateBody(req.body || {}, false);
  if (error) { res.status(400).json({ error }); return; }
  try {
    if (data!.position === undefined) {
      const { data: last } = await supabaseAdmin.from('workflow_step_templates').select('position').order('position', { ascending: false }).limit(1);
      data!.position = (last?.[0]?.position ?? 0) + 1;
    }
    const { data: row, error: insErr } = await supabaseAdmin.from('workflow_step_templates').insert(data!).select().single();
    if (insErr) throw insErr;
    res.status(201).json({ template: row });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to add the step' });
  }
});

// PUT /api/workflow/templates/:id — edit a step (Admin only). Steps are turned off, never deleted.
router.put('/templates/:id', authMiddleware, async (req: AuthRequest, res: Response): Promise<void> => {
  if (req.user!.role !== 'owner') { res.status(403).json({ error: 'Only the Admin can change the steps' }); return; }
  const { data, error } = parseTemplateBody(req.body || {}, true);
  if (error) { res.status(400).json({ error }); return; }
  try {
    const { data: row, error: upErr } = await supabaseAdmin
      .from('workflow_step_templates')
      .update({ ...data, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (upErr) throw upErr;
    if (!row) { res.status(404).json({ error: 'Step not found' }); return; }
    // New timing applies to the steps already created too (except ones re-dated by hand).
    const resynced = data!.due_day !== undefined ? await resyncDueDates([row.id]) : 0;
    res.json({ template: row, resynced });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to save the step' });
  }
});

// GET /api/workflow/clients/:id?cycle=YYYY-MM — a client's steps (onboarding/project + the month).
router.get('/clients/:id', authMiddleware, clientAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const id = req.params.id as string;
  const today = cairoToday();
  const cycle = typeof req.query.cycle === 'string' && isValidCycle(req.query.cycle) ? req.query.cycle : today.slice(0, 7);
  try {
    const { data: client, error } = await supabaseAdmin.from('clients').select(CLIENT_COLS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!client || client.pipeline_stage !== 'won') { res.status(404).json({ error: 'Client not found' }); return; }

    await ensureSteps([client as WorkflowClient]);
    await syncAutoSteps([id]);

    const cycles = ['onboarding', 'project', cycle];
    const steps = await stepsFor([id], cycles);
    const { data: months } = await supabaseAdmin.from('client_workflow_steps').select('cycle').eq('client_id', id);
    const monthCycles = [...new Set((months || []).map((m: any) => m.cycle as string))].filter((c) => /^\d{4}-\d{2}$/.test(c)).sort();

    const role = req.user!.role;
    res.json({
      cycle,
      engagement_type: client.engagement_type || 'account',
      current_cycles: currentCycles(client as WorkflowClient, today),
      months: monthCycles,
      steps,
      canEdit: EDIT_ROLES.includes(role) && (role !== 'account_manager' || client.account_manager_id === req.user!.id),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load the steps' });
  }
});

// GET /api/workflow/summary — the current step of every won client (for the clients list).
router.get('/summary', authMiddleware, clientAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data: clients, error } = await supabaseAdmin
      .from('clients')
      .select(CLIENT_COLS)
      .eq('pipeline_stage', 'won')
      .eq('status', 'active');
    if (error) throw error;
    const list = (clients || []) as WorkflowClient[];
    if (list.length === 0) { res.json({ clients: {} }); return; }
    const today = cairoToday();
    const steps = await stepsFor(list.map((c) => c.id));
    const out: Record<string, any> = {};
    for (const c of list) {
      const cycles = new Set(currentCycles(c, today));
      const mine = steps.filter((s: any) => s.client_id === c.id && cycles.has(s.cycle));
      if (mine.length === 0) continue;
      const pending = mine.filter((s: any) => s.status === 'pending');
      const next = pending[0] || null;
      out[c.id] = {
        total: mine.length,
        done: mine.filter((s: any) => s.status !== 'pending').length,
        overdue: pending.filter((s: any) => s.overdue).length,
        next: next ? { title_ar: next.title_ar, title_en: next.title_en, due_date: next.due_date, overdue: next.overdue, days_late: next.days_late } : null,
      };
    }
    res.json({ clients: out });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load the steps' });
  }
});

// GET /api/workflow/overdue — overdue steps of all clients (Account Managers page).
router.get('/overdue', authMiddleware, amAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const overdue = await listOverdue();
    const amIds = [...new Set(overdue.map((o) => o.account_manager_id).filter(Boolean) as string[])];
    const { data: managers } = amIds.length
      ? await supabaseAdmin.from('profiles').select('id, name').in('id', amIds)
      : { data: [] as any[] };
    const nameOf = new Map((managers || []).map((m: any) => [m.id, m.name]));
    res.json({
      steps: overdue.map(({ reminded_at: _r, ...o }) => ({ ...o, account_manager_name: o.account_manager_id ? nameOf.get(o.account_manager_id) || null : null })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load overdue steps' });
  }
});

// PUT /api/workflow/steps/:id { action: 'done' | 'undo' | 'skip' | 'reschedule', scheduled_date?, due_date?, notes? }
router.put('/steps/:id', authMiddleware, clientAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const role = req.user!.role;
  if (!EDIT_ROLES.includes(role)) { res.status(403).json({ error: 'Not allowed to update steps' }); return; }
  const { action, scheduled_date, due_date, notes } = req.body || {};
  if (!['done', 'undo', 'skip', 'reschedule'].includes(action)) { res.status(400).json({ error: "action must be 'done', 'undo', 'skip' or 'reschedule'" }); return; }
  if (action === 'reschedule' && !isDate(due_date)) { res.status(400).json({ error: 'Enter a valid date' }); return; }
  if (scheduled_date != null && scheduled_date !== '' && !isDate(scheduled_date)) { res.status(400).json({ error: 'Invalid date' }); return; }
  if (notes != null && (typeof notes !== 'string' || notes.length > 1000)) { res.status(400).json({ error: 'Notes are too long' }); return; }

  try {
    const { data: step, error } = await supabaseAdmin
      .from('client_workflow_steps')
      .select('id, client_id, template:workflow_step_templates(needs_date), client:clients(account_manager_id)')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!step) { res.status(404).json({ error: 'Step not found' }); return; }
    const s: any = step;
    if (role === 'account_manager' && s.client?.account_manager_id !== req.user!.id) {
      res.status(403).json({ error: 'This client is assigned to another account manager' });
      return;
    }
    if (action === 'done' && s.template?.needs_date && !scheduled_date) {
      res.status(400).json({ error: 'Enter the date first' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, any> = { updated_at: nowIso };
    if (action === 'reschedule') {
      // This one client's date, set by hand: it no longer follows the template, and can be reminded again.
      Object.assign(updates, { due_date, reminded_at: null });
    } else if (action === 'undo') Object.assign(updates, { status: 'pending', done_at: null, done_by: null, auto_done: false });
    else Object.assign(updates, { status: action === 'done' ? 'done' : 'skipped', done_at: nowIso, done_by: req.user!.id, auto_done: false });
    if (scheduled_date !== undefined) updates.scheduled_date = scheduled_date || null;
    if (notes !== undefined) updates.notes = notes ? String(notes).trim() || null : null;

    const { error: upErr } = await supabaseAdmin.from('client_workflow_steps').update(updates).eq('id', s.id);
    if (upErr) throw upErr;
    const [updated] = await stepsFor([s.client_id]).then((rows) => rows.filter((r: any) => r.id === s.id));
    res.json({ step: updated });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update the step' });
  }
});

export default router;
