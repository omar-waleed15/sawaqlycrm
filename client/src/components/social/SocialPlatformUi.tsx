'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export const NETWORK_BADGE_CLASSES: Record<string, string> = {
  instagram: 'bg-pink-500/10 text-pink-600 border-pink-500/20 dark:text-pink-400',
  facebook: 'bg-[#1D61E7]/10 text-[#1D61E7] border-[#1D61E7]/20 dark:text-blue-400',
  x: 'bg-slate-900/10 text-slate-800 border-slate-500/20 dark:bg-slate-200/10 dark:text-slate-200',
  bluesky: 'bg-sky-500/10 text-sky-600 border-sky-500/20 dark:text-sky-400',
  threads: 'bg-zinc-500/10 text-zinc-700 border-zinc-500/20 dark:text-zinc-300',
  linkedin: 'bg-blue-700/10 text-blue-700 border-blue-700/20 dark:text-blue-300',
  tiktok: 'bg-fuchsia-500/10 text-fuchsia-600 border-fuchsia-500/20 dark:text-fuchsia-400',
  'tiktok-business': 'bg-fuchsia-500/10 text-fuchsia-600 border-fuchsia-500/20 dark:text-fuchsia-400',
  youtube: 'bg-rose-500/10 text-rose-600 border-rose-500/20 dark:text-rose-400',
  pinterest: 'bg-red-500/10 text-red-600 border-red-500/20 dark:text-red-400',
  google_business: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400',
};

const PLATFORM_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  x: 'X',
  bluesky: 'Bluesky',
  threads: 'Threads',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok Business',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  google_business: 'Google Business',
};

function getInitials(label?: string | null): string {
  const clean = (label || '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function SocialAvatar({
  src,
  name,
  size = 'md',
  className,
}: {
  src?: string | null;
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizeClass = size === 'sm' ? 'size-8' : size === 'lg' ? 'size-11' : 'size-9';
  return (
    <Avatar className={cn(sizeClass, 'shrink-0 border border-border bg-muted', className)}>
      {src ? <AvatarImage src={src} alt={name || 'Account avatar'} /> : null}
      <AvatarFallback className="bg-[#1D61E7]/10 text-[#1D61E7] dark:bg-primary/15 dark:text-primary text-xs font-bold">
        {getInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function PlatformBadge({
  platform,
  className,
}: {
  platform: string;
  className?: string;
}) {
  const key = (platform || '').toLowerCase();
  const label = PLATFORM_LABELS[key] || platform;
  return (
    <Badge
      variant="outline"
      className={cn(
        'text-[10px] font-semibold px-2 py-0 h-5',
        NETWORK_BADGE_CLASSES[key] || 'bg-muted text-muted-foreground border-border',
        className
      )}
    >
      {label}
    </Badge>
  );
}

export function CounterPill({
  activeCount,
  children,
  className,
}: {
  activeCount: number;
  children: React.ReactNode;
  className?: string;
}) {
  const isAlert = activeCount > 0;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums whitespace-nowrap',
        isAlert
          ? 'bg-rose-500/10 text-rose-600 border-rose-500/20 dark:text-rose-400'
          : 'bg-muted/70 text-muted-foreground border-border',
        className
      )}
    >
      {children}
    </span>
  );
}

export function DeltaBadge({
  pct,
  className,
}: {
  pct?: number | null;
  className?: string;
}) {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return null;
  const isUp = pct > 0;
  const isDown = pct < 0;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums whitespace-nowrap',
        isUp
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
          : isDown
            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
            : 'bg-muted text-muted-foreground',
        className
      )}
    >
      {isUp ? '+' : ''}
      {pct}%
    </span>
  );
}

