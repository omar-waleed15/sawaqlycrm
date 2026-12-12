import { supabaseAdmin } from './supabase';

/**
 * Account manager workflow: a list of steps per client that the system follows up.
 *
 * - Onboarding steps run once when a client starts (agreement → kickoff → brief).
 * - Monthly steps repeat every month for main accounts (plan → shoot dates → … → report).
 * - A project runs its onboarding steps once and the production steps once (cycle 'project').
 *
 * Rows are created lazily for the current cycle only (no backfill of past months), and
 * a new row is never due sooner than two days after it is created, so turning this on
 * does not make every existing client overdue at once.
 *
 * due_day: for a monthly step it is the day of the month (3 = the 3rd; 35 = the 4th of the
 * next month; 0 or less = before the month starts). For an onboarding step it is the number
 * of days after the client starts.
 *
 * A step's date follows its template (resyncDueDates) until someone changes that one
 * client's date by hand, which marks the row as touched (updated_at moves past created_at).
 */

export type WorkflowPhase = 'onboarding' | 'monthly';
export type WorkflowAutoRule = 'agreement' | 'kickoff_meeting' | 'brief' | 'content_plan' | 'posts_scheduled' | 'report';
export type WorkflowStatus = 'pending' | 'done' | 'skipped';

export const AUTO_RULES: WorkflowAutoRule[] = ['agreement', 'kickoff_meeting', 'brief', 'content_plan', 'posts_scheduled', 'report'];

/** Clients that started before this date skip the onboarding steps (they are long past them). */
export const WORKFLOW_LAUNCH_DATE = '2026-12-01';
/** The first month that gets a monthly cycle. */
export const WORKFLOW_LAUNCH_MONTH = WORKFLOW_LAUNCH_DATE.slice(0, 7);
/** A newly created step is due no sooner than this many days after it is created. */
const MIN_LEAD_DAYS = 2;
/** Onboarding usually takes about a week; a project's production steps count from then. */
const PROJECT_PRODUCTION_OFFSET_DAYS = 7;

export interface WorkflowTemplate {
  id: string;
  phase: WorkflowPhase;
  title_ar: string;
  title_en: string | null;
  position: number;
  due_day: number;
  auto_rule: WorkflowAutoRule | null;
  needs_date: boolean;
  active: boolean;
}

export interface WorkflowClient {
  id: string;
  name?: string;
  status?: string | null;
  engagement_type?: string | null;
  start_date?: string | null;
  created_at?: string | null;
  account_manager_id?: string | null;
}

const PAGE = 1000;

