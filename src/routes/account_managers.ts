import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireFeature } from '../middleware/featureAccess';
import { calculateMonthlyDeliverables } from '../lib/report_deliverables';
import { KPI_TARGET_COLUMNS, KpiNumbers, actualsFromReport, targetsAchievement, targetsFromRow } from '../lib/kpiTargets';
import { workflowOnTimeByClient } from '../lib/workflow';

/**
 * Account Manager performance: one AM owns each won client (clients.account_manager_id),
 * and every KPI here is the sum of that AM's clients for one calendar month.
 */
const router = Router();
const amAccess = requireFeature('team.tab.account_managers');

// Weights of the overall score. A component with no data in the month is left out
// and the remaining weights are scaled up so the score is still out of 100.
// `targets` is the share of the client's monthly KPI targets reached (client_kpi_targets, set by the Admin).
// `workflow` is the share of the client's workflow steps due this month that were done on time.
const SCORE_WEIGHTS = { delivery: 25, onTime: 15, response: 15, growth: 15, targets: 15, workflow: 15 } as const;

// DM / client-chat reply time: at or under 1h scores 100, 24h or more scores 0.
const RESPONSE_FULL_MIN = 60;
const RESPONSE_ZERO_MIN = 24 * 60;

const PAGE = 1000;

/** Supabase caps a select at 1000 rows; read every page. */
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

/** Splits a large id list so `.in()` filters stay within URL limits. */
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

function isValidMonth(m: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
}

function monthBounds(m: string) {
  const [y, mo] = m.split('-').map(Number);
  const start = new Date(Date.UTC(y, mo - 1, 1));
  const end = new Date(Date.UTC(y, mo, 1));
  return { startIso: start.toISOString(), endIso: end.toISOString(), startDate: start.toISOString().slice(0, 10) };
}

function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (num: number, den: number): number | null => (den > 0 ? round1((num / den) * 100) : null);

function responseScore(avgMin: number | null): number | null {
  if (avgMin == null) return null;
  return clamp(100 - ((avgMin - RESPONSE_FULL_MIN) / (RESPONSE_ZERO_MIN - RESPONSE_FULL_MIN)) * 100);
}

/** Reach growth vs last month: 0% scores 50, +50% or more scores 100, -50% or less scores 0. */
function growthScore(growthPct: number | null): number | null {
  if (growthPct == null) return null;
  return clamp(50 + growthPct);
}

function weightedScore(parts: Record<keyof typeof SCORE_WEIGHTS, number | null>): number | null {
  let sum = 0;
  let weight = 0;
  (Object.keys(SCORE_WEIGHTS) as Array<keyof typeof SCORE_WEIGHTS>).forEach((k) => {
    const v = parts[k];
    if (v == null) return;
    sum += v * SCORE_WEIGHTS[k];
    weight += SCORE_WEIGHTS[k];
  });
  return weight > 0 ? Math.round(sum / weight) : null;
}

/**
 * For each thread, the minutes between a customer message and the next team reply.
 * Customer messages still waiting at the end are counted as unanswered.
 */
function replyTimes(
  messages: Array<{ thread: string; at: string; fromCustomer: boolean }>
): { minutes: number[]; unanswered: number } {
  const byThread = new Map<string, typeof messages>();
  messages.forEach((m) => {
    const list = byThread.get(m.thread) || [];
    list.push(m);
    byThread.set(m.thread, list);
  });

  const minutes: number[] = [];
  let unanswered = 0;
  byThread.forEach((list) => {
    list.sort((a, b) => a.at.localeCompare(b.at));
    let waitingSince: string | null = null;
    list.forEach((m) => {
      if (m.fromCustomer) {
        if (!waitingSince) waitingSince = m.at;
      } else if (waitingSince) {
        minutes.push((new Date(m.at).getTime() - new Date(waitingSince).getTime()) / 60000);
        waitingSince = null;
      }
    });
    if (waitingSince) unanswered++;
  });
  return { minutes, unanswered };
}

const avg = (arr: number[]): number | null => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

function monthlyContractValue(c: { amount: any; billing_cycle: string }): number {
  const amount = Number(c.amount) || 0;
  if (c.billing_cycle === 'quarterly') return amount / 3;
  if (c.billing_cycle === 'yearly') return amount / 12;
  return amount;
}

