'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { useFeatureAccess, useEnsureAllowedTab } from '@/lib/featureAccess';
import { Card, CardContent } from '@/components/ui/card';
import {
  CalendarCheck,
  TrendingUp,
  ShieldAlert,
  Loader2,
} from 'lucide-react';

// Loaded only when shown, so the page itself opens faster.
function SectionLoading() {
  return (
    <div className="loading-spinner" style={{ minHeight: 160 }}>
      <div className="spinner" />
    </div>
  );
}
const DailyReportsView = dynamic(() => import('@/components/reports/DailyReportsView'), { loading: SectionLoading });
const CustomReportBuilder = dynamic(() => import('@/components/reports/CustomReportBuilder'), { loading: SectionLoading });

export default function ReportsHubPage() {
  const { t } = useLanguage();
  const { loading } = useAuth();
  const { hasFeature } = useFeatureAccess();

  const canViewCustomTab = hasFeature('reports.tab.custom');
  const canViewDailyTab = hasFeature('reports.tab.daily');

  // Tab State: 'custom' | 'daily'
  const [activeTab, setActiveTab] = useState<'custom' | 'daily'>('custom');
  const allowedTabs = useMemo(() => {
    const list: Array<'custom' | 'daily'> = [];
    if (canViewCustomTab) list.push('custom');
    if (canViewDailyTab) list.push('daily');
    return list;
  }, [canViewCustomTab, canViewDailyTab]);
  useEnsureAllowedTab(allowedTabs, activeTab, setActiveTab);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  if (allowedTabs.length === 0) {
    return (
      <div className="page-container flex items-center justify-center min-h-[60vh]">
        <Card className="max-w-md w-full border-rose-500/20 bg-rose-500/5 text-center p-8 rounded-2xl shadow-lg">
          <CardContent className="flex flex-col items-center gap-4 pt-4">
            <div className="size-14 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="size-8" />
            </div>
            <h2 className="text-lg font-bold text-foreground">Access Restricted</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              No report tabs are currently enabled for your account.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="page-container fade-in pb-16">
      {/* ── Page Header matching CRM design system ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-header-title">{t('reports.title')}</h1>
          <p className="page-header-subtitle">
            {t('reports.subtitle')}
          </p>
        </div>
      </div>

      {/* ── Tabs matching CRM design system ── */}
      <div className="flex gap-1 border-b border-border mb-6 flex-wrap">
        {canViewCustomTab && (
          <button
            type="button"
            onClick={() => setActiveTab('custom')}
            className={`flex items-center gap-2 px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${activeTab === 'custom'
              ? 'border-[#1D61E7] text-[#1D61E7]'
              : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
          >
            <TrendingUp className="size-4" />
            {t('customReports.tabLabel')}
          </button>
        )}
        {canViewDailyTab && (
          <button
            type="button"
            onClick={() => setActiveTab('daily')}
            className={`flex items-center gap-2 px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${activeTab === 'daily'
              ? 'border-[#1D61E7] text-[#1D61E7]'
              : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
          >
            <CalendarCheck className="size-4" />
            {t('reports.dailyReports')}
          </button>
        )}
      </div>

      {/* ── Active Tab View ── */}
      <div className="animate-in fade-in duration-150">
        {activeTab === 'custom' ? <CustomReportBuilder /> : <DailyReportsView />}
      </div>
    </div>
  );
}
