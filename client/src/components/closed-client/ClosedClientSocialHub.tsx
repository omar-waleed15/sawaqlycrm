'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess, useEnsureAllowedTab } from '@/lib/featureAccess';
import ClientSocialAnalyticsView from '@/components/social/ClientSocialAnalyticsView';
import OutstandInboxView from '@/components/social/OutstandInboxView';
import { BarChart3, MessageSquare } from 'lucide-react';

interface ClosedClientSocialHubProps {
  clientId: string;
}

export default function ClosedClientSocialHub({ clientId }: ClosedClientSocialHubProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { hasFeature } = useFeatureAccess();
  const [tab, setTab] = useState<'analytics' | 'inbox'>('analytics');

  const canViewAnalytics = hasFeature('closed_clients.social.analytics');
  const canModerate = hasFeature('closed_clients.social.inbox');
  const canManageAccounts =
    hasFeature('social.action.manage_accounts') ||
    Boolean(user && ['owner', 'team_leader', 'account_manager'].includes(user.role));

  const allowedTabs: Array<'analytics' | 'inbox'> = [
    ...(canViewAnalytics ? (['analytics'] as const) : []),
    ...(canModerate ? (['inbox'] as const) : []),
  ];
  useEnsureAllowedTab(allowedTabs, tab, setTab);

  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1">
        {canViewAnalytics && (
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              tab === 'analytics'
                ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <BarChart3 className="size-3.5" />
            <span>{t('social.analyticsStats')}</span>
          </button>
        )}
        {canModerate && (
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              tab === 'inbox'
                ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <MessageSquare className="size-3.5" />
            <span>{t('social.unifiedInbox')}</span>
          </button>
        )}
      </div>

      {tab === 'analytics' && canViewAnalytics && (
        <ClientSocialAnalyticsView clientId={clientId} canManageAccounts={canManageAccounts} />
      )}
      {tab === 'inbox' && canModerate && <OutstandInboxView clientId={clientId} />}
    </div>
  );
}