interface ClientKpi {
  id: string;
  name: string;
  company: string | null;
  logo_url: string | null;
  status: string;
  deliverables: { target: number; delivered: number; rate: number | null };
  tasks: { due: number; onTime: number; late: number; overdue: number; onTimeRate: number | null };
  results: { reach: number; views: number; interactions: number; followerGrowth: number; messages: number; prevReach: number; reachGrowth: number | null; hasReport: boolean };
  dmResponse: { avgMinutes: number | null; replies: number; unanswered: number };
  chatResponse: { avgMinutes: number | null; replies: number; unanswered: number };
  meetings: number;
  mrr: number;
  renewalsThisMonth: number;
  kpiTargets: { targets: KpiNumbers; achievement: number | null } | null;
  workflow: { due: number; onTime: number; rate: number | null };
  health: 'good' | 'warning' | 'risk' | 'unknown';
  score: number | null;
}

async function computeMonth(month: string, managerIds: string[]) {
  const { startIso, endIso, startDate } = monthBounds(month);
  const prevStartDate = monthBounds(shiftMonth(month, -1)).startDate;
  const nowIso = new Date().toISOString();

  const { data: clientRows, error: clientsErr } = await supabaseAdmin
    .from('clients')
    .select('id, name, company, logo_url, status, user_id, account_manager_id, num_posts, num_reels, num_stories, num_photos')
    .eq('pipeline_stage', 'won')
    // One-off projects are listed apart and stay out of the score and comparison.
    .eq('engagement_type', 'account')
    .in('account_manager_id', managerIds.length ? managerIds : ['00000000-0000-0000-0000-000000000000']);
  if (clientsErr) throw clientsErr;

  const clients = clientRows || [];
  const clientIds = clients.map((c) => c.id);
  const clientUserIds = new Set(clients.map((c) => c.user_id).filter(Boolean));

  const [tasks, reports, conversations, chatMessages, meetings, contracts, delivered] = await Promise.all([
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('tasks')
        .select('id, client_id, status, due_date, updated_at')
        .in('client_id', ids)
        .gte('due_date', startIso)
        .lt('due_date', endIso)
        .range(f, t)
    ),
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('client_reports')
        .select('client_id, report_month, reach, views, interactions, follower_growth, messages')
        .in('client_id', ids)
        .in('report_month', [startDate, prevStartDate])
        .range(f, t)
    ),
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin.from('social_conversations').select('id, client_id').in('client_id', ids).range(f, t)
    ),
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('client_messages')
        .select('client_id, sender_id, created_at')
        .in('client_id', ids)
        .gte('created_at', startIso)
        .lt('created_at', endIso)
        .range(f, t)
    ),
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('client_meetings')
        .select('client_id, status')
        .in('client_id', ids)
        .gte('scheduled_at', startIso)
        .lt('scheduled_at', endIso)
        .range(f, t)
    ),
    fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('contracts')
        .select('client_id, amount, billing_cycle, status, renewal_date')
        .in('client_id', ids)
        .range(f, t)
    ),
    Promise.all(clients.map((c) => calculateMonthlyDeliverables(c.id, month))),
  ]);

  // Monthly KPI targets. If the table is not there yet, the score is computed without them.
  let kpiTargetRows: any[] = [];
  try {
    kpiTargetRows = await fetchAllIn(clientIds, (ids, f, t) =>
      supabaseAdmin
        .from('client_kpi_targets')
        .select(`client_id, ${KPI_TARGET_COLUMNS}`)
        .in('client_id', ids)
        .eq('month', month)
        .range(f, t)
    );
  } catch (err) {
    console.warn('KPI targets unavailable, scoring without them:', (err as any)?.message || err);
  }

  // Workflow steps done on time. If the tables are not there yet, the score is computed without them.
  let workflowByClient = new Map<string, { due: number; onTime: number }>();
  try {
    workflowByClient = await workflowOnTimeByClient(clientIds, month);
  } catch (err) {
    console.warn('Workflow steps unavailable, scoring without them:', (err as any)?.message || err);
  }

  // Task completion time: when the last assignee submitted, else the task's last update.
  const taskIds = tasks.map((t: any) => t.id);
  const assignees = await fetchAllIn(taskIds, (ids, f, t) =>
    supabaseAdmin.from('task_assignees').select('task_id, submitted_at').in('task_id', ids).range(f, t)
  );
  const submittedAt = new Map<string, string>();
  assignees.forEach((a: any) => {
    if (!a.submitted_at) return;
    const prev = submittedAt.get(a.task_id);
    if (!prev || a.submitted_at > prev) submittedAt.set(a.task_id, a.submitted_at);
  });

  // DM reply times for the month.
  const convClient = new Map<string, string>();
  conversations.forEach((c: any) => convClient.set(c.id, c.client_id));
  const dmMessages = await fetchAllIn([...convClient.keys()], (ids, f, t) =>
    supabaseAdmin
      .from('social_messages')
      .select('conversation_uuid, direction, created_at')
      .in('conversation_uuid', ids)
      .gte('created_at', startIso)
      .lt('created_at', endIso)
      .range(f, t)
  );

  const perClient: ClientKpi[] = clients.map((c, idx) => {
    const del = delivered[idx];
    const pairs: Array<[number, number]> = [
      [c.num_posts || 0, del.num_posts],
      [c.num_reels || 0, del.num_reels],
      [c.num_stories || 0, del.num_stories],
      [c.num_photos || 0, del.num_photos],
    ];
    const target = pairs.reduce((s, [t]) => s + t, 0);
    // Extra posts of one type don't make up for missing reels of another.
    const deliveredCapped = pairs.reduce((s, [t, d]) => s + Math.min(t, d), 0);

    const cTasks = tasks.filter((t: any) => t.client_id === c.id);
    let onTime = 0;
    let late = 0;
    let overdue = 0;
    cTasks.forEach((t: any) => {
      if (t.status === 'completed') {
        const doneAt = submittedAt.get(t.id) || t.updated_at;
        if (doneAt && doneAt <= t.due_date) onTime++;
        else late++;
      } else if (t.due_date < nowIso) {
        overdue++;
      }
    });
    const dueCount = onTime + late + overdue;

    const cur = reports.find((r: any) => r.client_id === c.id && r.report_month === startDate);
    const prev = reports.find((r: any) => r.client_id === c.id && r.report_month === prevStartDate);
    const reach = cur?.reach || 0;
    const prevReach = prev?.reach || 0;

    const dm = replyTimes(
      dmMessages
        .filter((m: any) => convClient.get(m.conversation_uuid) === c.id)
        .map((m: any) => ({ thread: m.conversation_uuid, at: m.created_at, fromCustomer: m.direction === 'inbound' }))
    );
    const chat = replyTimes(
      chatMessages
        .filter((m: any) => m.client_id === c.id)
        .map((m: any) => ({ thread: c.id, at: m.created_at, fromCustomer: m.sender_id === c.user_id || clientUserIds.has(m.sender_id) }))
    );

    const cContracts = contracts.filter((k: any) => k.client_id === c.id);
    const mrr = cContracts.filter((k: any) => k.status === 'active').reduce((s: number, k: any) => s + monthlyContractValue(k), 0);
    const renewals = cContracts.filter((k: any) => k.renewal_date && k.renewal_date >= startDate && k.renewal_date < endIso.slice(0, 10)).length;

    const deliveryRate = pct(deliveredCapped, target);
    const onTimeRate = pct(onTime, dueCount);
    const reachGrowth = cur && prev && prevReach > 0 ? round1(((reach - prevReach) / prevReach) * 100) : null;
    const allReplies = [...dm.minutes, ...chat.minutes];
    const targetRow = kpiTargetRows.find((r: any) => r.client_id === c.id);
    const kpiTargets = targetRow ? targetsFromRow(targetRow) : null;
    const targetsRate = kpiTargets ? targetsAchievement(kpiTargets, actualsFromReport(cur)) : null;
    const wf = workflowByClient.get(c.id) || { due: 0, onTime: 0 };
    const workflowRate = pct(wf.onTime, wf.due);
    const score = weightedScore({
      delivery: deliveryRate,
      onTime: onTimeRate,
      response: responseScore(avg(allReplies)),
      growth: growthScore(reachGrowth),
      targets: targetsRate,
      workflow: workflowRate,
    });

    return {
      id: c.id,
      name: c.name,
      company: c.company,
      logo_url: c.logo_url,
      status: c.status,
      deliverables: { target, delivered: deliveredCapped, rate: deliveryRate },
      tasks: { due: dueCount, onTime, late, overdue, onTimeRate },
      results: {
        reach,
        views: cur?.views || 0,
        interactions: cur?.interactions || 0,
        followerGrowth: cur?.follower_growth || 0,
        messages: cur?.messages || 0,
        prevReach,
        reachGrowth,
        hasReport: !!cur,
      },
      dmResponse: { avgMinutes: avg(dm.minutes), replies: dm.minutes.length, unanswered: dm.unanswered },
      chatResponse: { avgMinutes: avg(chat.minutes), replies: chat.minutes.length, unanswered: chat.unanswered },
      meetings: meetings.filter((m: any) => m.client_id === c.id && m.status !== 'cancelled').length,
      mrr: Math.round(mrr),
      renewalsThisMonth: renewals,
      kpiTargets: kpiTargets ? { targets: kpiTargets, achievement: targetsRate } : null,
      workflow: { due: wf.due, onTime: wf.onTime, rate: workflowRate },
      health: score == null ? 'unknown' : score >= 75 ? 'good' : score >= 50 ? 'warning' : 'risk',
      score,
      _manager: c.account_manager_id,
      _replyMinutes: allReplies,
      _reachPair: cur && prev ? [reach, prevReach] : null,
    } as ClientKpi & { _manager: string; _replyMinutes: number[]; _reachPair: [number, number] | null };
  });

  return perClient as Array<ClientKpi & { _manager: string; _replyMinutes: number[]; _reachPair: [number, number] | null }>;
}

