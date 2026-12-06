'use client';

import { useEffect, useState } from 'react';
import { request } from '@/lib/api';
import { ClientContentPlan, ContentItem } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { ContentTable } from '@/components/content-hub/ContentTable';
import { Loader2, FileText } from 'lucide-react';

interface PortalData {
  client: any;
  contentPlans: ClientContentPlan[];
  contents: ContentItem[];
}

export default function ClientContentHistoryPage() {
  const { t, locale } = useLanguage();
  const [plans, setPlans] = useState<ClientContentPlan[]>([]);
  const [contents, setContents] = useState<ContentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    request<PortalData>('/clients/portal/data')
      .then((res: PortalData) => {
        setPlans(res.contentPlans || []);
        setContents(res.contents || []);
      })
      .catch((err: any) => setError(err.message || 'Failed to load content schedule'))
      .finally(() => setLoading(false));
  }, []);

  const combined = [...(contents || []), ...(plans || [])];
  const contentsToUse: ContentItem[] = Array.from(
    new Map(combined.map(item => [item.id, { ...item, content_type: (item.content_type || 'post') as any }])).values()
  );

  return (
    <div className="flex flex-col gap-6 text-foreground text-start font-sans w-full max-w-full overflow-x-hidden" dir={locale === 'ar' ? 'rtl' : 'ltr'}>

      {/* Header */}
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('portal.monthlyPlan')}</h1>
        <p className="text-sm text-muted-foreground mt-1 text-start">{t('portal.monthlyPlanDesc')}</p>
      </div>

      {loading ? (
        <div className="flex justify-center items-center py-20">
          <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
        </div>
      ) : error ? (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-medium px-4 py-3 rounded-[12px] max-w-md mx-auto">
          {error}
        </div>
      ) : contentsToUse.length === 0 ? (
        <div className="border border-dashed border-border bg-card py-16 text-center rounded-[14px] flex flex-col items-center justify-center gap-3">
          <FileText className="size-8 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">{t('portal.noContent')}</h3>
          <p className="text-xs text-muted-foreground max-w-[340px] leading-relaxed text-center">
            {t('portal.noContentDesc')}
          </p>
        </div>
      ) : (
        <ContentTable
          items={contentsToUse}
          showClientColumn={false}
          canManage={false}
        />
      )}
    </div>
  );
}
