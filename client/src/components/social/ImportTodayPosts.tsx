'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, DownloadCloud, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { socialApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { describeSocialError } from '@/lib/socialErrors';

const POLL_MS = 4000;
/** After this the panel stops waiting; imports keep running and their posts still arrive. */
const GIVE_UP_MS = 3 * 60 * 1000;

type Failure = { accountName: string; platform: string; error: string; code: string };

export interface ImportTodayState {
  phase: 'idle' | 'starting' | 'importing' | 'done' | 'error';
  pages: number;
  finished: number;
  imported: number;
  failures: Failure[];
  stillRunning: boolean;
  error?: string;
}

const IDLE: ImportTodayState = { phase: 'idle', pages: 0, finished: 0, imported: 0, failures: [], stillRunning: false };

/**
 * Imports the last 24 hours of posts (from every linked page, one client's pages, or one account)
 * and follows the imports until their posts are in the CRM.
 */
export function useImportTodayPosts(onFinished?: () => void) {
  const { t } = useLanguage();
  const [state, setState] = useState<ImportTodayState>(IDLE);
  const runRef = useRef(0);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);
  useEffect(() => () => {
    runRef.current += 1; // stop following imports once the screen closes
  }, []);

  const start = useCallback(
    async (scope: { clientId?: string; accountId?: string } = {}) => {
      const run = ++runRef.current;
      setState({ ...IDLE, phase: 'starting' });
      try {
        const res = await socialApi.importTodayPosts(scope);
        if (run !== runRef.current) return;
        const failures: Failure[] = res.failures.map((f) => ({
          accountName: f.accountName,
          platform: f.platform,
          error: f.error,
          code: f.code,
        }));
        const pages = res.jobs.length + res.failures.length;
        let pending = res.jobs.map((j) => ({ accountId: j.accountId, importId: j.importId }));
        let imported = 0;
        setState({ phase: pending.length ? 'importing' : 'done', pages, finished: res.failures.length, imported, failures, stillRunning: false });
        if (pending.length === 0) {
          onFinishedRef.current?.();
          return;
        }

        const startedAt = Date.now();
        while (pending.length > 0 && Date.now() - startedAt < GIVE_UP_MS) {
          await new Promise((r) => setTimeout(r, POLL_MS));
          if (run !== runRef.current) return;
          let statuses: Awaited<ReturnType<typeof socialApi.importTodayStatus>>['statuses'] = [];
          try {
            statuses = (await socialApi.importTodayStatus(pending)).statuses;
          } catch {
            continue; // a missed check is retried on the next tick
          }
          if (run !== runRef.current) return;
          const done = new Set<string>();
          for (const s of statuses) {
            const finished = ['completed', 'partial', 'failed', 'unknown'].includes(s.status) && s.sync === 'done';
            if (!finished) continue;
            done.add(s.importId);
            imported += s.imported || 0;
            if (s.status === 'failed' || s.status === 'unknown') {
              const job = res.jobs.find((j) => j.importId === s.importId);
              failures.push({
                accountName: job?.accountName || s.accountId,
                platform: job?.platform || '',
                error: s.error || 'Import failed',
                code: 'import_failed',
              });
            }
          }
          pending = pending.filter((p) => !done.has(p.importId));
          setState({
            phase: pending.length ? 'importing' : 'done',
            pages,
            finished: pages - pending.length,
            imported,
            failures: [...failures],
            stillRunning: false,
          });
        }
        if (run !== runRef.current) return;
        setState((prev) => ({ ...prev, phase: 'done', stillRunning: pending.length > 0 }));
        onFinishedRef.current?.();
      } catch (err) {
        if (run !== runRef.current) return;
        const help = describeSocialError(err, t, t('social.importToday.failed'));
        setState({ ...IDLE, phase: 'error', error: help.message });
      }
    },
    [t]
  );

  const reset = useCallback(() => {
    runRef.current += 1;
    setState(IDLE);
  }, []);

  return { state, start, reset, busy: state.phase === 'starting' || state.phase === 'importing' };
}

export function ImportTodayButton({
  busy,
  onClick,
  className = '',
}: {
  busy: boolean;
  onClick: () => void;
  className?: string;
}) {
  const { t } = useLanguage();
  return (
    <Button
      size="sm"
      variant="outline"
      className={`h-8 text-xs gap-1.5 ${className}`}
      disabled={busy}
      onClick={onClick}
      title={t('social.importToday.hint')}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <DownloadCloud className="size-3.5" />}
      {busy ? t('social.importToday.running') : t('social.importToday.button')}
    </Button>
  );
}

/**
 * Progress and result of an import started with useImportTodayPosts. Renders nothing while idle.
 * "strip" is a full-width band for the top of a panel; "box" stands on its own.
 */
export function ImportTodayStatus({
  state,
  onClose,
  variant = 'box',
}: {
  state: ImportTodayState;
  onClose: () => void;
  variant?: 'box' | 'strip';
}) {
  const { t } = useLanguage();
  if (state.phase === 'idle') return null;
  const shell = variant === 'strip' ? 'shrink-0 border-b border-border px-4 py-2' : 'rounded-lg border px-3 py-2';

  if (state.phase === 'error') {
    return (
      <div className={`${shell} flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400 ${variant === 'strip' ? 'bg-rose-500/5' : 'border-rose-500/20 bg-rose-500/10'}`}>
        <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
        <span className="flex-1">{state.error}</span>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="opacity-70 hover:opacity-100">
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  if (state.phase === 'starting' || state.phase === 'importing') {
    return (
      <div className={`${shell} flex items-center gap-2 bg-[#1D61E7]/5 text-xs text-[#1D61E7] dark:text-primary ${variant === 'strip' ? '' : 'border-[#1D61E7]/20'}`}>
        <Loader2 className="size-3.5 animate-spin shrink-0" />
        <span>
          {state.phase === 'starting'
            ? t('social.importToday.starting')
            : t('social.importToday.progress', { done: state.finished, total: state.pages })}
        </span>
      </div>
    );
  }

  return (
    <div className={`${shell} space-y-1 bg-emerald-500/5 text-xs ${variant === 'strip' ? '' : 'border-emerald-500/20'}`}>
      <div className="flex items-start gap-2 text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-3.5 shrink-0 mt-0.5" />
        <span className="flex-1 font-medium">
          {state.imported === 0
            ? t('social.importToday.doneNone', { pages: state.pages })
            : t(state.imported === 1 ? 'social.importToday.doneNewOne' : 'social.importToday.doneNew', {
                count: state.imported,
                pages: state.pages,
              })}
        </span>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="opacity-70 hover:opacity-100">
          <X className="size-3.5" />
        </button>
      </div>
      {state.stillRunning && <p className="text-muted-foreground ps-5">{t('social.importToday.stillRunning')}</p>}
      {state.failures.length > 0 && (
        <div className="ps-5 text-amber-700 dark:text-amber-400 space-y-0.5">
          <p className="font-medium">{t('social.importToday.failedPages')}</p>
          {state.failures.map((f, i) => (
            <p key={`${f.accountName}-${i}`} title={f.error}>
              • {f.accountName} ({f.platform}):{' '}
              {f.code === 'token_expired' ? t('social.err.token_expired') : f.error}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