function summarize(clients: Awaited<ReturnType<typeof computeMonth>>) {
  const active = clients.filter((c) => c.status === 'active');
  const target = clients.reduce((s, c) => s + c.deliverables.target, 0);
  const delivered = clients.reduce((s, c) => s + c.deliverables.delivered, 0);
  const onTime = clients.reduce((s, c) => s + c.tasks.onTime, 0);
  const late = clients.reduce((s, c) => s + c.tasks.late, 0);
  const overdue = clients.reduce((s, c) => s + c.tasks.overdue, 0);
  const replies = clients.flatMap((c) => c._replyMinutes);
  const pairs = clients.map((c) => c._reachPair).filter(Boolean) as Array<[number, number]>;
  const reachNow = pairs.reduce((s, [a]) => s + a, 0);
  const reachPrev = pairs.reduce((s, [, b]) => s + b, 0);
  const reachGrowth = reachPrev > 0 ? round1(((reachNow - reachPrev) / reachPrev) * 100) : null;

  const deliveryRate = pct(delivered, target);
  const onTimeRate = pct(onTime, onTime + late + overdue);
  const avgReply = avg(replies);
  const achievements = clients.map((c) => c.kpiTargets?.achievement).filter((v): v is number => v != null);
  const targetsRate = achievements.length ? round1(achievements.reduce((s, v) => s + v, 0) / achievements.length) : null;
  const wfDue = clients.reduce((s, c) => s + c.workflow.due, 0);
  const wfOnTime = clients.reduce((s, c) => s + c.workflow.onTime, 0);
  const workflowRate = pct(wfOnTime, wfDue);

  return {
    clientsCount: clients.length,
    activeClients: active.length,
    mrr: clients.filter((c) => c.status === 'active').reduce((s, c) => s + c.mrr, 0),
    deliverables: { target, delivered, rate: deliveryRate },
    tasks: { onTime, late, overdue, onTimeRate },
    reach: clients.reduce((s, c) => s + c.results.reach, 0),
    interactions: clients.reduce((s, c) => s + c.results.interactions, 0),
    followerGrowth: clients.reduce((s, c) => s + c.results.followerGrowth, 0),
    reachGrowth,
    avgReplyMinutes: avgReply,
    unansweredThreads: clients.reduce((s, c) => s + c.dmResponse.unanswered + c.chatResponse.unanswered, 0),
    meetings: clients.reduce((s, c) => s + c.meetings, 0),
    renewalsThisMonth: clients.reduce((s, c) => s + c.renewalsThisMonth, 0),
    atRiskClients: clients.filter((c) => c.health === 'risk').length,
    missingReports: active.filter((c) => !c.results.hasReport).length,
    targetsRate,
    clientsWithTargets: clients.filter((c) => c.kpiTargets).length,
    workflow: { due: wfDue, onTime: wfOnTime, rate: workflowRate },
    score: weightedScore({
      delivery: deliveryRate,
      onTime: onTimeRate,
      response: responseScore(avgReply),
      growth: growthScore(reachGrowth),
      targets: targetsRate,
      workflow: workflowRate,
    }),
  };
}

