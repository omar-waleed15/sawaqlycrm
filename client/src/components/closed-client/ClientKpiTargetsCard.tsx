'use client';

import { useCallback, useEffect, useState } from 'react';
import { closedClientsApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { getCairoDateParts } from '@/lib/dateUtils';
import type { ClientKpiTargetsResponse, KpiTargetMetric } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, ChevronRight, Copy, Loader2, Pencil, Target } from 'lucide-react';

const METRICS: { key: KpiTargetMetric; ar: string; en: string }[] = [
  { key: 'reach', ar: 'الوصول (Reach)', en: 'Reach' },
  { key: 'followerGrowth', ar: 'زيادة المتابعين', en: 'Follower growth' },
  { key: 'interactions', ar: 'التفاعل', en: 'Interactions' },
  { key: 'views', ar: 'المشاهدات', en: 'Views' },
  { key: 'messages', ar: 'الرسائل', en: 'Messages' },
];

function currentMonth(): string {
  const p = getCairoDateParts();
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

type Draft = Record<KpiTargetMetric, string>;
const emptyDraft = (): Draft => ({ reach: '', followerGrowth: '', interactions: '', views: '', messages: '' });

function tone(pct: number | null): string {
  if (pct == null) return 'text-muted-foreground';
  if (pct >= 100) return 'text-emerald-600';
  if (pct >= 60) return 'text-amber-600';
  return 'text-red-600';
}

function barColor(pct: number): string {
  if (pct >= 100) return 'bg-emerald-500';
  if (pct >= 60) return 'bg-amber-500';
  return 'bg-red-500';
}

/** Monthly KPI targets for one client: target vs the month's report, editable by the Admin. */
export default function ClientKpiTargetsCard({ clientId }: { clientId: string }) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (ar: string, en: string) => (isAr ? ar : en);
  const nf = new Intl.NumberFormat(isAr ? 'ar-EG' : 'en-US');

  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<ClientKpiTargetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  const load = useCallback(async (m: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await closedClientsApi.getKpiTargets(clientId, m);
      setData(res);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : L('تعذر تحميل الأهداف', 'Could not load targets'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    const timer = setTimeout(() => void load(month), 0);
    return () => clearTimeout(timer);
  }, [load, month]);

  const startEdit = () => {
    const d = emptyDraft();
    METRICS.forEach(({ key }) => {
      const v = data?.targets[key];
      d[key] = v == null ? '' : String(v);
    });
    setDraft(d);
    setNotes(data?.notes || '');
    setError('');
    setEditing(true);
  };

  const copyPreviousMonth = async () => {
    setCopying(true);
    setError('');
    try {
      const prev = await closedClientsApi.getKpiTargets(clientId, shiftMonth(month, -1));
      const d = emptyDraft();
      METRICS.forEach(({ key }) => {
        const v = prev.targets[key];
        d[key] = v == null ? '' : String(v);
      });
      if (METRICS.every(({ key }) => prev.targets[key] == null)) {
        setError(L('الشهر اللي فات مفيهوش أهداف', 'Last month has no targets'));
      } else {
        setDraft(d);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر نسخ الأهداف', 'Could not copy targets'));
    } finally {
      setCopying(false);
    }
  };

  const save = async () => {
    const payload: { month: string; notes: string | null } & Partial<Record<KpiTargetMetric, number | null>> = {
      month,
      notes: notes.trim() || null,
    };
    for (const { key, ar, en } of METRICS) {
      const raw = draft[key].trim().replace(/[,٬\s]/g, '');
      if (raw === '') {
        payload[key] = null;
        continue;
      }
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) {
        setError(L(`قيمة "${ar}" لازم تكون رقم صحيح من 0 أو أكتر`, `"${en}" must be a whole number of 0 or more`));
        return;
      }
      payload[key] = n;
    }
    setSaving(true);
    setError('');
    try {
      await closedClientsApi.saveKpiTargets(clientId, payload);
      setEditing(false);
      await load(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : L('تعذر حفظ الأهداف', 'Could not save targets'));
    } finally {
      setSaving(false);
    }
  };

  const hasAnyTarget = !!data && METRICS.some(({ key }) => data.targets[key] != null);
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { month: 'long', year: 'numeric' });

  return (
    <Card className="border border-border bg-card">
      <CardHeader className="pb-3 border-b border-border/60 flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-bold flex items-center gap-2">
          <Target className="size-4 text-[#1D61E7]" />
          {L('أهداف الـ KPI الشهرية', 'Monthly KPI targets')}
          {data?.achievement != null && (
            <Badge variant="outline" className={`text-[11px] ${tone(data.achievement)}`}>
              {L('اتحقق', 'Reached')} {data.achievement}%
            </Badge>
          )}
        </CardTitle>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            disabled={editing}
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            title={L('الشهر اللي فات', 'Previous month')}
          >
            <ChevronRight className="size-4 ltr:rotate-180" />
          </Button>
          <span className="text-xs font-semibold tabular-nums min-w-[110px] text-center">{monthLabel}</span>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            disabled={editing}
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            title={L('الشهر اللي جاي', 'Next month')}
          >
            <ChevronLeft className="size-4 ltr:rotate-180" />
          </Button>
          {data?.canEdit && !editing && (
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 ms-1" onClick={startEdit} disabled={loading}>
              <Pencil className="size-3.5" />
              {hasAnyTarget ? L('تعديل الأهداف', 'Edit targets') : L('حط أهداف', 'Set targets')}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-4 sm:p-5">
        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : editing ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {METRICS.map(({ key, ar, en }) => (
                <label key={key} className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">{L(ar, en)}</span>
                  <Input
                    inputMode="numeric"
                    value={draft[key]}
                    placeholder={L('بدون هدف', 'No target')}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                    className="h-8 text-sm tabular-nums"
                  />
                </label>
              ))}
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">{L('ملاحظات (اختياري)', 'Notes (optional)')}</span>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-8 text-sm" maxLength={2000} />
            </label>
            <p className="text-[11px] text-muted-foreground">
              {L('سيب الخانة فاضية لو الرقم ده مالوش هدف الشهر ده.', 'Leave a box empty if that number has no target this month.')}
            </p>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" className="h-8 bg-[#1D61E7] hover:bg-[#1553c7] text-white" onClick={save} disabled={saving}>
                {saving && <Loader2 className="size-3.5 animate-spin me-1.5" />}
                {L('حفظ', 'Save')}
              </Button>
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditing(false)} disabled={saving}>
                {L('إلغاء', 'Cancel')}
              </Button>
              <Button size="sm" variant="outline" className="h-8 gap-1.5 ms-auto" onClick={copyPreviousMonth} disabled={saving || copying}>
                {copying ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                {L('انسخ أهداف الشهر اللي فات', "Copy last month's targets")}
              </Button>
            </div>
          </div>
        ) : error ? (
          <p className="text-xs text-red-600">{error}</p>
        ) : !hasAnyTarget ? (
          <p className="text-xs text-muted-foreground py-2">
            {data?.canEdit
              ? L('مفيش أهداف للشهر ده لسه. دوس "حط أهداف" عشان تحددها.', 'No targets for this month yet. Click "Set targets" to add them.')
              : L('الأدمن لسه ماحطش أهداف للشهر ده.', 'The Admin has not set targets for this month yet.')}
          </p>
        ) : (
          <div className="space-y-3">
            {!data?.hasReport && (
              <p className="text-[11px] text-amber-600">
                {L('مفيش تقرير شهري للشهر ده لسه، فالأرقام الفعلية هتظهر لما التقرير يتعمل.', 'No monthly report for this month yet; actual numbers appear once the report exists.')}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {METRICS.map(({ key, ar, en }) => {
                const target = data!.targets[key];
                const actual = data!.actuals[key];
                const pct = target != null && target > 0 && actual != null ? Math.round((actual / target) * 1000) / 10 : null;
                return (
                  <div key={key} className="rounded-lg border border-border/70 p-3 space-y-1.5">
                    <div className="text-[11px] font-medium text-muted-foreground">{L(ar, en)}</div>
                    {target == null ? (
                      <div className="text-xs text-muted-foreground">{L('بدون هدف', 'No target')}</div>
                    ) : (
                      <>
                        <div className="text-sm font-semibold tabular-nums">
                          {actual == null ? '—' : nf.format(actual)}
                          <span className="text-muted-foreground font-normal"> / {nf.format(target)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                          {pct != null && <div className={`h-full ${barColor(pct)}`} style={{ width: `${Math.min(pct, 100)}%` }} />}
                        </div>
                        <div className={`text-[11px] font-semibold tabular-nums ${tone(pct)}`}>{pct == null ? '—' : `${pct}%`}</div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            {data?.notes && <p className="text-[11px] text-muted-foreground">{data.notes}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
