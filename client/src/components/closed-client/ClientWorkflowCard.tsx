'use client';

import { useCallback, useEffect, useState } from 'react';
import { workflowApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import type { ClientWorkflowResponse, WorkflowStep } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Circle, ListChecks, Loader2, MinusCircle, Undo2, X, Zap } from 'lucide-react';

function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * The client's workflow: the onboarding steps (once), then this month's steps for a main
 * account, or the production steps once for a project. The system ticks some steps by itself.
 */
export default function ClientWorkflowCard({ clientId }: { clientId: string }) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (ar: string, en: string) => (isAr ? ar : en);

  const [cycle, setCycle] = useState<string | undefined>(undefined);
  const [data, setData] = useState<ClientWorkflowResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dates, setDates] = useState<Record<string, string>>({});
  // The step whose due date is being changed, and the new date.
  const [editDue, setEditDue] = useState<{ id: string; date: string } | null>(null);

  const load = useCallback(async (c?: string) => {
    try {
      const res = await workflowApi.client(clientId, c);
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر تحميل الخطوات', 'Could not load the steps'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(cycle); }, 0);
    return () => clearTimeout(timer);
  }, [load, cycle]);

  const fmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { day: 'numeric', month: 'short' });
  const monthLabel = (m: string) =>
    new Date(`${m}-01T00:00:00`).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { month: 'long', year: 'numeric' });

  const act = async (step: WorkflowStep, action: 'done' | 'undo' | 'skip') => {
    if (action === 'skip' && !confirm(L(`تخطي خطوة "${step.title_ar}" للعميل ده؟`, `Skip "${step.title_en || step.title_ar}" for this client?`))) return;
    setBusyId(step.id);
    setError('');
    try {
      const body: { action: 'done' | 'undo' | 'skip'; scheduled_date?: string | null } = { action };
      if (step.needs_date && action === 'done') body.scheduled_date = dates[step.id] || step.scheduled_date || null;
      const res = await workflowApi.updateStep(step.id, body);
      setData((prev) => (prev ? { ...prev, steps: prev.steps.map((s) => (s.id === step.id ? res.step : s)) } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusyId(null);
    }
  };

  const reschedule = async (step: WorkflowStep, date: string) => {
    if (!date) return;
    setBusyId(step.id);
    setError('');
    try {
      const res = await workflowApi.updateStep(step.id, { action: 'reschedule', due_date: date });
      setData((prev) => (prev ? { ...prev, steps: prev.steps.map((s) => (s.id === step.id ? res.step : s)) } : prev));
      setEditDue(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusyId(null);
    }
  };

  const shownCycle = data?.cycle;
  const isProject = data?.engagement_type === 'project';
  const groups: { key: string; title: string; steps: WorkflowStep[] }[] = [];
  if (data) {
    const onboarding = data.steps.filter((s) => s.cycle === 'onboarding');
    if (onboarding.length) groups.push({ key: 'onboarding', title: L('البداية (مرة واحدة)', 'Getting started (once)'), steps: onboarding });
    const project = data.steps.filter((s) => s.cycle === 'project');
    if (project.length) groups.push({ key: 'project', title: L('تنفيذ المشروع', 'Project delivery'), steps: project });
    const monthly = data.steps.filter((s) => s.cycle === shownCycle);
    if (!isProject) groups.push({ key: 'month', title: L(`خطوات شهر ${monthLabel(shownCycle!)}`, `${monthLabel(shownCycle!)} steps`), steps: monthly });
  }
  const all = groups.flatMap((g) => g.steps);
  const doneCount = all.filter((s) => s.status !== 'pending').length;
  const overdueCount = all.filter((s) => s.overdue).length;

  return (
    <Card className="border border-border bg-card">
      <CardHeader className="pb-3 border-b border-border/60 flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-bold flex items-center gap-2">
          <ListChecks className="size-4 text-[#1D61E7]" />
          {L('خطوات الشغل مع العميل', 'Client workflow')}
          {all.length > 0 && (
            <Badge variant="outline" className="text-[11px]">
              {doneCount}/{all.length}
            </Badge>
          )}
          {overdueCount > 0 && (
            <Badge variant="outline" className="text-[11px] border-red-300 text-red-600">
              {L(`${overdueCount} متأخرة`, `${overdueCount} overdue`)}
            </Badge>
          )}
        </CardTitle>
        {!isProject && shownCycle && (
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="icon" className="size-7" onClick={() => setCycle(shiftMonth(shownCycle, -1))} aria-label={L('الشهر اللي فات', 'Previous month')}>
              <ChevronRight className="size-4 ltr:hidden" />
              <ChevronLeft className="size-4 rtl:hidden" />
            </Button>
            <span className="text-xs font-semibold min-w-24 text-center">{monthLabel(shownCycle)}</span>
            <Button variant="ghost" size="icon" className="size-7" onClick={() => setCycle(shiftMonth(shownCycle, 1))} aria-label={L('الشهر الجاي', 'Next month')}>
              <ChevronLeft className="size-4 ltr:hidden" />
              <ChevronRight className="size-4 rtl:hidden" />
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="p-4 flex flex-col gap-4">
        {error && <div className="text-xs text-destructive">{error}</div>}
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="flex flex-col gap-1.5">
              <div className="text-xs font-semibold text-muted-foreground">{g.title}</div>
              {g.steps.length === 0 ? (
                <div className="text-xs text-muted-foreground py-2">
                  {L('مفيش خطوات للشهر ده. الخطوات بتتعمل لوحدها لكل شهر من أول ما يبدأ.', 'No steps for this month. Steps are created for each month once it starts.')}
                </div>
              ) : (
                g.steps.map((s) => {
                  const done = s.status === 'done';
                  const skipped = s.status === 'skipped';
                  const busy = busyId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2 ${s.overdue ? 'border-red-300 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20' : 'border-border'}`}
                    >
                      {done ? (
                        <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                      ) : skipped ? (
                        <MinusCircle className="size-4 text-muted-foreground shrink-0" />
                      ) : (
                        <Circle className={`size-4 shrink-0 ${s.overdue ? 'text-red-500' : 'text-muted-foreground'}`} />
                      )}
                      <div className="flex-1 min-w-40">
                        <div className={`text-sm font-medium ${done || skipped ? 'text-muted-foreground line-through decoration-1' : ''}`}>
                          {isAr ? s.title_ar : s.title_en || s.title_ar}
                        </div>
                        <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-2">
                          {editDue?.id === s.id ? (
                            <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              <Input
                                type="date"
                                className="h-7 w-36 text-xs"
                                value={editDue.date}
                                autoFocus
                                onChange={(e) => setEditDue({ id: s.id, date: e.target.value })}
                                aria-label={L('الميعاد الجديد', 'New due date')}
                              />
                              <Button size="sm" className="h-7 px-2 text-xs" disabled={busy || !editDue.date || editDue.date === s.due_date} onClick={() => void reschedule(s, editDue.date)}>
                                {busy ? <Loader2 className="size-3 animate-spin" /> : L('حفظ', 'Save')}
                              </Button>
                              <Button size="icon" variant="ghost" className="size-7" onClick={() => setEditDue(null)} aria-label={L('إلغاء', 'Cancel')}>
                                <X className="size-3.5" />
                              </Button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              {L('الميعاد', 'Due')}: {fmt(s.due_date)}
                              {data?.canEdit && s.status === 'pending' && (
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-0.5 rounded px-1 text-[#1D61E7] hover:bg-[#1D61E7]/10"
                                  onClick={() => setEditDue({ id: s.id, date: s.due_date })}
                                  title={L('غيّر ميعاد الخطوة دي للعميل ده', 'Change this step\'s date for this client')}
                                >
                                  <CalendarClock className="size-3" />
                                  {L('غيّر', 'Change')}
                                </button>
                              )}
                            </span>
                          )}
                          {s.overdue && <span className="text-red-600 font-semibold">{L(`متأخرة ${s.days_late} يوم`, `${s.days_late} days late`)}</span>}
                          {s.scheduled_date && <span>{L('التاريخ المحدد', 'Date set')}: {fmt(s.scheduled_date)}</span>}
                          {done && s.auto_done && (
                            <span className="inline-flex items-center gap-0.5 text-[#1D61E7]"><Zap className="size-3" />{L('السيستم علّمها', 'Ticked by the system')}</span>
                          )}
                          {(done || skipped) && !s.auto_done && s.done_by_name && <span>{skipped ? L('اتخطت بواسطة', 'Skipped by') : L('اتعملت بواسطة', 'Done by')} {s.done_by_name}</span>}
                          {!done && !skipped && s.auto_rule && s.auto_rule !== 'agreement' && (
                            <span className="inline-flex items-center gap-0.5"><Zap className="size-3" />{L('بتتعلّم لوحدها', 'Ticks itself')}</span>
                          )}
                        </div>
                      </div>
                      {data?.canEdit && (
                        <div className="flex items-center gap-1.5">
                          {s.status === 'pending' ? (
                            <>
                              {s.needs_date && (
                                <Input
                                  type="date"
                                  className="h-8 w-36 text-xs"
                                  value={dates[s.id] ?? s.scheduled_date ?? ''}
                                  onChange={(e) => setDates((p) => ({ ...p, [s.id]: e.target.value }))}
                                  aria-label={L('التاريخ', 'Date')}
                                />
                              )}
                              <Button
                                size="sm"
                                className="h-8 bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                                disabled={busy || (s.needs_date && !(dates[s.id] || s.scheduled_date))}
                                onClick={() => void act(s, 'done')}
                              >
                                {busy ? <Loader2 className="size-3.5 animate-spin" /> : L('تمت', 'Done')}
                              </Button>
                              <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" disabled={busy} onClick={() => void act(s, 'skip')}>
                                {L('تخطي', 'Skip')}
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" disabled={busy} onClick={() => void act(s, 'undo')} title={L('رجّعها مش متعملة', 'Mark as not done')}>
                              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