function stripInternal(c: any): ClientKpi {
  const { _manager, _replyMinutes, _reachPair, ...rest } = c;
  return rest;
}

// GET /api/account-managers/performance?month=YYYY-MM
router.get('/performance', authMiddleware, amAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const month = typeof req.query.month === 'string' && isValidMonth(req.query.month)
    ? req.query.month
    : new Date().toISOString().slice(0, 7);

  try {
    const { data: managers, error } = await supabaseAdmin
      .from('profiles')
      .select('id, name, email, avatar_url')
      .eq('role', 'account_manager')
      .order('name', { ascending: true });
    if (error) throw error;

    const ids = (managers || []).map((m) => m.id);
    const [current, previous, projectsRes] = await Promise.all([
      computeMonth(month, ids),
      computeMonth(shiftMonth(month, -1), ids),
      supabaseAdmin
        .from('clients')
        .select('id, name, company, logo_url, status, account_manager_id')
        .eq('pipeline_stage', 'won')
        .eq('engagement_type', 'project')
        .in('account_manager_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
        .order('name', { ascending: true }),
    ]);
    if (projectsRes.error) throw projectsRes.error;
    const projects = projectsRes.data || [];

    const result = (managers || []).map((m) => {
      const mine = current.filter((c) => c._manager === m.id);
      const minePrev = previous.filter((c) => c._manager === m.id);
      return {
        manager: m,
        summary: summarize(mine),
        previous: summarize(minePrev),
        clients: mine.map(stripInternal).sort((a, b) => (a.score ?? 101) - (b.score ?? 101)),
        projects: projects
          .filter((p) => p.account_manager_id === m.id)
          .map(({ account_manager_id: _am, ...p }) => p),
      };
    });

    res.json({ month, weights: SCORE_WEIGHTS, managers: result, team: summarize(current) });
  } catch (err: any) {
    console.error('AM performance failed:', err);
    const missingColumn = String(err?.message || '').includes('account_manager_id');
    res.status(500).json({
      error: missingColumn
        ? 'Run add_account_manager_to_clients.sql in Supabase first (clients.account_manager_id is missing).'
        : err?.message || 'Failed to load account manager performance',
    });
  }
});

