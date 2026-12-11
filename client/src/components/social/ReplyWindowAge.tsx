'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, Clock } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';

/** Facebook and Instagram accept a reply only within 24 hours of the customer's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function hasReplyWindow(network?: string | null): boolean {
  const net = (network || '').toLowerCase();
  return net === 'facebook' || net === 'instagram';
}

function elapsedSince(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  // A server clock slightly ahead of this device would give a negative age.
  return Math.max(0, now - at);
}

/**
 * Time since the customer's last message, kept current. Each badge runs its own timer:
 * every second for the first minute, then at each new minute, and none once expired.
 */
function useElapsedSince(iso: string | null | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  const elapsed = elapsedSince(iso, now);

  useEffect(() => {
    if (elapsed === null || elapsed >= REPLY_WINDOW_MS) return;
    const delay = elapsed < 60_000 ? 1000 - (elapsed % 1000) : 60_000 - (elapsed % 60_000);
    const timer = setTimeout(() => setNow(Date.now()), Math.max(delay, 250));
    return () => clearTimeout(timer);
  }, [elapsed]);

  return elapsed;
}

function formatAge(ms: number, isAr: boolean): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return isAr ? `${totalSeconds} ث` : `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return isAr ? `${totalMinutes} د` : `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return isAr ? `${hours} س ${minutes} د` : `${hours}h ${minutes}m`;
}

/** When the customer's last message arrived, e.g. "Dec 9, 2:32 PM" (the year only if it is not this year). */
function formatSentAt(iso: string, isAr: boolean): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
  }).format(date);
}

interface ReplyWindowAgeProps {
  network?: string | null;
  lastInboundAt?: string | null;
  /** compact: the conversation list badge. full: the line under the contact's name in the open chat. */
  variant?: 'compact' | 'full';
}

/** Counts up from the customer's last message; after 24 hours shows that a reply is no longer possible. */
export function ReplyWindowAge({ network, lastInboundAt, variant = 'compact' }: ReplyWindowAgeProps) {
  const { t, locale } = useLanguage();
  const elapsed = useElapsedSince(lastInboundAt);
  if (!hasReplyWindow(network) || elapsed === null) return null;

  const isAr = locale === 'ar';
  const expired = elapsed >= REPLY_WINDOW_MS;
  const age = formatAge(elapsed, isAr);
  const sentAt = lastInboundAt ? formatSentAt(lastInboundAt, isAr) : '';
  const title = expired ? t('social.replyWindow.expiredTitle') : t('social.replyWindow.ageTitle');

  if (variant === 'full') {
    return (
      <span title={title} className={`font-medium flex items-center gap-1 ${expired ? 'text-rose-600' : 'text-emerald-600'}`}>
        <Clock className="size-3" />
        {expired ? t('social.replyWindow.expiredLong', { date: sentAt }) : t('social.replyWindow.ageLong', { time: age })}
      </span>
    );
  }

  if (expired) {
    return (
      <span title={title} className="flex items-center gap-1">
        <span className="text-[10px] font-semibold px-1.5 py-px rounded-md bg-rose-500/10 text-rose-600 border border-rose-500/20">
          {t('social.replyWindow.expired')}
        </span>
        <span className="text-[10px] text-muted-foreground">{sentAt}</span>
      </span>
    );
  }
  return (
    <span title={title} className="text-[10px] font-medium flex items-center gap-0.5 text-emerald-600 tabular-nums">
      <Clock className="size-2.5" />
      {age}
    </span>
  );
}

/** Shown above the reply box once the 24 hours have passed. */
export function ReplyWindowExpiredNotice({ network, lastInboundAt }: Omit<ReplyWindowAgeProps, 'variant'>) {
  const { t } = useLanguage();
  const elapsed = useElapsedSince(lastInboundAt);
  if (!hasReplyWindow(network) || elapsed === null || elapsed < REPLY_WINDOW_MS) return null;
  return (
    <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
      <AlertCircle className="size-3.5 shrink-0" />
      <span>{t('social.replyWindow.expiredNotice')}</span>
    </div>
  );
}
