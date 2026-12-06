'use client';

import { Fragment, useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess, useEnsureAllowedTab } from '@/lib/featureAccess';
import { socialApi, clientsApi } from '@/lib/api';
import { SocialAccount, Client } from '@/types';
import OutstandInboxView from '@/components/social/OutstandInboxView';
import { SocialAvatar, PlatformBadge, CounterPill } from '@/components/social/SocialPlatformUi';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  RefreshCw,
  MessageSquare,
  Globe,
  BarChart3,
  Webhook,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Plus,
  ExternalLink,
  Copy,
  Check,
  Sparkles,
  Search,
  Link2,
  ShieldCheck,
  Info,
  Activity,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

type SocialTabKey = 'inbox' | 'accounts' | 'overview' | 'webhooks';

interface AgencyPlatformRow {
  platform: string;
  accountCount: number;
  followers: number;
  views: number;
  reach: number;
  interactions: number;
  postsCount: number;
  reelsCount: number;
  storiesCount: number;
}

interface AgencyRow {
  client: { id: string; name: string; company?: string | null };
  accountCount?: number;
  platforms: string[];
  platformBreakdown?: AgencyPlatformRow[];
  hasTokenIssue: boolean;
  followers: number;
  views: number;
  reach: number;
  interactions: number;
  postsCount?: number;
  reelsCount?: number;
  storiesCount?: number;
  unreadDms: number;
  openComments: number;
}

interface UsageSummary {
  usage?: {
    data?: Record<string, { current?: number; limit?: number }>;
    usage?: {
      socialAccounts?: { current?: number; limit?: number; remaining?: number };
      posts?: { current?: number };
      billingPeriod?: { start?: string; end?: string };
    };
    socialAccounts?: { current?: number; limit?: number; remaining?: number };
    posts?: { current?: number };
    billingPeriod?: { start?: string; end?: string };
  };
  webhookConfig?: { hasSecret?: boolean; recommendedUrl?: string };
}

interface WebhookLogItem {
  id: string;
  event_type: string;
  processed: boolean;
  error?: string | null;
  received_at: string;
}

const OUTSTAND_EVENTS = [
  'post.published',
  'post.error',
  'post.deleted',
  'account.token_expired',
  'import.completed',
  'import.failed',
  'conversation.started',
  'message.received',
  'message.sent',
  'message.failed',
  'comment.received',
];

