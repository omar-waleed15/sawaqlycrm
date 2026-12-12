'use client';

import { useEffect, useState } from 'react';
import { workflowApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import type { WorkflowAutoRule, WorkflowPhase, WorkflowTemplate } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrowDown, ArrowUp, ListChecks, Loader2, Plus, Zap } from 'lucide-react';

const AUTO_LABELS: Record<WorkflowAutoRule, { ar: string; en: string }> = {
  agreement: { ar: 'لما الصفقة تتقفل', en: 'When the deal is closed' },
  kickoff_meeting: { ar: 'لما اجتماع Onboarding يتعلّم إنه اتعمل', en: 'When an onboarding meeting is marked done' },
  brief: { ar: 'لما البريف يخلص', en: 'When the brief is completed' },
  content_plan: { ar: 'لما تتضاف خطة محتوى للشهر', en: 'When a content plan is added for the month' },
  posts_scheduled: { ar: 'لما يتجدول بوست في الشهر', en: 'When a post is scheduled in the month' },
  report: { ar: 'لما التقرير الشهري يتضاف', en: 'When the monthly report is added' },
};

type Draft = { title_ar: string; title_en: string; due_day: string };

/** Admin screen: the agency's account manager steps, their order and timing. Steps are turned off, never deleted. */
export default function WorkflowTemplatesPanel() {
  const { user } = useAuth();
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (ar: string, en: string) => (isAr ? ar : en);
  const canEdit = user?.role === 'owner';

  const [templates, setTemplates] = useState<WorkflowTemplate[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [newStep, setNewStep] = useState<{ phase: WorkflowPhase; title_ar: string; due_day: string }>({ phase: 'monthly', title_ar: '', due_day: '10' });

  useEffect(() => {
    let alive = true;
    workflowApi
      .templates()
      .then((r) => { if (alive) setTemplates(r.templates); })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : 'Failed to load'); });
    return () => { alive = false; };
  }, []);

  // Plain words for the number: "on the 3rd", "4th of next month", "3 days after start".
  const dayHint = (phase: WorkflowPhase, n: number) => {
    if (!Number.isFinite(n)) return '';
    if (phase === 'onboarding') return n === 0 ? L('نفس يوم البداية', 'on the start day') : L(`يوم بعد البداية`, 'days after the start');
    if (n >= 1 && n <= 31) return L(`= يوم ${n} في الشهر`, `= day ${n} of the month`);
    if (n > 31) return L(`= حوالي يوم ${n - 31} في الشهر اللي بعده`, `= around day ${n - 31} of the next month`);
    return L(`= ${1 - n} يوم قبل أول الشهر`, `= ${1 - n} days before the month starts`);
  };

  const draftOf = (t: WorkflowTemplate): Draft => drafts[t.id] ?? { title_ar: t.title_ar, title_en: t.title_en || '', due_day: String(t.due_day) };
  const dirty = (t: WorkflowTemplate) => {
    const d = drafts[t.id];
    return !!d && (d.title_ar !== t.title_ar || d.title_en !== (t.title_en || '') || d.due_day !== String(t.due_day));
  };

  const save = async (t: WorkflowTemplate, patch: Partial<WorkflowTemplate>) => {
    setBusyId(t.id);
    setError('');
    try {
      const res = await workflowApi.updateTemplate(t.id, patch);
      setTemplates((prev) => (prev ? prev.map((x) => (x.id === t.id ? res.template : x)).sort((a, b) => a.position - b.position) : prev));
      setDrafts((p) => {
        const n = { ...p };
        delete n[t.id];
        return n;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusyId(null);
    }
  };

  const move = async (t: WorkflowTemplate, dir: -1 | 1) => {
    if (!templates) return;
    const list = templates.filter((x) => x.phase === t.phase);
    const i = list.findIndex((x) => x.id === t.id);
    const other = list[i + dir];
    if (!other) return;
    setBusyId(t.id);
    try {
      const [a, b] = await Promise.all([
        workflowApi.updateTemplate(t.id, { position: other.position }),
        workflowApi.updateTemplate(other.id, { position: t.position }),
      ]);
      setTemplates((prev) =>
        prev ? prev.map((x) => (x.id === a.template.id ? a.template : x.id === b.template.id ? b.template : x)).sort((p, q) => p.position - q.position) : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusyId(null);
    }
  };

  const add = async () => {
    if (!newStep.title_ar.trim()) return;
    setBusyId('new');
    setError('');
    try {
      const res = await workflowApi.addTemplate({ phase: newStep.phase, title_ar: newStep.title_ar.trim(), due_day: Number(newStep.due_day) || 0 });
      setTemplates((prev) => [...(prev || []), res.template].sort((a, b) => a.position - b.position));
      setNewStep((p) => ({ ...p, title_ar: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر الإضافة', 'Could not add'));
    } finally {
      setBusyId(null);
    }
  };

  const section = (phase: WorkflowPhase) => {
    const list = (templates || []).filter((t) => t.phase === phase);
    return (
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold text-muted-foreground">
          {phase === 'onboarding'
            ? L('خطوات البداية (مرة واحدة لكل عميل جديد) — الرقم = بعد كام يوم من بداية العميل', 'Getting-started steps (once per new client) — the number = days after the client starts')
            : L('الخطوات الشهرية (كل شهر للحسابات الأساسية، ومرة واحدة للمشاريع) — الرقم = يوم كام في الشهر (أكبر من 31 = الشهر اللي بعده، وبالسالب = قبل أول الشهر)', 'Monthly steps (every month for main accounts, once for projects) — the number = day of the month (above 31 = next month, negative = before the month starts)')}
        </div>
        {list.map((t, i) => {
          const d = draftOf(t);
          const busy = busyId === t.id;
          return (
            <div key={t.id} className={`flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 ${t.active ? '' : 'opacity-55'}`}>
              <span className="text-xs tabular-nums text-muted-foreground w-5">{i + 1}</span>
              <Input
                className="h-8 flex-1 min-w-44 text-sm"
                value={d.title_ar}
                disabled={!canEdit}
                onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, title_ar: e.target.value } }))}
                aria-label={L('اسم الخطوة', 'Step name')}
              />
              <Input
                className="h-8 w-40 text-sm"
                dir="ltr"
                placeholder="English name"
                value={d.title_en}
                disabled={!canEdit}
                onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, title_en: e.target.value } }))}
                aria-label="English name"
              />
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Input
                  type="number"
                  className="h-8 w-16 text-sm"
                  value={d.due_day}
                  disabled={!canEdit}
                  onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, due_day: e.target.value } }))}
                  aria-label={L('بعد كام يوم', 'Days')}
                />
                {dayHint(t.phase, Number(d.due_day))}
              </div>
              {t.auto_rule && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#1D61E7]" title={L('بتتعلّم لوحدها', 'Ticks itself')}>
                  <Zap className="size-3" />
                  {isAr ? AUTO_LABELS[t.auto_rule].ar : AUTO_LABELS[t.auto_rule].en}
                </span>
              )}
              {t.needs_date && <span className="text-[11px] text-muted-foreground">{L('بتتعلّم لما يتحط تاريخ', 'Done by entering a date')}</span>}
              {canEdit && (
                <div className="flex items-center gap-1 ms-auto">
                  {dirty(t) && (
                    <Button
                      size="sm"
                      className="h-8 bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                      disabled={busy}
                      onClick={() => void save(t, { title_ar: d.title_ar, title_en: d.title_en || null, due_day: Number(d.due_day) })}
                    >
                      {busy ? <Loader2 className="size-3.5 animate-spin" /> : L('حفظ', 'Save')}
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="size-8" disabled={busy || i === 0} onClick={() => void move(t, -1)} aria-label={L('لفوق', 'Up')}>
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="size-8" disabled={busy || i === list.length - 1} onClick={() => void move(t, 1)} aria-label={L('لتحت', 'Down')}>
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input type="checkbox" checked={t.active} disabled={busy} onChange={(e) => void save(t, { active: e.target.checked })} />
                    {L('شغالة', 'On')}
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="text-base flex items-center gap-2">
          <ListChecks className="size-4 text-[#1D61E7]" />
          {L('خطوات شغل الأكونت مانجر', 'Account manager workflow steps')}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {L(
            'دي الخطوات اللي السيستم بيتابعها مع كل عميل. لو خطوة اتأخرت عن ميعادها، الأكونت مانجر بيجيله تذكير، وبتظهر في صفحة الأكونت مانجرز، وبتأثر على الـ Score. لما تغيّر ميعاد هنا بيتطبق على طول على الخطوات المفتوحة عند كل العملاء، ما عدا العميل اللي ميعاده اتغيّر بإيده من صفحته. والخطوة اللي بتقفلها مش بتتمسح.',
            'The steps the system follows up for every client. When a step is late, the account manager gets a reminder, it shows on the Account Managers page, and it counts in the score. A new date applies right away to the open steps of every client, except where a client\'s date was changed by hand on their page. A step you turn off is not deleted.'
          )}
        </p>
      </CardHeader>
      <CardContent className="pt-5 flex flex-col gap-5">
        {error && <div className="text-xs text-destructive">{error}</div>}
        {!templates ? (
          <div className="flex justify-center py-6"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {section('onboarding')}
            {section('monthly')}
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2">
                <select
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  value={newStep.phase}
                  onChange={(e) => setNewStep((p) => ({ ...p, phase: e.target.value as WorkflowPhase }))}
                  aria-label={L('النوع', 'Type')}
                >
                  <option value="onboarding">{L('خطوة بداية', 'Getting-started step')}</option>
                  <option value="monthly">{L('خطوة شهرية', 'Monthly step')}</option>
                </select>
                <Input
                  className="h-8 flex-1 min-w-44 text-sm"
                  placeholder={L('اسم الخطوة الجديدة', 'New step name')}
                  value={newStep.title_ar}
                  onChange={(e) => setNewStep((p) => ({ ...p, title_ar: e.target.value }))}
                />
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Input
                    type="number"
                    className="h-8 w-16 text-sm"
                    value={newStep.due_day}
                    onChange={(e) => setNewStep((p) => ({ ...p, due_day: e.target.value }))}
                    aria-label={L('بعد كام يوم', 'Days')}
                  />
                  {dayHint(newStep.phase, Number(newStep.due_day))}
                </div>
                <Button size="sm" className="h-8" disabled={busyId === 'new' || !newStep.title_ar.trim()} onClick={() => void add()}>
                  {busyId === 'new' ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                  {L('إضافة', 'Add')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