async function fetchAll<T = any>(build: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

function chunk<T>(arr: T[], size = 150): T[][] {
  const res: T[][] = [];
  for (let i = 0; i < arr.length; i += size) res.push(arr.slice(i, i + size));
  return res;
}

async function fetchAllIn<T = any>(ids: string[], build: (ids: string[], from: number, to: number) => any): Promise<T[]> {
  if (ids.length === 0) return [];
  const parts = await Promise.all(chunk(ids).map((part) => fetchAll<T>((f, t) => build(part, f, t))));
  return parts.flat();
}

/** Today's date in Cairo, YYYY-MM-DD. */
export function cairoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** A timestamp's date in Cairo, YYYY-MM-DD. */
export function cairoDate(iso: string): string {
  return cairoToday(new Date(iso));
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function isValidCycle(c: string): boolean {
  return c === 'onboarding' || c === 'project' || /^\d{4}-(0[1-9]|1[0-2])$/.test(c);
}

function clientStart(c: WorkflowClient): string {
  if (c.start_date) return c.start_date.slice(0, 10);
  if (c.created_at) return cairoDate(c.created_at);
  return cairoToday();
}

const laterOf = (a: string, b: string) => (a > b ? a : b);

export async function loadTemplates(includeInactive = false): Promise<WorkflowTemplate[]> {
  let q = supabaseAdmin.from('workflow_step_templates').select('*').order('position', { ascending: true });
  if (!includeInactive) q = q.eq('active', true);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as WorkflowTemplate[];
}

/** The cycles a client should have right now. */
export function currentCycles(c: WorkflowClient, today = cairoToday()): string[] {
  const start = clientStart(c);
  const cycles: string[] = [];
  if (start >= WORKFLOW_LAUNCH_DATE) cycles.push('onboarding');
  if (c.engagement_type === 'project') {
    cycles.push('project');
  } else {
    const month = today.slice(0, 7);
    if (month >= WORKFLOW_LAUNCH_MONTH && month >= start.slice(0, 7)) cycles.push(month);
  }
  return cycles;
}

function templatesForCycle(templates: WorkflowTemplate[], cycle: string): WorkflowTemplate[] {
  if (cycle === 'onboarding') return templates.filter((t) => t.phase === 'onboarding');
  // A project runs the production (monthly) steps once.
  return templates.filter((t) => t.phase === 'monthly');
}

/** A step's date. `createdDate` is the day its row was created: never due before that (plus a little lead time). */
function dueDateFor(t: Pick<WorkflowTemplate, 'due_day'>, cycle: string, c: WorkflowClient, createdDate: string): string {
  const earliest = addDays(createdDate, MIN_LEAD_DAYS);
  if (cycle === 'onboarding') {
    // Counted from the client's start, but never from before the row existed.
    const base = laterOf(clientStart(c), createdDate);
    return laterOf(addDays(base, t.due_day), t.due_day === 0 ? createdDate : earliest);
  }
  if (cycle === 'project') {
    const base = laterOf(clientStart(c), createdDate);
    return laterOf(addDays(base, PROJECT_PRODUCTION_OFFSET_DAYS + t.due_day), earliest);
  }
  // Monthly: due_day is the day of the month.
  return laterOf(addDays(`${cycle}-01`, t.due_day - 1), earliest);
}

/**
 * Re-dates pending steps after a template's timing changed. Steps someone re-dated by hand
 * for one client (updated_at past created_at) keep their date. A step moved to a later
 * date can be reminded again.
 */
export async function resyncDueDates(templateIds?: string[]): Promise<number> {
  const templates = await loadTemplates(true);
  const dueDayOf = new Map(templates.map((t) => [t.id, t.due_day]));
  const ids = templateIds ?? templates.map((t) => t.id);
  if (ids.length === 0) return 0;

  const rows = await fetchAll<any>((f, t) =>
    supabaseAdmin
      .from('client_workflow_steps')
      .select('id, template_id, cycle, due_date, created_at, updated_at, reminded_at, client:clients(id, start_date, created_at)')
      .eq('status', 'pending')
      .in('template_id', ids)
      .range(f, t)
  );
  const today = cairoToday();
  let changed = 0;
  for (const r of rows) {
    if (!r.client || dueDayOf.get(r.template_id) == null) continue;
    // Touched by hand: more than a few seconds between creation and the last update.
    if (Date.parse(r.updated_at) - Date.parse(r.created_at) > 5000) continue;
    const next = dueDateFor({ due_day: dueDayOf.get(r.template_id)! }, r.cycle, r.client, cairoDate(r.created_at));
    if (next === r.due_date) continue;
    const update: Record<string, any> = { due_date: next };
    if (r.reminded_at && next >= today) update.reminded_at = null;
    // updated_at is left alone on purpose: this is not a change by hand.
    const { error } = await supabaseAdmin.from('client_workflow_steps').update(update).eq('id', r.id).eq('status', 'pending');
    if (error) throw error;
    changed += 1;
  }
  return changed;
}

/** Creates any missing step rows for the given clients' current cycles. Existing rows are left as they are. */
export async function ensureSteps(clients: WorkflowClient[], templates?: WorkflowTemplate[]): Promise<void> {
  if (clients.length === 0) return;
  const tpl = templates ?? (await loadTemplates());
  if (tpl.length === 0) return;
  const today = cairoToday();

  const rows: any[] = [];
  for (const c of clients) {
    if (c.status && c.status !== 'active') continue;
    for (const cycle of currentCycles(c, today)) {
      for (const t of templatesForCycle(tpl, cycle)) {
        rows.push({ client_id: c.id, template_id: t.id, cycle, due_date: dueDateFor(t, cycle, c, today) });
      }
    }
  }
  for (const part of chunk(rows, 500)) {
    const { error } = await supabaseAdmin
      .from('client_workflow_steps')
      .upsert(part, { onConflict: 'client_id,template_id,cycle', ignoreDuplicates: true });
    if (error) throw error;
  }
}

function inCycle(dateStr: string | null | undefined, cycle: string): boolean {
  if (!dateStr) return false;
  if (cycle === 'project' || cycle === 'onboarding') return true;
  return dateStr.slice(0, 7) === cycle;
}

/**
 * Ticks pending steps whose condition the system can see (brief done, report added, ...).
 * A step that is already done is never un-ticked here.
 */
export async function syncAutoSteps(clientIds: string[], templates?: WorkflowTemplate[]): Promise<void> {
  if (clientIds.length === 0) return;
  const tpl = templates ?? (await loadTemplates(true));
  const ruleOf = new Map(tpl.filter((t) => t.auto_rule).map((t) => [t.id, t.auto_rule as WorkflowAutoRule]));
  if (ruleOf.size === 0) return;

  const pending = await fetchAllIn<any>(clientIds, (ids, f, t) =>
    supabaseAdmin
      .from('client_workflow_steps')
      .select('id, client_id, template_id, cycle')
      .in('client_id', ids)
      .eq('status', 'pending')
      .in('template_id', [...ruleOf.keys()])
      .range(f, t)
  );
  if (pending.length === 0) return;

  const rules = new Set(pending.map((p) => ruleOf.get(p.template_id)));
  const ids = [...new Set(pending.map((p) => p.client_id as string))];

  const [onboarding, meetings, plans, contents, reports] = await Promise.all([
    rules.has('brief')
      ? fetchAllIn<any>(ids, (x, f, t) => supabaseAdmin.from('client_onboarding').select('client_id, completed_steps').in('client_id', x).range(f, t))
      : Promise.resolve([]),
    rules.has('kickoff_meeting')
      ? fetchAllIn<any>(ids, (x, f, t) =>
          supabaseAdmin
            .from('client_meetings')
            .select('client_id')
            .in('client_id', x)
            .eq('meeting_type', 'onboarding')
            .eq('status', 'completed')
            .range(f, t)
        )
      : Promise.resolve([]),
    rules.has('content_plan')
      ? fetchAllIn<any>(ids, (x, f, t) =>
          supabaseAdmin.from('client_content_plans').select('client_id, scheduled_date, created_at').in('client_id', x).range(f, t)
        )
      : Promise.resolve([]),
    rules.has('posts_scheduled')
      ? fetchAllIn<any>(ids, (x, f, t) =>
          supabaseAdmin.from('contents').select('client_id, scheduled_date').in('client_id', x).not('scheduled_date', 'is', null).range(f, t)
        )
      : Promise.resolve([]),
    rules.has('report')
      ? fetchAllIn<any>(ids, (x, f, t) => supabaseAdmin.from('client_reports').select('client_id, report_month').in('client_id', x).range(f, t))
      : Promise.resolve([]),
  ]);

  const met = (p: any): boolean => {
    switch (ruleOf.get(p.template_id)) {
      case 'agreement':
        return true;
      case 'brief':
        return onboarding.some((o) => o.client_id === p.client_id && Array.isArray(o.completed_steps) && o.completed_steps.includes(1));
      case 'kickoff_meeting':
        return meetings.some((m) => m.client_id === p.client_id);
      case 'content_plan':
        return plans.some((pl) => pl.client_id === p.client_id && inCycle(pl.scheduled_date || pl.created_at, p.cycle));
      case 'posts_scheduled':
        return contents.some((c) => c.client_id === p.client_id && inCycle(c.scheduled_date, p.cycle));
      case 'report':
        return reports.some((r) => r.client_id === p.client_id && inCycle(r.report_month, p.cycle));
      default:
        return false;
    }
  };

  const doneIds = pending.filter(met).map((p) => p.id as string);
  const nowIso = new Date().toISOString();
  for (const part of chunk(doneIds, 150)) {
    const { error } = await supabaseAdmin
      .from('client_workflow_steps')
      .update({ status: 'done', auto_done: true, done_at: nowIso, updated_at: nowIso })
      .in('id', part)
      .eq('status', 'pending');
    if (error) throw error;
  }
}

/** Steps on time for the month's score: steps due in the month (up to today), skipped ones left out. */
export async function workflowOnTimeByClient(clientIds: string[], month: string): Promise<Map<string, { due: number; onTime: number }>> {
  const out = new Map<string, { due: number; onTime: number }>();
  if (clientIds.length === 0) return out;
  const today = cairoToday();
  const start = `${month}-01`;
  const end = addDays(`${month}-01`, 31).slice(0, 7) + '-01';
  const rows = await fetchAllIn<any>(clientIds, (ids, f, t) =>
    supabaseAdmin
      .from('client_workflow_steps')
      .select('client_id, due_date, status, done_at')
      .in('client_id', ids)
      .gte('due_date', start)
      .lt('due_date', end)
      .lt('due_date', today)
      .neq('status', 'skipped')
      .range(f, t)
  );
  for (const r of rows) {
    const cur = out.get(r.client_id) || { due: 0, onTime: 0 };
    cur.due += 1;
    if (r.status === 'done' && r.done_at && cairoDate(r.done_at) <= r.due_date) cur.onTime += 1;
    out.set(r.client_id, cur);
  }
  return out;
}

export interface OverdueStep {
  id: string;
  client_id: string;
  client_name: string;
  account_manager_id: string | null;
  title_ar: string;
  title_en: string | null;
  cycle: string;
  due_date: string;
  days_late: number;
  reminded_at: string | null;
}

/** Pending steps past their date, for active won clients. */
export async function listOverdue(): Promise<OverdueStep[]> {
  const today = cairoToday();
  const rows = await fetchAll<any>((f, t) =>
    supabaseAdmin
      .from('client_workflow_steps')
      .select('id, client_id, cycle, due_date, reminded_at, template:workflow_step_templates(title_ar, title_en, active), client:clients(name, status, pipeline_stage, account_manager_id)')
      .eq('status', 'pending')
      .lt('due_date', today)
      .order('due_date', { ascending: true })
      .range(f, t)
  );
  return rows
    .filter((r) => r.client && r.client.pipeline_stage === 'won' && r.client.status === 'active' && r.template?.active !== false)
    .map((r) => ({
      id: r.id,
      client_id: r.client_id,
      client_name: r.client.name,
      account_manager_id: r.client.account_manager_id,
      title_ar: r.template?.title_ar || '',
      title_en: r.template?.title_en || null,
      cycle: r.cycle,
      due_date: r.due_date,
      days_late: daysBetween(r.due_date, today),
      reminded_at: r.reminded_at,
    }));
}

let systemSenderId: string | null = null;

async function getSystemSender(): Promise<string | null> {
  if (systemSenderId) return systemSenderId;
  const { data } = await supabaseAdmin.from('profiles').select('id').eq('role', 'owner').order('created_at', { ascending: true }).limit(1);
  systemSenderId = data?.[0]?.id || null;
  return systemSenderId;
}

/**
 * Hourly job: create this month's steps, tick the ones the system can see, then send each
 * account manager one reminder listing their steps that just became overdue. Each step is
 * reminded once (reminded_at).
 */
export async function runWorkflowFollowUp(): Promise<{ reminded: number }> {
  const clients = await fetchAll<WorkflowClient>((f, t) =>
    supabaseAdmin
      .from('clients')
      .select('id, name, status, engagement_type, start_date, created_at, account_manager_id')
      .eq('pipeline_stage', 'won')
      .eq('status', 'active')
      .range(f, t)
  );
  const templates = await loadTemplates(true);
  await ensureSteps(clients, templates.filter((t) => t.active));
  await resyncDueDates();
  await syncAutoSteps(clients.map((c) => c.id), templates);

  const toRemind = (await listOverdue()).filter((s) => !s.reminded_at && s.account_manager_id);
  if (toRemind.length === 0) return { reminded: 0 };
  const sender = await getSystemSender();
  if (!sender) return { reminded: 0 };

  const base = (process.env.APP_PUBLIC_URL || '').replace(/\/$/, '');
  const byManager = new Map<string, OverdueStep[]>();
  toRemind.forEach((s) => byManager.set(s.account_manager_id!, [...(byManager.get(s.account_manager_id!) || []), s]));

  let reminded = 0;
  for (const [managerId, steps] of byManager) {
    const lines = steps.map((s) => `• ${s.client_name}: ${s.title_ar} (كان ميعادها ${s.due_date})`);
    const content = `⏰ خطوات متأخرة محتاجة متابعة:\n${lines.join('\n')}`;
    const firstClient = steps[0].client_id;
    const { error } = await supabaseAdmin.from('reminders').insert({
      sender_id: sender,
      receiver_id: managerId,
      content,
      attachments: [],
      review_link: base ? `${base}/dashboard/closed-clients/${firstClient}` : null,
    });
    if (error) {
      console.error('Workflow reminder failed:', error.message);
      continue;
    }
    const { error: markErr } = await supabaseAdmin
      .from('client_workflow_steps')
      .update({ reminded_at: new Date().toISOString() })
      .in('id', steps.map((s) => s.id));
    if (markErr) console.error('Workflow reminder mark failed:', markErr.message);
    reminded += steps.length;
  }
  return { reminded };
}

export function startWorkflowWorker(): { stop: () => void } {
  const run = () => {
    runWorkflowFollowUp().catch((err) => console.error('Workflow follow-up error:', err?.message || err));
  };
  const first = setTimeout(run, 60 * 1000);
  const timer = setInterval(run, 60 * 60 * 1000);
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