export default function SocialHubPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { t, locale } = useLanguage();
  const { hasFeature } = useFeatureAccess();

  const canModerate = hasFeature('social.tab.inbox');
  const canManageAccounts = hasFeature('social.action.manage_accounts');

  const [tab, setTab] = useState<SocialTabKey>(canModerate ? 'inbox' : 'accounts');

  // Accounts & Mapping State
  const [mappedAccounts, setMappedAccounts] = useState<SocialAccount[]>([]);
  const [unmappedAccounts, setUnmappedAccounts] = useState<SocialAccount[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [assignDrafts, setAssignDrafts] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountsSearch, setAccountsSearch] = useState('');

  // New OAuth Launcher State
  const [oauthClient, setOauthClient] = useState<string>('');
  const [oauthNetwork, setOauthNetwork] = useState<string>('instagram');
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);
  const [launchingOAuth, setLaunchingOAuth] = useState(false);

  // Agency Overview State
  const [agencyRows, setAgencyRows] = useState<AgencyRow[]>([]);
  const [loadingAgency, setLoadingAgency] = useState(false);
  const [overviewSearch, setOverviewSearch] = useState('');
  const [onlyConnectedClients, setOnlyConnectedClients] = useState(true);
  const [expandedAgencyClients, setExpandedAgencyClients] = useState<Record<string, boolean>>({});

  // Usage & Webhooks State
  const [usageData, setUsageData] = useState<UsageSummary | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogItem[]>([]);
  const [loadingWebhooks, setLoadingWebhooks] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const loadAccountsAndClients = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      const [accRes, clRes] = await Promise.all([
        socialApi.listAccounts(),
        clientsApi.list(),
      ]);
      const wonClients = (clRes.clients || []).filter((c) => c.pipeline_stage === 'won');
      setClients(wonClients);
      setMappedAccounts(accRes.accounts || []);
      setUnmappedAccounts(accRes.unmappedAccounts || []);
    } catch (err) {
      console.error('Failed loading accounts:', err);
    } finally {
      setLoadingAccounts(false);
    }
  }, []);

  const loadAgencyOverview = useCallback(async (refresh = false) => {
    setLoadingAgency(true);
    try {
      const res = await socialApi.getAgencyOverview(refresh);
      setAgencyRows(res.clients || []);
    } catch (err) {
      console.error('Failed loading agency overview:', err);
    } finally {
      setLoadingAgency(false);
    }
  }, []);

  const loadUsageAndLogs = useCallback(async () => {
    setLoadingWebhooks(true);
    try {
      const [uRes, lRes] = await Promise.allSettled([
        socialApi.getUsage(),
        canManageAccounts ? socialApi.getWebhookLogs() : Promise.resolve({ logs: [] }),
      ]);
      if (uRes.status === 'fulfilled') {
        setUsageData(uRes.value);
      } else {
        console.warn('Unable to load Outstand usage:', uRes.reason);
      }
      if (lRes.status === 'fulfilled') {
        setWebhookLogs(lRes.value.logs || []);
      } else {
        console.warn('Unable to load webhook logs:', lRes.reason);
      }
    } finally {
      setLoadingWebhooks(false);
    }
  }, [canManageAccounts]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (tab === 'accounts') void loadAccountsAndClients();
      else if (tab === 'overview') void loadAgencyOverview();
      else if (tab === 'webhooks') void loadUsageAndLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, [tab, loadAccountsAndClients, loadAgencyOverview, loadUsageAndLogs]);

  const handleSyncFromOutstand = async () => {
    setSyncing(true);
    try {
      const res = await socialApi.syncAccounts();
      const all = res.accounts || [];
      setMappedAccounts(all.filter((a) => Boolean(a.client_id)));
      setUnmappedAccounts(all.filter((a) => !a.client_id));
      const nextDrafts: Record<string, string> = {};
      for (const acc of all) {
        if (!acc.client_id && acc.suggested_client?.id) {
          nextDrafts[acc.id] = acc.suggested_client.id;
        }
      }
      setAssignDrafts((prev) => ({ ...nextDrafts, ...prev }));
      if (clients.length === 0) {
        const clRes = await clientsApi.list();
        setClients((clRes.clients || []).filter((c) => c.pipeline_stage === 'won'));
      }
      if (tab === 'overview') {
        await loadAgencyOverview(false);
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed syncing from Outstand');
    } finally {
      setSyncing(false);
    }
  };

  const handleAssignClient = async (accountId: string) => {
    const targetClientId = assignDrafts[accountId];
    if (!targetClientId) return;
    setAssigningId(accountId);
    try {
      await socialApi.assignAccount(accountId, targetClientId, true);
      await loadAccountsAndClients();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setAssigningId(null);
    }
  };

  const handleConnectNewAccount = async () => {
    if (!oauthClient) {
      alert(t('social.selectClientPlaceholder'));
      return;
    }
    setLaunchingOAuth(true);
    try {
      const redirectUri = `${window.location.origin}/dashboard/social/callback?network=${encodeURIComponent(oauthNetwork)}&clientId=${encodeURIComponent(oauthClient)}`;
      const res = await socialApi.startOAuth({
        network: oauthNetwork,
        clientId: oauthClient,
        redirectUri,
        includeMessagingScopes: true,
      });
      if (res.authUrl) {
        window.location.assign(res.authUrl);
        return;
      }
      throw new Error('Outstand did not return an OAuth authorization URL.');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'OAuth failed');
      setLaunchingOAuth(false);
    }
  };

  const handleReconnectDms = async (acc: SocialAccount) => {
    if (!acc.client_id) {
      alert('Assign this account to a CRM client first before reconnecting.');
      return;
    }
    setReconnectingId(acc.id);
    try {
      const redirectUri = `${window.location.origin}/dashboard/social/callback?network=${encodeURIComponent(acc.platform)}&clientId=${encodeURIComponent(acc.client_id)}`;
      const res = await socialApi.startOAuth({
        network: acc.platform,
        clientId: acc.client_id,
        redirectUri,
        includeMessagingScopes: true,
      });
      if (res.authUrl) {
        window.location.assign(res.authUrl);
        return;
      }
      throw new Error('Outstand did not return an OAuth authorization URL.');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to start reconnect OAuth');
      setReconnectingId(null);
    }
  };

  const handleCopyWebhook = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const navTabs = useMemo(() => {
    const items: Array<{ key: SocialTabKey; label: string; icon: React.ElementType; count?: number }> = [];
    if (hasFeature('social.tab.inbox')) {
      items.push({ key: 'inbox', label: t('social.unifiedInbox'), icon: MessageSquare });
    }
    if (hasFeature('social.tab.accounts')) {
      items.push({
        key: 'accounts',
        label: t('social.mappedAccounts'),
        icon: Globe,
        count: unmappedAccounts.length > 0 ? unmappedAccounts.length : undefined,
      });
    }
    if (hasFeature('social.tab.overview')) {
      items.push({ key: 'overview', label: t('social.agencyOverview'), icon: BarChart3 });
    }
    if (hasFeature('social.tab.webhooks')) {
      items.push({ key: 'webhooks', label: t('social.webhookHealth'), icon: Webhook });
    }
    return items;
  }, [hasFeature, t, unmappedAccounts.length]);

  const allowedSocialTabs = useMemo(() => navTabs.map((item) => item.key), [navTabs]);
  useEnsureAllowedTab(allowedSocialTabs, tab, setTab);

  const filteredMappedAccounts = useMemo(() => {
    const q = accountsSearch.trim().toLowerCase();
    if (!q) return mappedAccounts;
    return mappedAccounts.filter((acc) => {
      const clientLabel = acc.client?.company || acc.client?.name || '';
      return (
        (acc.account_name || '').toLowerCase().includes(q) ||
        (acc.username || '').toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q) ||
        clientLabel.toLowerCase().includes(q)
      );
    });
  }, [mappedAccounts, accountsSearch]);

  const filteredAgencyRows = useMemo(() => {
    const q = overviewSearch.trim().toLowerCase();
    return agencyRows.filter((row) => {
      if (onlyConnectedClients && row.platforms.length === 0) return false;
      if (!q) return true;
      const clientLabel = (row.client.company || row.client.name || '').toLowerCase();
      return (
        clientLabel.includes(q) ||
        row.platforms.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [agencyRows, overviewSearch, onlyConnectedClients]);

  const expiredAccountCount = useMemo(
    () => mappedAccounts.filter((a) => a.token_status === 'expired').length,
    [mappedAccounts]
  );

  const usageRoot = usageData?.usage?.usage || usageData?.usage?.data || usageData?.usage || {};
  const accountsCurrent = Number((usageRoot as Record<string, { current?: number; limit?: number }>)?.socialAccounts?.current ?? 0);
  const accountsLimit = Number((usageRoot as Record<string, { current?: number; limit?: number }>)?.socialAccounts?.limit ?? 0);
  const postsCurrent = Number((usageRoot as Record<string, { current?: number }>)?.posts?.current ?? 0);
  const billingPeriod = (usageRoot as Record<string, { start?: string; end?: string }>)?.billingPeriod;
  const accountQuotaPct = accountsLimit > 0 ? Math.min(100, Math.round((accountsCurrent / accountsLimit) * 100)) : 0;
  const webhookUrl = usageData?.webhookConfig?.recommendedUrl || '';

  return (
    <div className="page-container fade-in pb-16">
      {/* ── Page Header matching CRM Design System ── */}
      <div className="page-header flex-col sm:flex-row sm:items-center items-start gap-4 mb-6">
        <div className="page-header-left">
          <h1 className="page-header-title">{t('social.title')}</h1>
          <p className="page-header-subtitle">{t('social.subtitle')}</p>
        </div>
        {canManageAccounts && (
          <Button
            onClick={() => { void handleSyncFromOutstand(); }}
            disabled={syncing}
            className="bg-[#1D61E7] hover:bg-[#1553c7] text-white font-semibold h-9 px-4 gap-1.5 shadow-sm shrink-0"
          >
            <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? t('social.syncing') : t('social.syncAccounts')}
          </Button>
        )}
      </div>

      {/* ── Mobile Tab Switcher ── */}
      <div className="block md:hidden mb-6 p-3 rounded-xl border border-border bg-card shadow-xs">
        <Select value={tab} onValueChange={(v) => v && setTab(v as SocialTabKey)}>
          <SelectTrigger className="w-full h-10 bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {navTabs.map((item) => {
              const Icon = item.icon;
              return (
                <SelectItem key={item.key} value={item.key}>
                  <span className="flex items-center gap-2 text-xs font-semibold">
                    <Icon className="size-4 text-[#1D61E7]" />
                    <span>{item.label}</span>
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      {/* ── Desktop CRM Underline Navigation Tabs ── */}
      <div className="hidden md:flex border-b border-border mb-6 gap-6 overflow-x-auto">
        {navTabs.map((item) => {
          const Icon = item.icon;
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`flex items-center gap-2 pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'border-[#1D61E7] text-[#1D61E7] dark:border-primary dark:text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="size-4" />
              <span>{item.label}</span>
              {item.count !== undefined && (
                <CounterPill activeCount={item.count} className="px-1.5 py-0 text-[10px]">
                  {item.count}
                </CounterPill>
              )}
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: UNIFIED INBOX ── */}
      {tab === 'inbox' && canModerate && <OutstandInboxView />}

      {/* ── TAB 2: ACCOUNTS & CLIENT MAPPING ── */}
      {tab === 'accounts' && (
        <div className="space-y-6">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border border-border hover:shadow-md transition-all">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">{t('social.accountsSummaryTotal')}</p>
                  <p className="text-2xl font-extrabold tabular-nums mt-1">
                    {mappedAccounts.length + unmappedAccounts.length}
                  </p>
                </div>
                <div className="size-10 rounded-xl bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center shrink-0">
                  <Globe className="size-5" />
                </div>
              </CardContent>
            </Card>
            <Card className="border border-border hover:shadow-md transition-all">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">{t('social.accountsSummaryMapped')}</p>
                  <p className="text-2xl font-extrabold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
                    {mappedAccounts.length}
                  </p>
                </div>
                <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                  <Link2 className="size-5" />
                </div>
              </CardContent>
            </Card>
            <Card className={`border hover:shadow-md transition-all ${unmappedAccounts.length > 0 ? 'border-amber-500/30 bg-amber-500/[0.03]' : 'border-border'}`}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">{t('social.accountsSummaryUnmapped')}</p>
                  <p className={`text-2xl font-extrabold tabular-nums mt-1 ${unmappedAccounts.length > 0 ? 'text-amber-600' : ''}`}>
                    {unmappedAccounts.length}
                  </p>
                </div>
                <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${unmappedAccounts.length > 0 ? 'bg-amber-500/10 text-amber-600' : 'bg-muted text-muted-foreground'}`}>
                  <Sparkles className="size-5" />
                </div>
              </CardContent>
            </Card>
            <Card className={`border hover:shadow-md transition-all ${expiredAccountCount > 0 ? 'border-rose-500/30 bg-rose-500/[0.03]' : 'border-border'}`}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">{t('social.accountsSummaryAlerts')}</p>
                  <p className={`text-2xl font-extrabold tabular-nums mt-1 ${expiredAccountCount > 0 ? 'text-rose-600' : ''}`}>
                    {expiredAccountCount}
                  </p>
                </div>
                <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${expiredAccountCount > 0 ? 'bg-rose-500/10 text-rose-600' : 'bg-muted text-muted-foreground'}`}>
                  <ShieldCheck className="size-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Quick Connect OAuth Launcher */}
          {canManageAccounts && (
            <Card className="border border-border">
              <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">{t('social.colClient')}</label>
                  <Select value={oauthClient} onValueChange={(v) => v && setOauthClient(v)}>
                    <SelectTrigger className="h-9 text-xs bg-background">
                      <SelectValue placeholder={t('social.selectClientPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {clients.map((cl) => (
                        <SelectItem key={cl.id} value={cl.id}>
                          {cl.company || cl.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-full sm:w-60 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">{t('social.colPlatforms')}</label>
                  <Select value={oauthNetwork} onValueChange={(v) => v && setOauthNetwork(v)}>
                    <SelectTrigger className="h-9 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="instagram">Instagram (Full DM Scopes)</SelectItem>
                      <SelectItem value="facebook">Facebook Page Picker</SelectItem>
                      <SelectItem value="tiktok">TikTok</SelectItem>
                      <SelectItem value="tiktok-business">TikTok Business</SelectItem>
                      <SelectItem value="youtube">YouTube</SelectItem>
                      <SelectItem value="linkedin">LinkedIn</SelectItem>
                      <SelectItem value="x">X (Twitter)</SelectItem>
                      <SelectItem value="threads">Threads</SelectItem>
                      <SelectItem value="pinterest">Pinterest</SelectItem>
                      <SelectItem value="google_business">Google Business</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  onClick={handleConnectNewAccount}
                  disabled={launchingOAuth}
                  className="h-9 px-4 gap-1.5 bg-[#1D61E7] hover:bg-[#1553c7] text-white font-semibold"
                >
                  {launchingOAuth ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  {t('social.connectAccount')}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Unmapped Outstand Accounts Queue */}
          <Card className={`border ${unmappedAccounts.length > 0 ? 'border-amber-500/30 bg-amber-500/[0.03]' : 'border-border'}`}>
            <CardContent className="p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className={`font-bold text-sm flex items-center gap-2 ${unmappedAccounts.length > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-foreground'}`}>
                    <Sparkles className="size-4 text-[#1D61E7]" />
                    {t('social.unmappedBannerTitle')} ({unmappedAccounts.length})
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('social.unmappedBannerDesc')}</p>
                </div>
                {loadingAccounts && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              </div>

              {unmappedAccounts.length === 0 ? (
                <div className="text-xs text-muted-foreground py-2 flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                  <span>
                    {locale === 'ar'
                      ? `جميع حسابات Outstand مرتبطة حالياً بسجلات العملاء (اضغط "${t('social.syncAccounts')}" لسحب أي حسابات جديدة).`
                      : `All synced Outstand accounts are assigned to CRM client records (click "${t('social.syncAccounts')}" to pull newly connected accounts).`}
                  </span>
                </div>
              ) : (
                <div className="divide-y divide-border bg-background rounded-xl border border-border">
                  {unmappedAccounts.map((acc) => (
                    <div key={acc.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SocialAvatar src={acc.avatar_url} name={acc.account_name || acc.username || acc.platform} />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{acc.account_name || acc.username}</div>
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground mt-0.5">
                            <PlatformBadge platform={acc.platform} />
                            {acc.username && <span>@{acc.username}</span>}
                            {acc.suggested_client && (
                              <span className="text-[#1D61E7] dark:text-primary font-medium">
                                · Suggested: {acc.suggested_client.name}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {canManageAccounts && (
                        <div className="flex items-center gap-2 shrink-0">
                          <Select
                            value={assignDrafts[acc.id] || acc.suggested_client?.id || ''}
                            onValueChange={(val) =>
                              val && setAssignDrafts((prev) => ({ ...prev, [acc.id]: val }))
                            }
                          >
                            <SelectTrigger className="w-56 h-8 text-xs">
                              <SelectValue placeholder={t('social.selectClientPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent>
                              {clients.map((cl) => (
                                <SelectItem key={cl.id} value={cl.id}>
                                  {cl.company || cl.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            size="sm"
                            className="h-8 text-xs bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                            disabled={
                              assigningId === acc.id || !(assignDrafts[acc.id] || acc.suggested_client?.id)
                            }
                            onClick={() => {
                              const cid = assignDrafts[acc.id] || acc.suggested_client?.id;
                              if (cid) {
                                setAssignDrafts((p) => ({ ...p, [acc.id]: cid }));
                                void handleAssignClient(acc.id);
                              }
                            }}
                          >
                            {assigningId === acc.id && <Loader2 className="size-3.5 animate-spin me-1" />}
                            {t('social.assignClient')}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Mapped Client Accounts Table */}
          <Card className="border border-border">
            <CardContent className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="font-bold text-sm text-foreground">
                  {t('social.mappedAccounts')} ({filteredMappedAccounts.length})
                </h3>
                <div className="relative w-full sm:w-72">
                  <Search className="size-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={accountsSearch}
                    onChange={(e) => setAccountsSearch(e.target.value)}
                    placeholder={t('social.searchPlaceholder')}
                    className="h-8 ps-8 text-xs bg-background"
                  />
                </div>
              </div>

              {filteredMappedAccounts.length === 0 ? (
                <div className="empty-state py-10">
                  <Globe className="size-10 text-muted-foreground/30 mb-2" />
                  <p className="text-sm font-medium text-muted-foreground">{t('social.noOverviewMatch')}</p>
                </div>
              ) : (
                <div className="divide-y divide-border border border-border rounded-xl bg-background overflow-hidden">
                  {filteredMappedAccounts.map((acc) => (
                    <div key={acc.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <SocialAvatar src={acc.avatar_url} name={acc.account_name || acc.username || acc.platform} />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate text-foreground">
                            {acc.account_name || acc.username}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground mt-0.5">
                            <PlatformBadge platform={acc.platform} />
                            <span>
                              {t('social.colClient')}:{' '}
                              <strong className="text-foreground">{acc.client?.company || acc.client?.name}</strong>
                            </span>
                            {acc.token_status === 'expired' ? (
                              <Badge variant="destructive" className="text-[10px] gap-0.5">
                                <AlertTriangle className="size-2.5" /> {t('social.statusTokenExpired')}
                              </Badge>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                {acc.has_messaging_scope ? t('social.statusDmsReady') : t('social.statusConnected')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {acc.client_id &&
                          canManageAccounts &&
                          (acc.platform === 'facebook' || acc.platform === 'instagram') && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs gap-1.5"
                              disabled={reconnectingId === acc.id}
                              onClick={() => handleReconnectDms(acc)}
                            >
                              {reconnectingId === acc.id && <Loader2 className="size-3 animate-spin" />}
                              {t('social.reconnectDms')}
                            </Button>
                          )}
                        {acc.client_id && (
                          <Link href={`/dashboard/closed-clients/${acc.client_id}`}>
                            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 text-[#1D61E7] border-[#1D61E7]/25 hover:bg-[#1D61E7]/5">
                              <span>{t('social.openPortal')}</span>
                              <ExternalLink className="size-3" />
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── TAB 3: AGENCY OVERVIEW ── */}
      {tab === 'overview' && (
        <Card className="border border-border overflow-hidden">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm text-foreground">{t('social.agencyOverview')}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {filteredAgencyRows.length} {locale === 'ar' ? 'عميل معروض' : 'clients displayed'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-60">
                  <Search className="size-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={overviewSearch}
                    onChange={(e) => setOverviewSearch(e.target.value)}
                    placeholder={t('social.overviewSearchPlaceholder')}
                    className="h-8 ps-8 text-xs bg-background"
                  />
                </div>
                <Button
                  size="sm"
                  variant={onlyConnectedClients ? 'default' : 'outline'}
                  className={`h-8 text-xs ${onlyConnectedClients ? 'bg-[#1D61E7] hover:bg-[#1553c7] text-white' : ''}`}
                  onClick={() => setOnlyConnectedClients((v) => !v)}
                >
                  {onlyConnectedClients ? t('social.connectedOnly') : t('social.showAllClients')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  disabled={loadingAgency}
                  onClick={() => loadAgencyOverview(true)}
                >
                  <RefreshCw className={`size-3.5 ${loadingAgency ? 'animate-spin' : ''}`} />
                  {t('common.refresh')}
                </Button>
              </div>
            </div>

            {loadingAgency && agencyRows.length === 0 ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
              </div>
            ) : filteredAgencyRows.length === 0 ? (
              <div className="empty-state py-12">
                <BarChart3 className="size-10 text-muted-foreground/30 mb-2" />
                <p className="text-sm font-medium text-muted-foreground mb-3">{t('social.noOverviewMatch')}</p>
                {onlyConnectedClients && (
                  <Button size="sm" variant="outline" onClick={() => setOnlyConnectedClients(false)}>
                    {t('social.showAllClients')}
                  </Button>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-border overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-start text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colClient')}
                      </TableHead>
                      <TableHead className="text-start text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colPlatforms')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colOutput30d')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colFollowers')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colViews')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colReach')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colEngagements')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colInbox')}
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t('social.colPortal')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAgencyRows.map((row) => {
                      const canExpand = (row.platformBreakdown?.length || 0) > 0;
                      const isExpanded = Boolean(expandedAgencyClients[row.client.id]);
                      return (
                        <Fragment key={row.client.id}>
                          <TableRow>
                            <TableCell className="font-semibold text-sm text-start">
                              <div className="flex items-center gap-1.5">
                                {canExpand ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedAgencyClients((prev) => ({
                                        ...prev,
                                        [row.client.id]: !prev[row.client.id],
                                      }))
                                    }
                                    className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                    title="Toggle per-platform breakdown"
                                  >
                                    {isExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5 rtl:rotate-180" />}
                                  </button>
                                ) : (
                                  <span className="w-4 inline-block" />
                                )}
                                <span className="truncate max-w-[190px]">{row.client.company || row.client.name}</span>
                                {row.hasTokenIssue && (
                                  <Badge variant="destructive" className="text-[10px]">
                                    {t('social.statusTokenExpired')}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-start">
                              <div className="flex flex-wrap gap-1">
                                {row.platforms.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">—</span>
                                ) : (
                                  row.platforms.map((p: string) => (
                                    <PlatformBadge key={p} platform={p} />
                                  ))
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-end tabular-nums text-xs text-muted-foreground font-medium">
                              {row.postsCount ?? 0}P · {row.reelsCount ?? 0}R · {row.storiesCount ?? 0}S
                            </TableCell>
                            <TableCell className="text-end tabular-nums font-semibold">
                              {row.followers.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums font-semibold">
                              {row.views.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums text-muted-foreground">
                              {row.reach.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums text-muted-foreground">
                              {row.interactions.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end">
                              <CounterPill activeCount={row.unreadDms + row.openComments}>
                                {row.unreadDms} DM · {row.openComments} Cmt
                              </CounterPill>
                            </TableCell>
                            <TableCell className="text-end">
                              <Link href={`/dashboard/closed-clients/${row.client.id}`}>
                                <Button size="sm" variant="ghost" className="h-7 text-xs text-[#1D61E7] hover:bg-[#1D61E7]/10">
                                  {t('social.openPortal')}
                                </Button>
                              </Link>
                            </TableCell>
                          </TableRow>
                          {isExpanded &&
                            row.platformBreakdown?.map((pb) => (
                              <TableRow key={`${row.client.id}-${pb.platform}`} className="bg-muted/20 hover:bg-muted/30 text-xs">
                                <TableCell className="ps-9 text-start text-muted-foreground">
                                  {pb.accountCount} {pb.accountCount === 1 ? 'account' : 'accounts'}
                                </TableCell>
                                <TableCell className="text-start">
                                  <PlatformBadge platform={pb.platform} />
                                </TableCell>
                                <TableCell className="text-end tabular-nums text-muted-foreground">
                                  {pb.postsCount}P · {pb.reelsCount}R · {pb.storiesCount}S
                                </TableCell>
                                <TableCell className="text-end tabular-nums">{pb.followers.toLocaleString()}</TableCell>
                                <TableCell className="text-end tabular-nums font-medium">{pb.views.toLocaleString()}</TableCell>
                                <TableCell className="text-end tabular-nums text-muted-foreground">{pb.reach.toLocaleString()}</TableCell>
                                <TableCell className="text-end tabular-nums text-muted-foreground">{pb.interactions.toLocaleString()}</TableCell>
                                <TableCell className="text-end text-muted-foreground">—</TableCell>
                                <TableCell className="text-end text-muted-foreground">—</TableCell>
                              </TableRow>
                            ))}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── TAB 4: WEBHOOKS & HEALTH ── */}
      {tab === 'webhooks' && (
        <div className="space-y-6">
          {/* Quota KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border border-border">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {t('social.webhooksAccountsUsed')}
                  </span>
                  <div className="size-8 rounded-lg bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center">
                    <Globe className="size-4" />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-extrabold tabular-nums">
                    {accountsCurrent}
                    <span className="text-base font-semibold text-muted-foreground">
                      {' '}/ {accountsLimit || '—'}
                    </span>
                  </span>
                  {accountsLimit > 0 && (
                    <span className="text-xs font-semibold text-[#1D61E7] tabular-nums">{accountQuotaPct}%</span>
                  )}
                </div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1D61E7] rounded-full transition-all"
                    style={{ width: `${accountQuotaPct}%` }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border border-border">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {t('social.webhooksPostsUsed')}
                  </span>
                  <div className="size-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                    <Activity className="size-4" />
                  </div>
                </div>
                <div className="text-3xl font-extrabold tabular-nums">{postsCurrent}</div>
                {billingPeriod?.start && billingPeriod?.end && (
                  <p className="text-xs text-muted-foreground">
                    {t('social.webhooksBillingPeriod')}:{' '}
                    {new Date(billingPeriod.start).toLocaleDateString()} – {new Date(billingPeriod.end).toLocaleDateString()}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Endpoint Config & Deliveries */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="border border-border">
              <CardContent className="p-5 space-y-4">
                <h3 className="font-bold text-sm text-foreground">{t('social.webhooksSetupTitle')}</h3>

                <div className="p-3 rounded-xl bg-[#1D61E7]/5 border border-[#1D61E7]/20 text-xs text-foreground/85 flex items-start gap-2.5 leading-relaxed">
                  <Info className="size-4 text-[#1D61E7] shrink-0 mt-0.5" />
                  <span>{t('social.webhooksLocalNote')}</span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <label className="font-semibold text-foreground">{t('social.webhooksEndpointLabel')}</label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-muted border border-border text-[11px] font-mono truncate">
                      {webhookUrl || '—'}
                    </code>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 px-3 shrink-0"
                      onClick={() => webhookUrl && handleCopyWebhook(webhookUrl)}
                    >
                      {copiedWebhook ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-y border-border text-xs">
                  <span className="font-semibold text-muted-foreground">{t('social.webhooksSecretStatus')}</span>
                  {usageData?.webhookConfig?.hasSecret ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="size-3" /> {t('social.webhooksSecretReady')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      {t('social.webhooksSecretMissing')}
                    </span>
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="font-semibold text-muted-foreground">{t('social.webhooksEventsSubscribed')}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {OUTSTAND_EVENTS.map((ev) => (
                      <code key={ev} className="px-2 py-0.5 rounded-md bg-muted border border-border text-[11px] font-mono">
                        {ev}
                      </code>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border border-border">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-foreground">
                    {t('social.webhooksDeliveriesTitle')} ({webhookLogs.length})
                  </h3>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    disabled={loadingWebhooks}
                    onClick={() => void loadUsageAndLogs()}
                  >
                    <RefreshCw className={`size-3 ${loadingWebhooks ? 'animate-spin' : ''}`} />
                    {t('common.refresh')}
                  </Button>
                </div>

                {webhookLogs.length === 0 ? (
                  <div className="empty-state py-10">
                    <Webhook className="size-10 text-muted-foreground/30 mb-2" />
                    <p className="text-xs font-medium text-muted-foreground">{t('social.webhooksNoDeliveries')}</p>
                  </div>
                ) : (
                  <div className="max-h-80 overflow-y-auto rounded-xl border border-border">
                    <Table>
                      <TableHeader className="bg-muted/40">
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="text-start text-[11px] font-bold uppercase text-muted-foreground">
                            {t('social.webhooksEventCol')}
                          </TableHead>
                          <TableHead className="text-start text-[11px] font-bold uppercase text-muted-foreground">
                            {t('social.webhooksStatusCol')}
                          </TableHead>
                          <TableHead className="text-end text-[11px] font-bold uppercase text-muted-foreground">
                            {t('social.webhooksTimeCol')}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {webhookLogs.map((l) => (
                          <TableRow key={l.id}>
                            <TableCell className="text-xs">
                              <span className="font-mono font-semibold">{l.event_type}</span>
                              {l.error && <div className="text-rose-600 text-[10px] mt-0.5">{l.error}</div>}
                            </TableCell>
                            <TableCell>
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  l.processed
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-600'
                                }`}
                              >
                                {l.processed ? 'Processed' : 'Error'}
                              </span>
                            </TableCell>
                            <TableCell className="text-end text-[11px] text-muted-foreground tabular-nums">
                              {new Date(l.received_at).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
