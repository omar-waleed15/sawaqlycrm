'use client';

import { useLanguage } from '@/lib/i18n';
import type { EngagementType } from '@/types';

/** A won client is either a main (retainer) account or a one-off project; missing means a main account. */
export function engagementTypeOf(client: { engagement_type?: EngagementType | null }): EngagementType {
  return client.engagement_type === 'project' ? 'project' : 'account';
}

export function engagementTypeLabel(type: EngagementType, isAr: boolean): string {
  if (type === 'project') return isAr ? 'مشروع' : 'Project';
  return isAr ? 'حساب أساسي' : 'Main account';
}

/** Small label that tells a main account from a one-off project. */
export default function EngagementTypeBadge({ type, className = '' }: { type: EngagementType; className?: string }) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const tone =
    type === 'project'
      ? 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300'
      : 'border-[#1D61E7]/30 bg-[#1D61E7]/5 text-[#1D61E7] dark:text-primary';
  return (
    <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${tone} ${className}`}>
      {engagementTypeLabel(type, isAr)}
    </span>
  );
}