// GET /api/account-managers/assignments — won clients with their AM, plus the AM list
router.get('/assignments', authMiddleware, amAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [{ data: clients, error: cErr }, { data: managers, error: mErr }] = await Promise.all([
      supabaseAdmin
        .from('clients')
        .select('id, name, company, logo_url, status, account_manager_id, engagement_type')
        .eq('pipeline_stage', 'won')
        .order('name', { ascending: true }),
      supabaseAdmin
        .from('profiles')
        .select('id, name, avatar_url')
        .eq('role', 'account_manager')
        .order('name', { ascending: true }),
    ]);
    if (cErr) throw cErr;
    if (mErr) throw mErr;
    res.json({ clients: clients || [], managers: managers || [] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load assignments' });
  }
});

// PUT /api/account-managers/assignments/:clientId { account_manager_id: uuid | null }
router.put('/assignments/:clientId', authMiddleware, amAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { clientId } = req.params;
  const managerId: string | null = req.body?.account_manager_id || null;

  try {
    if (managerId) {
      const { data: profile } = await supabaseAdmin.from('profiles').select('role').eq('id', managerId).single();
      if (!profile || profile.role !== 'account_manager') {
        res.status(400).json({ error: 'Selected user is not an account manager' });
        return;
      }
    }

    const { data, error } = await supabaseAdmin
      .from('clients')
      .update({ account_manager_id: managerId })
      .eq('id', clientId)
      .eq('pipeline_stage', 'won')
      .select('id, account_manager_id')
      .single();
    if (error) throw error;
    res.json({ client: data });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to assign account manager' });
  }
});

export default router;
