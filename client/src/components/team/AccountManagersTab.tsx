'use client';

import type React from 'react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { accountManagersApi, workflowApi } from '@/lib/api';
import type { AmAssignmentsResponse, AmPerformanceResponse, AmSummary, AmClientKpi, EngagementType, WorkflowOverdueStep } from '@/types';
import EngagementTypeBadge, { engagementTypeOf } from '@/components/closed-client/EngagementTypeBadge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Gauge,
  ListChecks,
  Loader2,
  PackageCheck,
  Target,
  Timer,
  UserPlus,
} from 'lucide-react';

type View = 'compare' | 'assign';

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong';
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function initials(name: string) {
  return name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

/** Green / amber / red for a 0–100 value where higher is better. */
function tone(v: number | null | undefined): string {
  if (v == null) return 'text-muted-foreground';
  if (v >= 85) return 'text-emerald-600 dark:text-emerald-400';
  if (v >= 65) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function replyTone(min: number | null): string {
  if (min == null) return 'text-muted-foreground';
  if (min <= 60) return 'text-emerald-600 dark:text-emerald-400';
  if (min <= 240) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

const HEALTH_DOT: Record<AmClientKpi['health'], string> = {
  good: 'bg-emerald-500',
  warning: 'bg-amber-500',
  risk: 'bg-red-500',
  unknown: 'bg-muted-foreground/40',
};

/** Arrow vs last month. `lowerIsBetter` flips the colour for reply time. */
function Delta({ now, prev, lowerIsBetter = false, suffix = '' }: { now: number | null; prev: number | null; lowerIsBetter?: boolean; suffix?: string }) {
  if (now == null || prev == null) return null;
  const diff = Math.round((now - prev) * 10) / 10;
  if (diff === 0) return <span className="text-[10px] text-muted-foreground ms-1">=</span>;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center text-[10px] font-semibold ms-1 ${good ? 'text-emerald-600' : 'text-red-600'}`}>
      <Icon className="size-3" />
      {Math.abs(diff)}{suffix}
    </span>
  );
}

function StatCard({ label, value, sub, icon: Icon, className }: { label: string; value: string; sub?: string; icon: React.ComponentType<{ className?: string }>; className?: string }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <div className="size-8 rounded-[9px] bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center">
          <Icon className="size-4" />
        </div>
      </CardHeader>
      <CardContent>
        <div className={`text-2xl font-bold tabular-nums ${className || ''}`}>{value}</div>
        {sub && <div className="text-[11px] text-muted-foreground mt-1">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export default function AccountManagersTab() {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (ar: string, en: string) => (isAr ? ar : en);

  const [view, setView] = useState<View>('compare');
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState<AmPerformanceResponse | null>(null);
  const [assign, setAssign] = useState<AmAssignmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [assignType, setAssignType] = useState<'all' | EngagementType>('all');
  // Workflow steps past their date, across all clients (null while loading or if it fails).
  const [overdueSteps, setOverdueSteps] = useState<WorkflowOverdueStep[] | null>(null);
  const [showAllOverdue, setShowAllOverdue] = useState(false);

  const nf = useMemo(() => new Intl.NumberFormat(isAr ? 'ar-EG' : 'en-US'), [isAr]);
  const fmtPct = (v: number | null) => (v == null ? '—' : `${v}%`);
  const fmtMin = (m: number | null) => {
    if (m == null) return '—';
    if (m < 60) return L(`${m} د`, `${m}m`);
    const h = Math.round((m / 60) * 10) / 10;
    return L(`${h} س`, `${h}h`);
  };

  // Bumped after an assignment changes, to re-fetch the KPIs for the same month.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    accountManagersApi
      .performance(month)
      .then((res) => { if (alive) { setData(res); setError(''); } })
      .catch((e: unknown) => { if (alive) setError(errorMessage(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [month, reloadKey]);

  useEffect(() => {
    let alive = true;
    workflowApi
      .overdue()
      .then((res) => { if (alive) setOverdueSteps(res.steps); })
      .catch(() => { if (alive) setOverdueSteps([]); });
    return () => { alive = false; };
  }, [reloadKey]);

  useEffect(() => {
    let alive = true;
    accountManagersApi
      .assignments()
      .then((res) => { if (alive) setAssign(res); })
      .catch((e: unknown) => { if (alive) setError(errorMessage(e)); });
    return () => { alive = false; };
  }, []);

  const changeMonth = (m: string) => {
    setMonth(m);
    setLoading(true);
  };

  const unassignedCount = assign?.clients.filter((c) => !c.account_manager_id).length ?? 0;

  const ranked = useMemo(
    () => [...(data?.managers || [])].sort((a, b) => (b.summary.score ?? -1) - (a.summary.score ?? -1)),
    [data]
  );

  const handleAssign = async (clientId: string, managerId: string) => {
    setSavingId(clientId);
    try {
      await accountManagersApi.assign(clientId, managerId || null);
      setAssign((prev) =>
        prev ? { ...prev, clients: prev.clients.map((c) => (c.id === clientId ? { ...c, account_manager_id: managerId || null } : c)) } : prev
      );
      setReloadKey((k) => k + 1);
    } catch (e: unknown) {
      alert(errorMessage(e));
    } finally {
      setSavingId(null);
    }
  };

  const team: AmSummary | undefined = data?.team;

  return (
    <div className="flex flex-col gap-5">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40">
          {(['compare', 'assign'] as View[]).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                view === v ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {v === 'compare' ? L('مقارنة الأداء', 'Compare') : L('تعيين العملاء', 'Assign clients')}
              {v === 'assign' && unassignedCount > 0 && (
                <span className="ms-1.5 rounded-full bg-red-500 text-white px-1.5 text-[10px]">{unassignedCount}</span>
              )}
            </button>
          ))}
        </div>
        {view === 'compare' && (
          <div className="flex items-center gap-2">
            {loading && data && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            <span className="text-xs text-muted-foreground">{L('الشهر', 'Month')}</span>
            <Input type="month" value={month} max={currentMonth()} onChange={(e) => e.target.value && changeMonth(e.target.value)} className="w-40 h-9" />
          </div>
        )}
      </div>

      {error && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm px-3 py-2 rounded-md">{error}</div>
      )}

      {view === 'compare' && unassignedCount > 0 && (
        <button
          onClick={() => setView('assign')}
          className="flex items-center gap-2 text-start text-sm rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300 cursor-pointer"
        >
          <AlertTriangle className="size-4 shrink-0" />
          {L(
            `${unassignedCount} عميل من غير مدير حساب، ومش داخلين في المقارنة. اضغط هنا لتعيينهم.`,
            `${unassignedCount} clients have no account manager and are left out of the comparison. Click to assign them.`
          )}
        </button>
      )}

      {view === 'compare' ? (
        loading && !data ? (
          <div className="flex justify-center py-16"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
        ) : data ? (
          <>
            {/* Team totals */}
            {team && (
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                <StatCard label={L('متوسط Score الفريق', 'Team score')} value={team.score == null ? '—' : String(team.score)} sub={L('من 100', 'out of 100')} icon={Gauge} className={tone(team.score)} />
                <StatCard label={L('نسبة التسليمات', 'Deliverables done')} value={fmtPct(team.deliverables.rate)} sub={`${nf.format(team.deliverables.delivered)} / ${nf.format(team.deliverables.target)}`} icon={PackageCheck} className={tone(team.deliverables.rate)} />
                <StatCard label={L('التسليم في الميعاد', 'On-time tasks')} value={fmtPct(team.tasks.onTimeRate)} sub={L(`${team.tasks.overdue} متأخر لسه مفتوح`, `${team.tasks.overdue} overdue still open`)} icon={Timer} className={tone(team.tasks.onTimeRate)} />
                <StatCard label={L('متوسط وقت الرد', 'Avg reply time')} value={fmtMin(team.avgReplyMinutes)} sub={L(`${team.unansweredThreads} محادثة مستنية رد`, `${team.unansweredThreads} threads awaiting reply`)} icon={Clock} className={replyTone(team.avgReplyMinutes)} />
                <StatCard label={L('تحقيق أهداف الـ KPI', 'KPI targets reached')} value={fmtPct(team.targetsRate)} sub={L(`${team.clientsWithTargets} عميل ليه أهداف الشهر ده`, `${team.clientsWithTargets} clients with targets this month`)} icon={Target} className={tone(team.targetsRate)} />
                <StatCard label={L('الخطوات في الميعاد', 'Steps on time')} value={fmtPct(team.workflow?.rate ?? null)} sub={L(`${team.workflow?.onTime ?? 0} من ${team.workflow?.due ?? 0} خطوة الشهر ده`, `${team.workflow?.onTime ?? 0} of ${team.workflow?.due ?? 0} steps this month`)} icon={ListChecks} className={tone(team.workflow?.rate ?? null)} />
              </div>
            )}

            {/* Overdue workflow steps */}
            {overdueSteps && overdueSteps.length > 0 && (
              <Card className="border-red-200 dark:border-red-900">
                <CardContent className="p-0">
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-border text-sm font-semibold text-red-600">
                    <AlertTriangle className="size-4" />
                    {L(`${overdueSteps.length} خطوة متأخرة عند العملاء`, `${overdueSteps.length} overdue client steps`)}
                    <span className="text-xs font-normal text-muted-foreground">{L('(النهارده، مش مرتبطة بالشهر اللي فوق)', '(today, not tied to the month above)')}</span>
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-muted-foreground">
                        <th className="text-start font-semibold px-4 py-2">{L('العميل', 'Client')}</th>
                        <th className="text-start font-semibold px-2 py-2">{L('الخطوة', 'Step')}</th>
                        <th className="text-start font-semibold px-2 py-2">{L('مدير الحساب', 'Account manager')}</th>
                        <th className="text-center font-semibold px-2 py-2">{L('كان ميعادها', 'Was due')}</th>
                        <th className="text-center font-semibold px-2 py-2">{L('متأخرة', 'Late')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(showAllOverdue ? overdueSteps : overdueSteps.slice(0, 8)).map((o) => (
                        <tr key={o.id} className="border-t border-border/60">
                          <td className="px-4 py-2">
                            <a href={`/dashboard/closed-clients/${o.client_id}`} className="font-medium hover:underline">{o.client_name}</a>
                          </td>
                          <td className="px-2 py-2">{isAr ? o.title_ar : o.title_en || o.title_ar}</td>
                          <td className="px-2 py-2">{o.account_manager_name || <span className="text-amber-600">{L('من غير مدير حساب', 'Unassigned')}</span>}</td>
                          <td className="px-2 py-2 text-center tabular-nums">{o.due_date}</td>
                          <td className="px-2 py-2 text-center tabular-nums font-semibold text-red-600">{L(`${o.days_late} يوم`, `${o.days_late}d`)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {overdueSteps.length > 8 && (
                    <button type="button" onClick={() => setShowAllOverdue((v) => !v)} className="w-full border-t border-border py-2 text-xs font-semibold text-[#1D61E7] hover:bg-muted/40">
                      {showAllOverdue ? L('عرض أقل', 'Show less') : L(`عرض الكل (${overdueSteps.length})`, `Show all (${overdueSteps.length})`)}
                    </button>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Comparison table */}
            <Card>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="text-start font-semibold px-4 py-3">#</th>
                      <th className="text-start font-semibold px-2 py-3">{L('مدير الحساب', 'Account manager')}</th>
                      <th className="text-center font-semibold px-2 py-3">Score</th>
                      <th className="text-center font-semibold px-2 py-3">{L('العملاء', 'Clients')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('قيمة العقود/شهر', 'MRR')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('التسليمات', 'Deliverables')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('في الميعاد', 'On time')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('الخطوات', 'Steps')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('وقت الرد', 'Reply')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('نمو الـ Reach', 'Reach growth')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('اجتماعات', 'Meetings')}</th>
                      <th className="text-center font-semibold px-2 py-3">{L('عملاء في خطر', 'At risk')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.length === 0 && (
                      <tr><td colSpan={12} className="text-center text-muted-foreground py-10">{L('مفيش موظفين بدور Account Manager', 'No users with the Account Manager role')}</td></tr>
                    )}
                    {ranked.map((r, i) => {
                      const s = r.summary;
                      const p = r.previous;
                      const open = expanded === r.manager.id;
                      return (
                        <Fragment key={r.manager.id}>
                          <tr
                            onClick={() => setExpanded(open ? null : r.manager.id)}
                            className="border-b border-border hover:bg-muted/40 cursor-pointer"
                          >
                            <td className="px-4 py-3 text-muted-foreground tabular-nums">{i + 1}</td>
                            <td className="px-2 py-3">
                              <div className="flex items-center gap-2">
                                {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground rtl:rotate-180" />}
                                <Avatar className="size-7"><AvatarFallback className="text-[10px]">{initials(r.manager.name)}</AvatarFallback></Avatar>
                                <span className="font-medium">{r.manager.name}</span>
                              </div>
                            </td>
                            <td className="px-2 py-3 text-center">
                              <span className={`text-base font-bold tabular-nums ${tone(s.score)}`}>{s.score ?? '—'}</span>
                              <Delta now={s.score} prev={p.score} />
                            </td>
                            <td className="px-2 py-3 text-center tabular-nums">
                              {s.activeClients}{s.clientsCount > s.activeClients && <span className="text-muted-foreground text-xs"> / {s.clientsCount}</span>}
                              {(r.projects?.length ?? 0) > 0 && (
                                <div className="text-[10px] text-violet-600 dark:text-violet-300">+{r.projects!.length} {L('مشروع', 'projects')}</div>
                              )}
                            </td>
                            <td className="px-2 py-3 text-center tabular-nums">{nf.format(s.mrr)}</td>
                            <td className="px-2 py-3 text-center">
                              <span className={`font-semibold tabular-nums ${tone(s.deliverables.rate)}`}>{fmtPct(s.deliverables.rate)}</span>
                              <Delta now={s.deliverables.rate} prev={p.deliverables.rate} />
                            </td>
                            <td className="px-2 py-3 text-center">
                              <span className={`font-semibold tabular-nums ${tone(s.tasks.onTimeRate)}`}>{fmtPct(s.tasks.onTimeRate)}</span>
                              <Delta now={s.tasks.onTimeRate} prev={p.tasks.onTimeRate} />
                            </td>
                            <td className="px-2 py-3 text-center">
                              <span className={`font-semibold tabular-nums ${tone(s.workflow?.rate ?? null)}`}>{fmtPct(s.workflow?.rate ?? null)}</span>
                              <Delta now={s.workflow?.rate ?? null} prev={p.workflow?.rate ?? null} />
                            </td>
                            <td className="px-2 py-3 text-center">
                              <span className={`font-semibold tabular-nums ${replyTone(s.avgReplyMinutes)}`}>{fmtMin(s.avgReplyMinutes)}</span>
                            </td>
                            <td className="px-2 py-3 text-center">
                              <span className={`font-semibold tabular-nums ${s.reachGrowth == null ? 'text-muted-foreground' : s.reachGrowth >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {s.reachGrowth == null ? '—' : `${s.reachGrowth > 0 ? '+' : ''}${s.reachGrowth}%`}
                              </span>
                            </td>
                            <td className="px-2 py-3 text-center tabular-nums">{s.meetings}</td>
                            <td className="px-2 py-3 text-center">
                              {s.atRiskClients > 0 ? <Badge variant="destructive">{s.atRiskClients}</Badge> : <span className="text-muted-foreground">0</span>}
                            </td>
                          </tr>
                          {open && (
                            <tr className="bg-muted/20 border-b border-border">
                              <td colSpan={12} className="px-4 py-4">
                                {s.missingReports > 0 && (
                                  <div className="text-xs text-amber-700 dark:text-amber-400 mb-3">
                                    {L(
                                      `${s.missingReports} عميل نشط مالوش تقرير شهري للشهر ده، فنمو الـ Reach بتاعهم مش محسوب.`,
                                      `${s.missingReports} active clients have no monthly report this month, so their reach growth is not counted.`
                                    )}
                                  </div>
                                )}
                                {r.clients.length === 0 ? (
                                  <div className="text-sm text-muted-foreground">{L('مفيش عملاء متعينين لمدير الحساب ده', 'No clients assigned to this account manager')}</div>
                                ) : (
                                  <table className="w-full text-xs">
                                    <thead>
                                      <tr className="text-muted-foreground">
                                        <th className="text-start font-semibold py-2">{L('العميل', 'Client')}</th>
                                        <th className="text-center font-semibold py-2">Score</th>
                                        <th className="text-center font-semibold py-2">{L('اتسلّم / المتفق', 'Delivered / target')}</th>
                                        <th className="text-center font-semibold py-2">{L('تاسكات في الميعاد', 'Tasks on time')}</th>
                                        <th className="text-center font-semibold py-2">{L('متأخر مفتوح', 'Overdue')}</th>
                                        <th className="text-center font-semibold py-2">Reach</th>
                                        <th className="text-center font-semibold py-2">{L('أهداف الـ KPI', 'KPI targets')}</th>
                                        <th className="text-center font-semibold py-2">{L('الخطوات في الميعاد', 'Steps on time')}</th>
                                        <th className="text-center font-semibold py-2">{L('رد الـ DM', 'DM reply')}</th>
                                        <th className="text-center font-semibold py-2">{L('رد شات العميل', 'Client chat reply')}</th>
                                        <th className="text-center font-semibold py-2">{L('اجتماعات', 'Meetings')}</th>
                                        <th className="text-center font-semibold py-2">{L('قيمة/شهر', 'MRR')}</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {r.clients.map((c) => (
                                        <tr key={c.id} className="border-t border-border/60">
                                          <td className="py-2">
                                            <a href={`/dashboard/closed-clients/${c.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 hover:underline">
                                              <span className={`size-2 rounded-full ${HEALTH_DOT[c.health]}`} />
                                              <span className="font-medium">{c.name}</span>
                                              {c.status !== 'active' && <Badge variant="outline" className="text-[10px]">{L('غير نشط', 'Inactive')}</Badge>}
                                              {c.renewalsThisMonth > 0 && <Badge variant="outline" className="text-[10px] border-[#1D61E7]/40 text-[#1D61E7]">{L('تجديد الشهر ده', 'Renews this month')}</Badge>}
                                            </a>
                                          </td>
                                          <td className={`text-center font-bold tabular-nums ${tone(c.score)}`}>{c.score ?? '—'}</td>
                                          <td className="text-center tabular-nums">
                                            <span className={tone(c.deliverables.rate)}>{c.deliverables.delivered} / {c.deliverables.target}</span>
                                          </td>
                                          <td className="text-center tabular-nums">
                                            <span className={tone(c.tasks.onTimeRate)}>{c.tasks.due ? `${c.tasks.onTime} / ${c.tasks.due}` : '—'}</span>
                                          </td>
                                          <td className={`text-center tabular-nums ${c.tasks.overdue > 0 ? 'text-red-600 font-semibold' : 'text-muted-foreground'}`}>{c.tasks.overdue}</td>
                                          <td className="text-center tabular-nums">
                                            {c.results.hasReport ? nf.format(c.results.reach) : <span className="text-muted-foreground">{L('مفيش تقرير', 'No report')}</span>}
                                            {c.results.reachGrowth != null && (
                                              <span className={`ms-1 ${c.results.reachGrowth >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                                ({c.results.reachGrowth > 0 ? '+' : ''}{c.results.reachGrowth}%)
                                              </span>
                                            )}
                                          </td>
                                          <td className="text-center tabular-nums">
                                            {!c.kpiTargets ? (
                                              <span className="text-muted-foreground">{L('مفيش أهداف', 'No targets')}</span>
                                            ) : c.kpiTargets.achievement == null ? (
                                              <span className="text-muted-foreground">{L('مستني التقرير', 'Awaiting report')}</span>
                                            ) : (
                                              <span className={`font-semibold ${tone(c.kpiTargets.achievement)}`}>{fmtPct(c.kpiTargets.achievement)}</span>
                                            )}
                                          </td>
                                          <td className="text-center tabular-nums">
                                            {!c.workflow || c.workflow.due === 0 ? (
                                              <span className="text-muted-foreground">—</span>
                                            ) : (
                                              <span className={`font-semibold ${tone(c.workflow.rate)}`}>{c.workflow.onTime}/{c.workflow.due}</span>
                                            )}
                                          </td>
                                          <td className="text-center tabular-nums">
                                            <span className={replyTone(c.dmResponse.avgMinutes)}>{fmtMin(c.dmResponse.avgMinutes)}</span>
                                            {c.dmResponse.unanswered > 0 && <span className="text-red-600 ms-1">({c.dmResponse.unanswered} {L('مستني', 'waiting')})</span>}
                                          </td>
                                          <td className="text-center tabular-nums">
                                            <span className={replyTone(c.chatResponse.avgMinutes)}>{fmtMin(c.chatResponse.avgMinutes)}</span>
                                            {c.chatResponse.unanswered > 0 && <span className="text-red-600 ms-1">({L('مستني رد', 'waiting')})</span>}
                                          </td>
                                          <td className="text-center tabular-nums">{c.meetings}</td>
                                          <td className="text-center tabular-nums">{nf.format(c.mrr)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                )}
                                {(r.projects?.length ?? 0) > 0 && (
                                  <div className="mt-4">
                                    <div className="text-xs font-semibold mb-2 flex items-center gap-2">
                                      {L('المشاريع', 'Projects')}
                                      <span className="font-normal text-muted-foreground">{L('(مش داخلة في الـ Score)', '(not counted in the score)')}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      {r.projects!.map((pr) => (
                                        <a
                                          key={pr.id}
                                          href={`/dashboard/closed-clients/${pr.id}`}
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs hover:underline"
                                        >
                                          <EngagementTypeBadge type="project" />
                                          <span className="font-medium">{pr.name}</span>
                                          {pr.status !== 'active' && <span className="text-muted-foreground">({L('غير نشط', 'Inactive')})</span>}
                                        </a>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {/* How the score works */}
            <div className="text-[11px] text-muted-foreground leading-relaxed">
              {L(
                `الـ Score من 100 = التسليمات ${data.weights.delivery}% + التسليم في الميعاد ${data.weights.onTime}% + سرعة الرد ${data.weights.response}% + نمو الـ Reach ${data.weights.growth}% + تحقيق أهداف الـ KPI ${data.weights.targets ?? 0}% + الخطوات في الميعاد ${data.weights.workflow ?? 0}%. أي محور مالوش بيانات في الشهر بيتشال ويتوزع وزنه على الباقي. الرد في ساعة أو أقل = 100، و24 ساعة أو أكتر = 0. نمو صفر = 50، و+50% أو أكتر = 100. تحقيق الأهداف = متوسط نسبة كل رقم من هدفه (أقصاها 100%)، والأهداف بيحطها الأدمن من صفحة العميل. الخطوات في الميعاد = نسبة خطوات الشغل اللي ميعادها جه في الشهر واتعملت في ميعادها، والخطوات بتتظبط من الإعدادات. الأسهم بتقارن بالشهر اللي قبله. المقارنة بتحسب العملاء على مدير الحساب الحالي بتاعهم. المشاريع بتظهر لوحدها ومش داخلة في الـ Score.`,
                `Score out of 100 = deliverables ${data.weights.delivery}% + on-time tasks ${data.weights.onTime}% + reply speed ${data.weights.response}% + reach growth ${data.weights.growth}% + KPI targets reached ${data.weights.targets ?? 0}% + workflow steps on time ${data.weights.workflow ?? 0}%. A part with no data that month is dropped and its weight spread over the rest. Replies within 1h score 100, 24h or more score 0. Zero growth scores 50, +50% or more scores 100. KPI targets reached = the average share of each target hit (capped at 100%); the Admin sets targets on the client page. Steps on time = the share of workflow steps due that month that were done by their date; the steps are set in Settings. Arrows compare with the previous month. Clients count toward their current account manager. Projects are listed apart and are not in the score.`
              )}
            </div>
          </>
        ) : null
      ) : (
        /* Assign view */
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <UserPlus className="size-4 text-[#1D61E7]" />
                {L('مدير الحساب لكل عميل', 'Account manager per client')}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={assignType}
                  onChange={(e) => setAssignType(e.target.value as 'all' | EngagementType)}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  aria-label={L('النوع', 'Type')}
                >
                  <option value="all">{L('الحسابات والمشاريع', 'Accounts and projects')}</option>
                  <option value="account">{L('الحسابات الأساسية بس', 'Main accounts only')}</option>
                  <option value="project">{L('المشاريع بس', 'Projects only')}</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input type="checkbox" checked={unassignedOnly} onChange={(e) => setUnassignedOnly(e.target.checked)} />
                  {L('اللي من غير مدير حساب بس', 'Unassigned only')}
                </label>
              </div>
            </div>
            {!assign ? (
              <div className="flex justify-center py-12"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
            ) : assign.managers.length === 0 ? (
              <div className="text-sm text-muted-foreground text-center py-10">
                {L('مفيش موظفين بدور Account Manager. ضيف واحد من تبويب دليل الفريق الأول.', 'No users with the Account Manager role. Add one from the Team Directory tab first.')}
              </div>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {assign.clients
                    .filter((c) => !unassignedOnly || !c.account_manager_id)
                    .filter((c) => assignType === 'all' || engagementTypeOf(c) === assignType)
                    .map((c) => (
                      <tr key={c.id} className="border-b border-border last:border-0">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{c.name}</span>
                            <EngagementTypeBadge type={engagementTypeOf(c)} />
                            {c.company && <span className="text-xs text-muted-foreground">{c.company}</span>}
                            {c.status !== 'active' && <Badge variant="outline" className="text-[10px]">{L('غير نشط', 'Inactive')}</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 w-72">
                          <div className="flex items-center gap-2">
                            <select
                              value={c.account_manager_id || ''}
                              disabled={savingId === c.id}
                              onChange={(e) => handleAssign(c.id, e.target.value)}
                              className={`w-full h-9 rounded-md border bg-background px-2 text-sm ${c.account_manager_id ? 'border-border' : 'border-amber-500/60'}`}
                            >
                              <option value="">{L('— بدون مدير حساب —', '— No account manager —')}</option>
                              {assign.managers.map((m) => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                            {savingId === c.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
