'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { socialApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { ImportTodayButton, ImportTodayStatus, useImportTodayPosts } from '@/components/social/ImportTodayPosts';
import {
  SocialAccount,
  SocialAnalyticsOverview,
  SocialMonthlyMetricPoint,
  SocialPostMetric,
} from '@/types';
import { SocialAvatar, PlatformBadge, DeltaBadge } from '@/components/social/SocialPlatformUi';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  Users,
  Eye,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  TrendingUp,
  Film,
  Image as ImageIcon,
  Layers,
  Clock,
  RefreshCw,
  Download,
  ExternalLink,
  Plus,
  Loader2,
  AlertTriangle,
  BarChart3,
  Globe,
  Search,
  Trophy,
  History,
  Sparkles,
} from 'lucide-react';
import { useConnectNetworkOptions } from '@/components/social/useConnectNetworkOptions';

interface ClientSocialAnalyticsViewProps {
  clientId: string;
  canManageAccounts?: boolean;
}

type PeriodPreset = 'today' | '7d' | '30d' | '60d' | '90d' | 'this_month' | 'last_month' | 'custom';
type MoMMetricKey = 'views' | 'reach' | 'total_interactions' | 'followers_count' | 'output_total';
type TopRankKey = 'views' | 'reach' | 'engagements' | 'engagement_rate' | 'shares_saves';

const PLATFORM_BAR_COLORS: Record<string, string> = {
  facebook: '#1D61E7',
  instagram: '#E1306C',
  tiktok: '#111827',
  'tiktok-business': '#D946EF',
  youtube: '#E11D48',
  linkedin: '#1D4ED8',
  x: '#334155',
  threads: '#52525B',
};

/** Format a per-post metric; null/undefined means the platform does not report it. */
function fmtMetric(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : Number(value).toLocaleString();
}

function computeDateRange(preset: PeriodPreset, customSince: string, customUntil: string) {
  const now = new Date();
  let since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  let until = new Date();

  if (preset === 'today') {
    since = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  } else if (preset === '7d') {
    since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (preset === '60d') {
    since = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
  } else if (preset === '90d') {
    since = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  } else if (preset === 'this_month') {
    since = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (preset === 'last_month') {
    since = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    until = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
  } else if (preset === 'custom' && customSince && customUntil) {
    since = new Date(customSince + 'T00:00:00');
    until = new Date(customUntil + 'T23:59:59');
  }

  return { since: since.toISOString(), until: until.toISOString() };
}

function getMoMPointValue(pt: SocialMonthlyMetricPoint, key: MoMMetricKey): number {
  if (key === 'reach') return pt.reach || 0;
  if (key === 'total_interactions') return pt.total_interactions || 0;
  if (key === 'followers_count') return pt.followers_count || 0;
  if (key === 'output_total') return pt.output_total || 0;
  return pt.views || pt.impressions || 0;
}

interface DemographicBarItem {
  key: string;
  label: string;
  breakdown?: string;
  value: number;
  percentage?: number;
}

const DEMOGRAPHIC_META_KEYS = new Set([
  'accountName',
  'platform',
  'total',
  'total_count',
  'followers_count',
  'count',
  'value',
  'percentage',
  'share',
  'available',
  'unavailable_reason',
  'timeframe',
  'breakdown',
  'audience',
  'as_of',
  'network',
  'account_id',
  'fetched_at',
]);

function extractDemographicBars(raw: Record<string, unknown>): DemographicBarItem[] {
  const byKey = new Map<string, DemographicBarItem>();

  const pushItem = (labelRaw: unknown, valueRaw: unknown, breakdown?: string, pctRaw?: unknown) => {
    const label = String(labelRaw ?? '').trim();
    const value = Number(valueRaw);
    if (!label || DEMOGRAPHIC_META_KEYS.has(label) || Number.isNaN(value) || value <= 0) return;
    const pctNum = typeof pctRaw === 'number' && !Number.isNaN(pctRaw) ? pctRaw : undefined;
    const normBreakdown = breakdown ? breakdown.toLowerCase() : undefined;
    const key = `${normBreakdown || 'general'}:${label}`;
    const existing = byKey.get(key);
    if (!existing || value > existing.value) {
      byKey.set(key, { key, label, breakdown: normBreakdown, value, percentage: pctNum });
    }
  };

  const visit = (node: unknown, breakdown?: string) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const entry of node) {
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const label = obj.country ?? obj.city ?? obj.name ?? obj.label ?? obj.key ?? obj.dimension;
          const val = obj.value ?? obj.count ?? obj.percentage ?? obj.share;
          const itemBreakdown = typeof obj.breakdown === 'string' ? obj.breakdown : breakdown;
          if (label != null && val != null) {
            pushItem(label, val, itemBreakdown, obj.percentage);
            continue;
          }
        }
        visit(entry, breakdown);
      }
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      const nextBreakdown = typeof obj.breakdown === 'string' ? obj.breakdown : breakdown;
      if (Array.isArray(obj.items)) {
        visit(obj.items, nextBreakdown);
        return;
      }
      for (const [k, v] of Object.entries(obj)) {
        if (DEMOGRAPHIC_META_KEYS.has(k)) continue;
        if (typeof v === 'number' && !Number.isNaN(v)) {
          pushItem(k, v, nextBreakdown);
        } else if (v && typeof v === 'object') {
          visit(v, nextBreakdown || k);
        }
      }
    }
  };

  visit(raw);

  // Pick balanced top entries per breakdown (e.g. country, city, age, gender) so one breakdown doesn't crowd out others
  const grouped = new Map<string, DemographicBarItem[]>();
  for (const item of byKey.values()) {
    const groupKey = item.breakdown || 'general';
    const list = grouped.get(groupKey) || [];
    list.push(item);
    grouped.set(groupKey, list);
  }
  const preferredOrder = ['country', 'city', 'age', 'gender', 'general'];
  const orderedGroups = Array.from(grouped.keys()).sort((a, b) => {
    const ia = preferredOrder.indexOf(a);
    const ib = preferredOrder.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const result: DemographicBarItem[] = [];
  const perGroupCap = orderedGroups.length > 2 ? 2 : 3;
  for (const g of orderedGroups) {
    const top = (grouped.get(g) || []).sort((a, b) => b.value - a.value).slice(0, perGroupCap);
    result.push(...top);
  }
  return result.slice(0, 8);
}

export default function ClientSocialAnalyticsView({
  clientId,
  canManageAccounts = true,
}: ClientSocialAnalyticsViewProps) {
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';
  const [preset, setPreset] = useState<PeriodPreset>('30d');
  const [customSince, setCustomSince] = useState('');
  const [customUntil, setCustomUntil] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState<string>('all');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');

  // Deep Analytics & MoM Controls
  const [momMonths, setMomMonths] = useState<6 | 12>(6);
  const [momMetric, setMomMetric] = useState<MoMMetricKey>('views');
  const [momSplitByPlatform, setMomSplitByPlatform] = useState(true);
  const [channelViewMode, setChannelViewMode] = useState<'platform' | 'account'>('platform');
  const [topRankBy, setTopRankBy] = useState<TopRankKey>('views');
  const [topViewMode, setTopViewMode] = useState<'combined' | 'per_account'>('combined');
  const [postsSearch, setPostsSearch] = useState('');
  const [postsTypeFilter, setPostsTypeFilter] = useState('all');

  const [overview, setOverview] = useState<SocialAnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingHistory, setSyncingHistory] = useState(false);

  // Connect Account Wizard
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectNetwork, setConnectNetwork] = useState('instagram');
  const connectOptions = useConnectNetworkOptions();
  const [startingOAuth, setStartingOAuth] = useState(false);

  // Manual Import Backfill Modal
  const [importTargetAcc, setImportTargetAcc] = useState<SocialAccount | null>(null);
  const [importSince, setImportSince] = useState(() =>
    new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [importLimit, setImportLimit] = useState(50);
  const [runningImport, setRunningImport] = useState(false);
  // Live progress of the import started from the dialog
  const [importRun, setImportRun] = useState<{
    importId: string;
    status: string;
    sync: 'waiting' | 'running' | 'done';
    imported: number;
    skipped: number;
    failed: number;
    error: string | null;
    totals: { posts: number; hiddenReelCopies: number } | null;
    timedOut?: boolean;
  } | null>(null);

  // Post Analytics Modal
  const [inspectPost, setInspectPost] = useState<SocialPostMetric | null>(null);
  const [livePostStats, setLivePostStats] = useState<Record<string, unknown> | null>(null);
  const [loadingPostStats, setLoadingPostStats] = useState(false);

  const loadOverview = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const range = computeDateRange(preset, customSince, customUntil);
      const data = await socialApi.getClientOverview(clientId, {
        since: range.since,
        until: range.until,
        platform: selectedPlatform !== 'all' ? selectedPlatform : undefined,
        accountId: selectedAccountId !== 'all' ? selectedAccountId : undefined,
        months: momMonths,
        sortBy: topRankBy,
        refresh: forceRefresh,
      });
      setOverview(data);
    } catch (err) {
      console.error('Failed to load social overview:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [clientId, preset, customSince, customUntil, selectedPlatform, selectedAccountId, momMonths, topRankBy]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOverview(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOverview]);

  // Posts published straight from Facebook, Instagram or TikTok reach the CRM only once imported.
  const importToday = useImportTodayPosts(() => void loadOverview(true));

  const handleSyncHistory = async () => {
    setSyncingHistory(true);
    try {
      const res = await socialApi.syncClientHistory(clientId, {
        months: 2,
        includePostImport: true,
        forceRefresh: true,
      });
      if (res.warning) {
        alert(
          locale === 'ar'
            ? `تم تحديث المنشورات والإحصائيات. ملاحظة: شغّل ملف add_social_monthly_analytics.sql في Supabase لتفعيل تخزين السجل الشهري (${res.warning}).`
            : `Synced accounts & imports (${res.queuedImports} queued). Run add_social_monthly_analytics.sql in Supabase to enable cached monthly history (${res.warning}).`
        );
      }
      await loadOverview(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'History sync failed');
    } finally {
      setSyncingHistory(false);
    }
  };

  const handleStartOAuth = async (network = connectNetwork) => {
    setStartingOAuth(true);
    try {
      const redirectUri = `${window.location.origin}/dashboard/social/callback?network=${encodeURIComponent(network)}&clientId=${encodeURIComponent(clientId)}`;
      const res = await socialApi.startOAuth({
        network,
        clientId,
        redirectUri,
        includeMessagingScopes: true,
      });
      if (res.authUrl) {
        window.location.assign(res.authUrl);
        return;
      }
      throw new Error('Outstand did not return an OAuth authorization URL.');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to initiate OAuth flow');
      setStartingOAuth(false);
    }
  };

  const handleManualImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importTargetAcc) return;
    setRunningImport(true);
    try {
      const res = await socialApi.importAccountPosts(importTargetAcc.id, {
        since: new Date(importSince + 'T00:00:00Z').toISOString(),
        limit: importLimit,
      });
      if (res.skippedReason) {
        alert(res.skippedReason);
        return;
      }
      const importId = res.job?.outstand_import_id || res.job?.id;
      if (!importId) {
        setImportTargetAcc(null);
        void loadOverview(true);
        return;
      }
      setImportRun({
        importId: String(importId),
        status: res.job?.status || 'queued',
        sync: 'waiting',
        imported: 0,
        skipped: 0,
        failed: 0,
        error: null,
        totals: null,
      });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Import request failed');
    } finally {
      setRunningImport(false);
    }
  };

  // Poll the running import until Outstand finishes and its posts are in the CRM, then refresh the view.
  const importRunId = importRun?.importId;
  const importRunDone = importRun?.sync === 'done' || Boolean(importRun?.timedOut);
  const importAccountId = importTargetAcc?.id;
  useEffect(() => {
    if (!importRunId || importRunDone || !importAccountId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const poll = async () => {
      try {
        const r = await socialApi.getImportJob(importAccountId, importRunId);
        if (cancelled) return;
        setImportRun((prev) =>
          prev && prev.importId === importRunId
            ? {
                ...prev,
                status: r.job.status,
                sync: r.sync,
                imported: Number(r.job.imported_count || 0),
                skipped: Number(r.job.skipped_count || 0),
                failed: Number(r.job.failed_count || 0),
                error: r.job.error || null,
                totals: r.totals,
              }
            : prev
        );
        if (r.sync === 'done') {
          void loadOverview(true);
          return;
        }
      } catch {
        // Keep polling; a single failed status read is not fatal.
      }
      if (cancelled) return;
      if (Date.now() - startedAt > 5 * 60 * 1000) {
        setImportRun((prev) => (prev ? { ...prev, timedOut: true } : prev));
        return;
      }
      timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [importRunId, importRunDone, importAccountId, loadOverview]);

  const closeImportDialog = () => {
    setImportTargetAcc(null);
    setImportRun(null);
  };

  const handleInspectPost = async (post: SocialPostMetric) => {
    setInspectPost(post);
    setLivePostStats(null);
    if (!post.outstand_post_id) return;
    setLoadingPostStats(true);
    try {
      const res = await socialApi.getPostAnalytics(post.outstand_post_id, post.platform === 'facebook');
      setLivePostStats(res.analytics);
    } catch {
      // Fallback to stored metrics
    } finally {
      setLoadingPostStats(false);
    }
  };

  const kpis = overview?.kpis;
  const cmp = overview?.periodComparison;
  const breakdown = overview?.publishedBreakdown;
  const allAccounts = useMemo(() => overview?.accounts || [], [overview?.accounts]);
  const platformBreakdown = useMemo(() => overview?.platformBreakdown || [], [overview?.platformBreakdown]);
  const accountBreakdown = useMemo(() => overview?.accountBreakdown || [], [overview?.accountBreakdown]);
  const formatPerformance = useMemo(() => overview?.formatPerformance || [], [overview?.formatPerformance]);
  const topPosts = useMemo(() => overview?.topPosts || [], [overview?.topPosts]);
  const topPostsByAccount = useMemo(() => overview?.topPostsByAccount || {}, [overview?.topPostsByAccount]);

  const distinctPlatforms = useMemo(() => {
    const counts = new Map<string, number>();
    for (const acc of allAccounts) {
      const p = (acc.platform || '').toLowerCase();
      counts.set(p, (counts.get(p) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [allAccounts]);

  const scopedDropdownAccounts = useMemo(() => {
    if (selectedPlatform === 'all') return allAccounts;
    return allAccounts.filter((a) => (a.platform || '').toLowerCase() === selectedPlatform);
  }, [allAccounts, selectedPlatform]);

  // Labels for the account dropdown, so the selected account shows its name and not its ID.
  const accountFilterItems = useMemo(
    () => [
      { value: 'all', label: t('social.allAccountsOnScope') },
      ...scopedDropdownAccounts.map((a) => ({
        value: a.outstand_account_id || a.id,
        label: `${a.account_name} (${a.platform})`,
      })),
    ],
    [scopedDropdownAccounts, t]
  );

  const accountNameById = useMemo(() => {
    const map = new Map<string, SocialAccount>();
    for (const acc of allAccounts) {
      if (acc.outstand_account_id) map.set(acc.outstand_account_id, acc);
      map.set(acc.account_id, acc);
    }
    return map;
  }, [allAccounts]);

  const monthlyProgress = overview?.monthlyProgress;

  const activeMoMSeries = useMemo(() => {
    return monthlyProgress?.combined || [];
  }, [monthlyProgress]);

  const splitPlatformKeys = useMemo(() => {
    const byPlat = monthlyProgress?.byPlatform || {};
    return Object.keys(byPlat);
  }, [monthlyProgress]);

  const maxMoMValue = useMemo(() => {
    const byPlatform = monthlyProgress?.byPlatform;
    if (momSplitByPlatform && splitPlatformKeys.length > 0 && byPlatform) {
      const vals: number[] = [];
      for (const pk of splitPlatformKeys) {
        for (const pt of byPlatform[pk] || []) {
          vals.push(getMoMPointValue(pt, momMetric));
        }
      }
      return Math.max(...vals, 1);
    }
    return Math.max(...activeMoMSeries.map((pt) => getMoMPointValue(pt, momMetric)), 1);
  }, [activeMoMSeries, momMetric, momSplitByPlatform, splitPlatformKeys, monthlyProgress]);

  const filteredPosts = useMemo(() => {
    const q = postsSearch.trim().toLowerCase();
    return (overview?.posts || []).filter((p) => {
      if (postsTypeFilter !== 'all' && p.post_type !== postsTypeFilter) return false;
      if (!q) return true;
      return (p.caption || '').toLowerCase().includes(q) || p.platform.toLowerCase().includes(q);
    });
  }, [overview?.posts, postsSearch, postsTypeFilter]);

  return (
    <div className="space-y-6">
      {/* Connected Accounts Strip (Multi-Account per Client: FB + IG + TT) */}
      <Card className="border border-border">
        <CardContent className="p-4 sm:p-5 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-sm flex items-center gap-2 text-foreground">
              <Globe className="size-4 text-[#1D61E7]" />
              {locale === 'ar' ? 'حسابات العميل المربوطة' : 'Connected Client Social Accounts'} ({allAccounts.length})
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {canManageAccounts && allAccounts.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  disabled={syncingHistory}
                  onClick={handleSyncHistory}
                >
                  {syncingHistory ? <Loader2 className="size-3.5 animate-spin" /> : <History className="size-3.5" />}
                  {syncingHistory ? t('social.syncingHistory') : t('social.sync2Months')}
                </Button>
              )}
              {canManageAccounts && allAccounts.length > 0 && (
                <ImportTodayButton busy={importToday.busy} onClick={() => void importToday.start({ clientId })} />
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                disabled={refreshing}
                onClick={() => loadOverview(true)}
              >
                <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                {t('social.syncMetrics')}
              </Button>
              {canManageAccounts && (
                <Button
                  size="sm"
                  className="h-8 text-xs gap-1.5 bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                  onClick={() => setConnectOpen(true)}
                >
                  <Plus className="size-3.5" />
                  {t('social.connectAccount')}
                </Button>
              )}
            </div>
          </div>

          <ImportTodayStatus state={importToday.state} onClose={importToday.reset} />

          {allAccounts.length === 0 ? (
            <div className="empty-state py-8 bg-muted/20 rounded-xl border border-dashed border-border">
              <Globe className="size-8 text-muted-foreground/30 mb-2" />
              <p className="text-xs text-muted-foreground max-w-md">
                {locale === 'ar'
                  ? 'لا توجد حسابات سوشيال مربوطة بهذا العميل بعد. اربط صفحات فيسبوك، إنستغرام، وتيك توك لنفس العميل لمتابعة إحصائيات كل منصة والإجمالي المجمع.'
                  : 'No social accounts linked yet. Connect Facebook, Instagram, and TikTok accounts for this client to track per-platform and combined stats.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {allAccounts.map((acc) => {
                const oid = acc.outstand_account_id || acc.id;
                const isSelectedAcc = selectedAccountId === oid;
                return (
                  <div
                    key={acc.id}
                    onClick={() => {
                      if (isSelectedAcc) {
                        setSelectedAccountId('all');
                      } else {
                        setSelectedPlatform((acc.platform || '').toLowerCase());
                        setSelectedAccountId(oid);
                      }
                    }}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                      isSelectedAcc
                        ? 'border-[#1D61E7] bg-[#1D61E7]/[0.04] shadow-xs'
                        : 'border-border bg-background hover:border-[#1D61E7]/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <SocialAvatar src={acc.avatar_url} name={acc.account_name || acc.username || acc.platform} />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate text-foreground">
                          {acc.account_name || acc.username}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          <PlatformBadge platform={acc.platform} />
                          {acc.token_status === 'expired' && (
                            <Badge variant="destructive" className="text-[10px] gap-0.5">
                              <AlertTriangle className="size-2.5" /> Expired
                            </Badge>
                          )}
                          {((acc.platform === 'instagram' && !acc.has_messaging_scope) ||
                            acc.platform === 'facebook') && (
                            <button
                              type="button"
                              disabled={startingOAuth}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleStartOAuth(acc.platform);
                              }}
                              className="text-[10px] text-[#1D61E7] hover:underline font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              {acc.platform === 'facebook'
                                ? (locale === 'ar' ? 'إعادة ربط ماسنجر' : 'Reconnect Messenger DMs')
                                : t('social.reconnectDms')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    {canManageAccounts && acc.platform !== 'x' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs px-2 text-muted-foreground hover:text-[#1D61E7]"
                        onClick={(e) => {
                          e.stopPropagation();
                          setImportTargetAcc(acc);
                        }}
                        title={t('social.importPosts')}
                      >
                        <Download className="size-3.5" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Multi-Platform Scope Switcher + Date Period Filter Bar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Level 1: Platform Pills (Combined vs FB vs IG vs TikTok...) */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => {
                setSelectedPlatform('all');
                setSelectedAccountId('all');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                selectedPlatform === 'all'
                  ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('social.allPlatformsCombined')} ({allAccounts.length})
            </button>
            {distinctPlatforms.map(([plat, count]) => (
              <button
                key={plat}
                type="button"
                onClick={() => {
                  setSelectedPlatform(plat);
                  setSelectedAccountId('all');
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-all cursor-pointer ${
                  selectedPlatform === plat
                    ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {plat} ({count})
              </button>
            ))}
          </div>

          {/* Level 2: Account Filter within selected Platform */}
          <Select value={selectedAccountId} onValueChange={(v) => setSelectedAccountId(v || 'all')} items={accountFilterItems}>
            <SelectTrigger className="w-56 h-8 text-xs bg-background">
              <SelectValue placeholder={t('social.allAccountsOnScope')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('social.allAccountsOnScope')}</SelectItem>
              {scopedDropdownAccounts.map((a) => (
                <SelectItem key={a.id} value={a.outstand_account_id || a.id}>
                  {a.account_name} ({a.platform})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Date Period Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1">
            {(
              [
                ['today', 'social.period.today'],
                ['7d', 'social.period.7d'],
                ['30d', 'social.period.30d'],
                ['60d', 'social.period.60d'],
                ['90d', 'social.period.90d'],
                ['this_month', 'social.period.thisMonth'],
                ['last_month', 'social.period.lastMonth'],
                ['custom', 'social.period.custom'],
              ] as [PeriodPreset, string][]
            ).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                  preset === key
                    ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t(labelKey)}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={customSince}
                onChange={(e) => setCustomSince(e.target.value)}
                className="h-8 w-36 text-xs bg-background"
              />
              <Input
                type="date"
                value={customUntil}
                onChange={(e) => setCustomUntil(e.target.value)}
                className="h-8 w-36 text-xs bg-background"
              />
            </div>
          )}
        </div>
      </div>

      {loading && !overview ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="size-7 animate-spin text-[#1D61E7]" />
        </div>
      ) : (
        <>
          {/* Primary Growth & Reach KPIs with Previous-Period Deltas */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t('social.primaryKpis')}
              </h5>
              <span className="text-[11px] text-muted-foreground">
                {selectedPlatform === 'all' && selectedAccountId === 'all'
                  ? t('social.combinedTotal')
                  : selectedAccountId !== 'all'
                    ? accountNameById.get(selectedAccountId)?.account_name
                    : selectedPlatform.toUpperCase()}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: t('social.followers'),
                  value: kpis?.followers_count ?? 0,
                  delta: cmp?.followers_pct,
                  sub: kpis?.net_follower_change ? `+${kpis.net_follower_change} net` : undefined,
                  icon: Users,
                },
                {
                  label: t('social.views'),
                  value: kpis?.views ?? 0,
                  delta: cmp?.views_pct,
                  icon: Eye,
                },
                {
                  label: t('social.reach'),
                  value: kpis?.reach ?? 0,
                  delta: cmp?.reach_pct,
                  icon: TrendingUp,
                },
                {
                  label: t('social.engagements'),
                  value: kpis?.total_interactions ?? 0,
                  delta: cmp?.interactions_pct,
                  sub: kpis?.engagement_rate ? `${kpis.engagement_rate}% ER` : undefined,
                  icon: Heart,
                },
              ].map((stat, idx) => {
                const Icon = stat.icon;
                return (
                  <Card key={idx} className="border border-border hover:shadow-md transition-all">
                    <CardContent className="p-4 sm:p-5 flex flex-col justify-between gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          {stat.label}
                        </span>
                        <div className="size-8 rounded-lg bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center shrink-0">
                          <Icon className="size-4" />
                        </div>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-2xl font-extrabold tabular-nums text-foreground">
                          {stat.value.toLocaleString()}
                        </span>
                        <DeltaBadge pct={stat.delta} />
                      </div>
                      {(stat.sub || stat.delta !== null && stat.delta !== undefined) && (
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>{stat.sub || t('social.vsPrevPeriod')}</span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Secondary Engagement Signals */}
          <div className="space-y-3">
            <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t('social.engagementBreakdown')}
            </h5>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: t('social.likes'), value: kpis?.likes ?? 0, delta: cmp?.likes_pct, icon: Heart },
                { label: t('social.comments'), value: kpis?.comments ?? 0, delta: cmp?.comments_pct, icon: MessageCircle },
                { label: t('social.shares'), value: kpis?.shares ?? 0, delta: cmp?.shares_pct, icon: Share2 },
                { label: t('social.saves'), value: kpis?.saves ?? 0, delta: cmp?.saves_pct, icon: Bookmark },
                { label: t('social.dmsReceived'), value: kpis?.messages_received ?? 0, icon: MessageCircle },
                { label: 'Story Views (IG)', value: kpis?.story_views ?? 0, icon: Clock },
              ].map((stat, idx) => {
                const Icon = stat.icon;
                return (
                  <Card key={idx} className="border border-border">
                    <CardContent className="p-3.5">
                      <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                        <span className="truncate">{stat.label}</span>
                        <Icon className="size-3.5 shrink-0 text-muted-foreground/70" />
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-1.5">
                        <span className="text-lg font-extrabold tabular-nums text-foreground">
                          {stat.value.toLocaleString()}
                        </span>
                        <DeltaBadge pct={stat.delta} />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* COMBINED VS PER-PLATFORM & PER-ACCOUNT COMPARISON */}
          {(platformBreakdown.length > 0 || accountBreakdown.length > 0) && (
            <Card className="border border-border overflow-hidden">
              <CardContent className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                    <Layers className="size-4 text-[#1D61E7]" />
                    {t('social.channelComparisonTitle')}
                  </h4>
                  <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setChannelViewMode('platform')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        channelViewMode === 'platform'
                          ? 'bg-background text-[#1D61E7] shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('social.colPlatforms')} ({platformBreakdown.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setChannelViewMode('account')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        channelViewMode === 'account'
                          ? 'bg-background text-[#1D61E7] shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {locale === 'ar' ? 'حسب الحساب' : 'Per Account'} ({accountBreakdown.length})
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-border overflow-hidden">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                          {channelViewMode === 'platform' ? t('social.colPlatforms') : 'Account'}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colFollowers')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colViews')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colReach')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colEngagements')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.engagementRate')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.shareOfViews')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colOutput')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {/* Combined Total Row */}
                      <TableRow className="bg-[#1D61E7]/[0.04] hover:bg-[#1D61E7]/[0.06] font-bold">
                        <TableCell className="text-start font-bold text-xs text-[#1D61E7]">
                          {t('social.combinedTotal')}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {(kpis?.followers_count ?? 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <span>{(kpis?.views ?? 0).toLocaleString()}</span>
                            <DeltaBadge pct={cmp?.views_pct} />
                          </div>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <span>{(kpis?.reach ?? 0).toLocaleString()}</span>
                            <DeltaBadge pct={cmp?.reach_pct} />
                          </div>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <span>{(kpis?.total_interactions ?? 0).toLocaleString()}</span>
                            <DeltaBadge pct={cmp?.interactions_pct} />
                          </div>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {(kpis?.engagement_rate ?? 0).toFixed(2)}%
                        </TableCell>
                        <TableCell className="text-end tabular-nums">100%</TableCell>
                        <TableCell className="text-end tabular-nums text-xs">
                          {breakdown?.posts ?? 0}P · {breakdown?.reels ?? 0}R · {breakdown?.stories ?? 0}S
                        </TableCell>
                      </TableRow>

                      {(channelViewMode === 'platform' ? platformBreakdown : accountBreakdown).map((row, idx) => (
                        <TableRow key={row.outstand_account_id || `${row.platform}-${idx}`}>
                          <TableCell className="text-start">
                            {channelViewMode === 'platform' ? (
                              <div className="flex items-center gap-2">
                                <PlatformBadge platform={row.platform} />
                                {row.account_count && row.account_count > 1 && (
                                  <span className="text-[11px] text-muted-foreground">
                                    ({row.account_count} accounts)
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2.5">
                                <SocialAvatar src={row.avatar_url} name={row.account_name || row.platform} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-xs truncate max-w-[160px]">
                                    {row.account_name}
                                  </div>
                                  <PlatformBadge platform={row.platform} className="mt-0.5" />
                                </div>
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-end tabular-nums font-medium">
                            {row.followers_count.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span className="font-semibold">{row.views.toLocaleString()}</span>
                              <DeltaBadge pct={row.deltas?.views_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{row.reach.toLocaleString()}</span>
                              <DeltaBadge pct={row.deltas?.reach_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{row.total_interactions.toLocaleString()}</span>
                              <DeltaBadge pct={row.deltas?.interactions_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums font-medium">
                            {row.engagement_rate.toFixed(2)}%
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-2 justify-end">
                              <div className="w-12 h-1.5 bg-muted rounded-full overflow-hidden hidden sm:block">
                                <div
                                  className="h-full bg-[#1D61E7] rounded-full"
                                  style={{ width: `${row.share_of_views_pct}%` }}
                                />
                              </div>
                              <span className="text-xs font-medium">{row.share_of_views_pct}%</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums text-xs text-muted-foreground">
                            {row.posts_count}P · {row.reels_count}R · {row.stories_count}S
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* MONTH-TO-MONTH PROGRESS CHART & SCORECARD */}
          {activeMoMSeries.length > 0 && (
            <Card className="border border-border overflow-hidden">
              <CardContent className="p-4 sm:p-5 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                      <BarChart3 className="size-4 text-[#1D61E7]" />
                      {t('social.momProgressTitle')}
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {momSplitByPlatform && splitPlatformKeys.length > 1
                        ? t('social.momSplitPlatform')
                        : t('social.momCombined')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Months Window */}
                    <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
                      <button
                        type="button"
                        onClick={() => setMomMonths(6)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          momMonths === 6 ? 'bg-background text-[#1D61E7] shadow-xs' : 'text-muted-foreground'
                        }`}
                      >
                        {t('social.months6')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMomMonths(12)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          momMonths === 12 ? 'bg-background text-[#1D61E7] shadow-xs' : 'text-muted-foreground'
                        }`}
                      >
                        {t('social.months12')}
                      </button>
                    </div>

                    {/* Combined vs Platform Split */}
                    {splitPlatformKeys.length > 1 && (
                      <Button
                        size="sm"
                        variant={momSplitByPlatform ? 'default' : 'outline'}
                        className={`h-7 text-[11px] ${momSplitByPlatform ? 'bg-[#1D61E7] text-white hover:bg-[#1553c7]' : ''}`}
                        onClick={() => setMomSplitByPlatform((v) => !v)}
                      >
                        {t('social.momSplitPlatform')}
                      </Button>
                    )}

                    {/* MoM Metric Picker */}
                    <Select value={momMetric} onValueChange={(v) => v && setMomMetric(v as MoMMetricKey)}>
                      <SelectTrigger className="w-40 h-7 text-[11px] bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="views">{t('social.views')}</SelectItem>
                        <SelectItem value="reach">{t('social.reach')}</SelectItem>
                        <SelectItem value="total_interactions">{t('social.engagements')}</SelectItem>
                        <SelectItem value="followers_count">{t('social.followers')}</SelectItem>
                        <SelectItem value="output_total">{t('social.colOutput')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Bar Chart Canvas */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    {momSplitByPlatform && splitPlatformKeys.length > 1 ? (
                      <div className="flex flex-wrap items-center gap-3">
                        {splitPlatformKeys.map((pk) => (
                          <span key={pk} className="inline-flex items-center gap-1.5 capitalize font-medium">
                            <span
                              className="size-2.5 rounded-xs inline-block"
                              style={{ backgroundColor: PLATFORM_BAR_COLORS[pk] || '#64748B' }}
                            />
                            {pk}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="font-medium text-foreground">{t('social.combinedTotal')}</span>
                    )}
                    <span className="font-mono tabular-nums">Max: {maxMoMValue.toLocaleString()}</span>
                  </div>

                  <div className="grid gap-3 items-end h-44 pt-4 pb-1 border-b border-border/60" style={{ gridTemplateColumns: `repeat(${activeMoMSeries.length}, minmax(0, 1fr))` }}>
                    {activeMoMSeries.map((pt) => {
                      const showSplit = momSplitByPlatform && splitPlatformKeys.length > 1 && overview?.monthlyProgress?.byPlatform;
                      const val = getMoMPointValue(pt, momMetric);
                      const pctHeight = Math.max(Math.round((val / maxMoMValue) * 100), val > 0 ? 6 : 2);
                      const momBadge =
                        momMetric === 'reach'
                          ? pt.mom.reach_pct
                          : momMetric === 'total_interactions'
                            ? pt.mom.interactions_pct
                            : momMetric === 'followers_count'
                              ? pt.mom.followers_pct
                              : momMetric === 'output_total'
                                ? pt.mom.output_pct
                                : pt.mom.views_pct;

                      return (
                        <div key={pt.month_key} className="h-full flex flex-col justify-end items-center gap-1.5 min-w-0">
                          <div className="h-5 flex items-center justify-center">
                            <DeltaBadge pct={momBadge} className="text-[9px] px-1" />
                          </div>
                          <div className="flex-1 w-full flex items-end justify-center gap-1 px-1">
                            {showSplit ? (
                              splitPlatformKeys.map((pk) => {
                                const pSeries = overview?.monthlyProgress?.byPlatform?.[pk] || [];
                                const match = pSeries.find((m) => m.month_key === pt.month_key);
                                const pVal = match ? getMoMPointValue(match, momMetric) : 0;
                                const pHeight = Math.max(Math.round((pVal / maxMoMValue) * 100), pVal > 0 ? 6 : 2);
                                return (
                                  <div
                                    key={pk}
                                    className="flex-1 max-w-[18px] rounded-t-sm transition-all opacity-90 hover:opacity-100"
                                    style={{
                                      height: `${pHeight}%`,
                                      backgroundColor: PLATFORM_BAR_COLORS[pk] || '#64748B',
                                    }}
                                    title={`${pt.month_key} · ${pk}: ${pVal.toLocaleString()}`}
                                  />
                                );
                              })
                            ) : (
                              <div
                                className="w-full max-w-[34px] rounded-t-md bg-[#1D61E7]/85 hover:bg-[#1D61E7] transition-all"
                                style={{ height: `${pctHeight}%` }}
                                title={`${pt.month_key}: ${val.toLocaleString()}`}
                              />
                            )}
                          </div>
                          <span className="text-[11px] font-semibold text-muted-foreground tabular-nums truncate">
                            {pt.month_key}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Month-to-Month Scorecard Table */}
                <div className="rounded-xl border border-border overflow-hidden">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colMonth')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colFollowers')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colViews')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colReach')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colEngagements')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.engagementRate')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.colOutput')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...activeMoMSeries].reverse().map((m) => (
                        <TableRow key={m.month_key}>
                          <TableCell className="font-mono font-bold text-xs text-start">{m.month_key}</TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{m.followers_count.toLocaleString()}</span>
                              <DeltaBadge pct={m.mom.followers_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span className="font-semibold">{m.views.toLocaleString()}</span>
                              <DeltaBadge pct={m.mom.views_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{m.reach.toLocaleString()}</span>
                              <DeltaBadge pct={m.mom.reach_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{m.total_interactions.toLocaleString()}</span>
                              <DeltaBadge pct={m.mom.interactions_pct} />
                            </div>
                          </TableCell>
                          <TableCell className="text-end tabular-nums font-medium">
                            {m.engagement_rate.toFixed(2)}%
                          </TableCell>
                          <TableCell className="text-end tabular-nums text-xs text-muted-foreground">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>{m.posts_count + m.carousels_count + m.videos_count}P · {m.reels_count}R · {m.stories_count}S</span>
                              <DeltaBadge pct={m.mom.output_pct} />
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Published Content Breakdown + Format Effectiveness Benchmarks */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="border border-border">
              <CardContent className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-sm flex items-center gap-2 text-foreground">
                    <Layers className="size-4 text-[#1D61E7]" />
                    {t('social.publishedBreakdown')} ({breakdown?.total ?? 0})
                  </h4>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: t('social.postsCount'), count: breakdown?.posts ?? 0, icon: ImageIcon, color: 'text-[#1D61E7]' },
                    { label: t('social.reelsCount'), count: breakdown?.reels ?? 0, icon: Film, color: 'text-pink-600' },
                    { label: t('social.storiesCount'), count: breakdown?.stories ?? 0, icon: Clock, color: 'text-amber-600' },
                    { label: t('social.carouselsCount'), count: breakdown?.carousels ?? 0, icon: Layers, color: 'text-violet-600' },
                    { label: 'Videos', count: breakdown?.videos ?? 0, icon: Film, color: 'text-emerald-600' },
                  ].map((b, i) => {
                    const Icon = b.icon;
                    return (
                      <div key={i} className="p-3 rounded-xl bg-muted/30 border border-border flex items-center justify-between">
                        <div>
                          <div className="text-xs font-medium text-muted-foreground">{b.label}</div>
                          <div className="text-2xl font-extrabold tabular-nums mt-0.5">{b.count}</div>
                        </div>
                        <Icon className={`size-5 ${b.color}`} />
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">{t('social.storyLimitationNote')}</p>
              </CardContent>
            </Card>

            <Card className="border border-border">
              <CardContent className="p-4 sm:p-5 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-2 text-foreground">
                  <Sparkles className="size-4 text-amber-500" />
                  {t('social.formatBenchmarksTitle')}
                </h4>
                {formatPerformance.length === 0 ? (
                  <div className="empty-state py-8">
                    <p className="text-xs text-muted-foreground">No post metrics available yet for format benchmarking.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {formatPerformance.map((fmt, idx) => {
                      const topAvgViews = Math.max(formatPerformance[0]?.avg_views || 0, 1);
                      const barWidth = Math.max(Math.round((fmt.avg_views / topAvgViews) * 100), fmt.avg_views > 0 ? 8 : 2);
                      return (
                        <div key={fmt.post_type} className="p-3 rounded-xl bg-muted/25 border border-border space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="uppercase text-[10px] font-bold">
                                {fmt.post_type}
                              </Badge>
                              <span className="text-muted-foreground">({fmt.count})</span>
                              {idx === 0 && fmt.avg_views > 0 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                  Best Format
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 tabular-nums">
                              <span>
                                <strong>{fmt.avg_views.toLocaleString()}</strong>{' '}
                                <span className="text-muted-foreground">{t('social.avgViewsPerPost')}</span>
                              </span>
                              <span className="text-[#1D61E7] font-bold">
                                {fmt.avg_engagement_rate.toFixed(2)}% {t('social.avgEr')}
                              </span>
                            </div>
                          </div>
                          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-[#1D61E7] rounded-full" style={{ width: `${barWidth}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* TOP PERFORMING POSTS & REELS (COMBINED + PER ACCOUNT) */}
          <Card className="border border-border overflow-hidden">
            <CardContent className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <Trophy className="size-4 text-amber-500" />
                  {t('social.topWinnersTitle')}
                </h4>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setTopViewMode('combined')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        topViewMode === 'combined'
                          ? 'bg-background text-[#1D61E7] shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('social.topCombined')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTopViewMode('per_account')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        topViewMode === 'per_account'
                          ? 'bg-background text-[#1D61E7] shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('social.topByAccount')}
                    </button>
                  </div>

                  <Select value={topRankBy} onValueChange={(v) => v && setTopRankBy(v as TopRankKey)}>
                    <SelectTrigger className="w-44 h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="views">{t('social.rankByViews')}</SelectItem>
                      <SelectItem value="reach">{t('social.rankByReach')}</SelectItem>
                      <SelectItem value="engagements">{t('social.rankByEngagements')}</SelectItem>
                      <SelectItem value="engagement_rate">{t('social.rankByEr')}</SelectItem>
                      <SelectItem value="shares_saves">{t('social.rankBySharesSaves')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {topPosts.length === 0 ? (
                <div className="empty-state py-10">
                  <Trophy className="size-8 text-muted-foreground/30 mb-2" />
                  <p className="text-xs text-muted-foreground">No published post winners available in this range yet.</p>
                </div>
              ) : topViewMode === 'combined' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {topPosts.map((post, idx) => {
                    const accInfo = accountNameById.get(post.account_id);
                    const er = post.computed_engagement_rate ?? 0;
                    return (
                      <div
                        key={post.id}
                        className="p-3.5 rounded-xl border border-border bg-background hover:border-[#1D61E7]/40 transition-colors flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center justify-center size-6 rounded-full bg-[#1D61E7]/10 text-[#1D61E7] text-xs font-extrabold tabular-nums">
                                #{idx + 1}
                              </span>
                              <PlatformBadge platform={post.platform} />
                              <Badge variant="outline" className="text-[10px] uppercase">{post.post_type}</Badge>
                            </div>
                            <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                              {new Date(post.posted_at).toLocaleDateString()}
                            </span>
                          </div>
                          {accInfo && (
                            <div className="text-[11px] font-semibold text-muted-foreground truncate">
                              {accInfo.account_name}
                            </div>
                          )}
                          <p className="text-xs font-medium text-foreground line-clamp-2 min-h-[32px]">
                            {post.caption || '(No caption)'}
                          </p>
                        </div>

                        <div className="space-y-2.5 pt-2 border-t border-border/60">
                          <div className="grid grid-cols-4 gap-1.5 text-center">
                            <div className="p-1.5 rounded-lg bg-muted/40">
                              <div className="text-[10px] text-muted-foreground">{t('social.views')}</div>
                              <div className="text-xs font-bold tabular-nums">{post.views_count.toLocaleString()}</div>
                            </div>
                            <div className="p-1.5 rounded-lg bg-muted/40">
                              <div className="text-[10px] text-muted-foreground">{t('social.reach')}</div>
                              <div className="text-xs font-bold tabular-nums">{fmtMetric(post.reach)}</div>
                            </div>
                            <div className="p-1.5 rounded-lg bg-muted/40">
                              <div className="text-[10px] text-muted-foreground">ER%</div>
                              <div className="text-xs font-bold tabular-nums text-[#1D61E7]">{er.toFixed(1)}%</div>
                            </div>
                            <div className="p-1.5 rounded-lg bg-muted/40">
                              <div className="text-[10px] text-muted-foreground">{t('social.likes')}</div>
                              <div className="text-xs font-bold tabular-nums">{post.like_count.toLocaleString()}</div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                            <span>
                              {post.comments_count} cmt · {fmtMetric(post.shares_count)} sh · {fmtMetric(post.saves_count)} sav
                            </span>
                            <div className="flex items-center gap-1">
                              {post.outstand_post_id && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-2 text-[11px] text-[#1D61E7]"
                                  onClick={() => handleInspectPost(post)}
                                >
                                  Analytics
                                </Button>
                              )}
                              {post.permalink && (
                                <a href={post.permalink} target="_blank" rel="noreferrer" className="text-[#1D61E7] p-1">
                                  <ExternalLink className="size-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">
                  {Object.entries(topPostsByAccount).map(([accId, winners]) => {
                    const accInfo = accountNameById.get(accId);
                    return (
                      <div key={accId} className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
                        <div className="flex items-center gap-2.5">
                          <SocialAvatar
                            src={accInfo?.avatar_url}
                            name={accInfo?.account_name || accId}
                            size="sm"
                          />
                          <span className="font-bold text-xs text-foreground">
                            {accInfo?.account_name || accId}
                          </span>
                          {accInfo && <PlatformBadge platform={accInfo.platform} />}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {winners.map((post, idx) => (
                            <div key={post.id} className="p-3 rounded-lg border border-border bg-background space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-[#1D61E7]">#{idx + 1}</span>
                                <Badge variant="outline" className="text-[10px] uppercase">{post.post_type}</Badge>
                              </div>
                              <p className="text-xs font-medium line-clamp-2 min-h-[32px]">
                                {post.caption || '(No caption)'}
                              </p>
                              <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums pt-1 border-t border-border/50">
                                <span>{post.views_count.toLocaleString()} views</span>
                                <span className="text-[#1D61E7]">{(post.computed_engagement_rate ?? 0).toFixed(1)}% ER</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Audience Demographics */}
          <Card className="border border-border">
            <CardContent className="p-4 sm:p-5 space-y-3">
              <h4 className="font-bold text-sm flex items-center gap-2 text-foreground">
                <Users className="size-4 text-emerald-600" />
                {t('social.demographics')}
              </h4>
              {Object.keys(overview?.demographics || {}).length === 0 ? (
                <div className="empty-state py-10">
                  <p className="text-xs text-muted-foreground max-w-xs">
                    {t('social.demographicsHint')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1 text-xs">
                  {Object.entries((overview?.demographics || {}) as Record<string, Record<string, unknown>>).map(([accId, demo]) => {
                    const bars = extractDemographicBars(demo);
                    const maxVal = Math.max(...bars.map((b) => b.value), 1);
                    return (
                      <div key={accId} className="p-3 rounded-xl bg-muted/25 border border-border space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{String(demo.accountName || '')}</span>
                          {typeof demo.platform === 'string' && <PlatformBadge platform={demo.platform} />}
                        </div>
                        {bars.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">{t('social.demographicsHint')}</p>
                        ) : (
                          <div className="space-y-1.5">
                            {bars.map((b, bIdx) => {
                              const pct = Math.min(
                                100,
                                Math.round(b.percentage != null ? b.percentage : (b.value / maxVal) * 100)
                              );
                              return (
                                <div key={`${accId}-${b.key}-${bIdx}`} className="space-y-0.5">
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="truncate font-medium flex items-center gap-1.5 min-w-0">
                                      {b.breakdown && b.breakdown !== 'general' && (
                                        <span className="text-[9px] uppercase tracking-wider px-1 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                                          {b.breakdown}
                                        </span>
                                      )}
                                      <span className="truncate">{b.label}</span>
                                    </span>
                                    <span className="tabular-nums text-muted-foreground font-semibold shrink-0">
                                      {b.value.toLocaleString()}
                                      {b.percentage != null ? ` (${b.percentage}%)` : ''}
                                    </span>
                                  </div>
                                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                                    <div className="h-full bg-[#1D61E7] rounded-full" style={{ width: `${pct}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* All Published & Imported Posts Leaderboard Table */}
          <Card className="border border-border overflow-hidden">
            <CardContent className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h4 className="font-bold text-sm text-foreground">
                  {t('social.topPosts')} ({filteredPosts.length})
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-52">
                    <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={postsSearch}
                      onChange={(e) => setPostsSearch(e.target.value)}
                      placeholder={t('social.searchPlaceholder')}
                      className="h-8 ps-8 text-xs bg-background"
                    />
                  </div>
                  <Select value={postsTypeFilter} onValueChange={(v) => setPostsTypeFilter(v || 'all')}>
                    <SelectTrigger className="w-32 h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('common.all')}</SelectItem>
                      <SelectItem value="post">Post</SelectItem>
                      <SelectItem value="reel">Reel</SelectItem>
                      <SelectItem value="carousel">Carousel</SelectItem>
                      <SelectItem value="video">Video</SelectItem>
                      <SelectItem value="story">Story</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {filteredPosts.length === 0 ? (
                <div className="empty-state py-10">
                  <p className="text-sm text-muted-foreground max-w-md">
                    No posts found in this period yet. Run Import History or schedule new posts from Content Hub.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-border overflow-hidden">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                          {t('social.postsCount')}
                        </TableHead>
                        <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                          Type
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.views')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.reach')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          ER%
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.likes')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.comments')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          {t('social.shares')}
                        </TableHead>
                        <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredPosts.slice(0, 50).map((post) => {
                        const accInfo = accountNameById.get(post.account_id);
                        return (
                          <TableRow key={post.id}>
                            <TableCell className="max-w-[260px] text-start">
                              <div className="truncate font-semibold text-xs text-foreground">
                                {post.caption || '(No caption)'}
                              </div>
                              <div className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1.5">
                                <span className="tabular-nums">{new Date(post.posted_at).toLocaleDateString()}</span>
                                <span>·</span>
                                <span className="capitalize">{accInfo?.account_name || post.platform}</span>
                                {post.source === 'imported' && (
                                  <>
                                    <span>·</span>
                                    <span>{isAr ? 'مستورد' : 'Imported'}</span>
                                  </>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-start">
                              <Badge variant="outline" className="text-[10px] uppercase font-semibold">
                                {post.post_type}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-end font-bold tabular-nums">
                              {post.views_count.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums text-muted-foreground">
                              {fmtMetric(post.reach)}
                            </TableCell>
                            <TableCell className="text-end tabular-nums font-semibold text-[#1D61E7]">
                              {(post.computed_engagement_rate ?? 0).toFixed(2)}%
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              {post.like_count.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              {post.comments_count.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              {fmtMetric(post.shares_count)}
                            </TableCell>
                            <TableCell className="text-end">
                              <div className="flex justify-end items-center gap-1">
                                {post.outstand_post_id && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs text-[#1D61E7] hover:bg-[#1D61E7]/10"
                                    onClick={() => handleInspectPost(post)}
                                  >
                                    Analytics
                                  </Button>
                                )}
                                {post.permalink && (
                                  <a
                                    href={post.permalink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center p-1.5 text-[#1D61E7] hover:underline"
                                  >
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* Connect OAuth Account Dialog */}
      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('social.connectAccount')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Select value={connectNetwork} onValueChange={(v) => v && setConnectNetwork(v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {connectOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              For Facebook &amp; LinkedIn multi-page accounts, you will be able to select only the Page belonging to this CRM client. You can repeat this per platform (FB, IG, TikTok, etc.).
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConnectOpen(false)}>{t('common.cancel')}</Button>
            <Button
              disabled={startingOAuth}
              onClick={() => handleStartOAuth(connectNetwork)}
              className="bg-[#1D61E7] hover:bg-[#1553c7] text-white"
            >
              {startingOAuth && <Loader2 className="size-4 animate-spin me-1.5" />}
              Continue to OAuth
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Historical Post Import Modal */}
      <Dialog open={Boolean(importTargetAcc)} onOpenChange={(o) => !o && closeImportDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('social.importPosts')} — {importTargetAcc?.account_name}</DialogTitle>
          </DialogHeader>
          {!importRun ? (
            <form onSubmit={handleManualImport} className="space-y-3">
              <div className="text-xs bg-muted/40 border border-border rounded-lg p-3 space-y-1.5 text-muted-foreground">
                <p>
                  {isAr
                    ? 'يجلب أحدث المنشورات المنشورة منذ التاريخ المحدد، حتى الحد الأقصى. المنشورات الموجودة بالفعل في النظام يتم تخطيها ولا تُحتسب. كل منشور جديد يستهلك وحدة منشور واحدة من Outstand. الستوري لا يتم استيراده.'
                    : 'Brings in the newest posts published since the date, up to the max. Posts already in the CRM are skipped and not billed. Each new post uses 1 Outstand post unit. Stories are not imported.'}
                </p>
                {importTargetAcc?.platform === 'facebook' && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {isAr
                      ? 'في فيسبوك يصل كل ريلز مرتين (كمنشور وكفيديو). النظام يخفي النسخة الإضافية، لكن النسختين تُحتسبان من الحد الأقصى ومن الاستهلاك.'
                      : 'On Facebook, each Reel arrives twice (as a post and as a video). The CRM hides the extra copy, but both copies count toward the max and toward billing.'}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold">{isAr ? 'من تاريخ' : 'From date'}</label>
                  <Input type="date" value={importSince} onChange={(e) => setImportSince(e.target.value)} required className="mt-1" />
                </div>
                <div>
                  <label className="text-xs font-semibold">{isAr ? 'الحد الأقصى للمنشورات' : 'Max posts'}</label>
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    value={importLimit}
                    onChange={(e) => setImportLimit(Number(e.target.value) || 50)}
                    className="mt-1"
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeImportDialog}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={runningImport} className="bg-[#1D61E7] hover:bg-[#1553c7] text-white">
                  {runningImport && <Loader2 className="size-4 animate-spin me-1.5" />}
                  {isAr ? 'بدء الاستيراد' : 'Start import'}
                </Button>
              </DialogFooter>
            </form>
          ) : importRun.sync !== 'done' && !importRun.timedOut ? (
            <div className="space-y-3 py-2 text-sm" aria-live="polite">
              <div className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin text-[#1D61E7]" />
                <span>
                  {importRun.sync === 'running'
                    ? isAr
                      ? 'تم الاستيراد. جاري إضافة المنشورات وإحصائياتها إلى النظام…'
                      : 'Import finished. Adding the posts and their stats to the CRM…'
                    : isAr
                      ? 'Outstand يستورد المنشورات…'
                      : 'Outstand is importing the posts…'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {isAr
                  ? 'يستغرق هذا عادةً أقل من دقيقة. يمكنك إغلاق النافذة وسيكتمل الاستيراد في الخلفية.'
                  : 'This usually takes under a minute. You can close this window; the import keeps going in the background.'}
              </p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeImportDialog}>
                  {isAr ? 'إغلاق' : 'Close'}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-3 py-1 text-sm">
              {importRun.timedOut ? (
                <p className="text-amber-700 dark:text-amber-300 text-xs">
                  {isAr
                    ? 'الاستيراد يستغرق وقتاً أطول من المعتاد. سيكتمل في الخلفية وستظهر المنشورات بعد التحديث.'
                    : 'The import is taking longer than usual. It will finish in the background and the posts will show up after a refresh.'}
                </p>
              ) : importRun.status === 'failed' ? (
                <p className="text-destructive text-xs">
                  {isAr ? 'فشل الاستيراد: ' : 'The import failed: '}
                  {importRun.error || (isAr ? 'سبب غير معروف' : 'unknown reason')}
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-border p-2">
                      <div className="text-lg font-bold tabular-nums">{importRun.imported}</div>
                      <div className="text-[11px] text-muted-foreground">{isAr ? 'منشورات جديدة' : 'New posts'}</div>
                    </div>
                    <div className="rounded-lg border border-border p-2">
                      <div className="text-lg font-bold tabular-nums">{importRun.skipped}</div>
                      <div className="text-[11px] text-muted-foreground">{isAr ? 'موجودة بالفعل' : 'Already in CRM'}</div>
                    </div>
                    <div className="rounded-lg border border-border p-2">
                      <div className="text-lg font-bold tabular-nums">{importRun.failed}</div>
                      <div className="text-[11px] text-muted-foreground">{isAr ? 'فشلت' : 'Failed'}</div>
                    </div>
                  </div>
                  {importRun.status === 'partial' && importRun.error && (
                    <p className="text-amber-700 dark:text-amber-300 text-xs">{importRun.error}</p>
                  )}
                  <div className="text-xs text-muted-foreground space-y-1">
                    {importRun.imported === 0 && importRun.skipped > 0 && (
                      <p>
                        {isAr
                          ? 'كل المنشورات في هذه الفترة موجودة بالفعل. لجلب منشورات أقدم، اختر تاريخاً أقدم.'
                          : 'Every post in this period is already in the CRM. To bring in older posts, pick an earlier date.'}
                      </p>
                    )}
                    {importRun.totals && (
                      <p>
                        {isAr
                          ? `هذا الحساب لديه الآن ${importRun.totals.posts} منشوراً في النظام.`
                          : `This account now has ${importRun.totals.posts} posts in the CRM.`}
                        {importRun.totals.hiddenReelCopies > 0 &&
                          (isAr
                            ? ` تم إخفاء ${importRun.totals.hiddenReelCopies} نسخة مكررة من الريلز.`
                            : ` ${importRun.totals.hiddenReelCopies} duplicate Reel copies are hidden.`)}
                      </p>
                    )}
                    <p>
                      {isAr
                        ? `استهلك هذا الاستيراد ${importRun.imported} وحدة منشور من Outstand.`
                        : `This import used ${importRun.imported} Outstand post ${importRun.imported === 1 ? 'unit' : 'units'}.`}
                    </p>
                  </div>
                </>
              )}
              <DialogFooter>
                <Button type="button" onClick={closeImportDialog} className="bg-[#1D61E7] hover:bg-[#1553c7] text-white">
                  {isAr ? 'تم' : 'Done'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Single Post Detailed & Video Retention Modal */}
      <Dialog open={Boolean(inspectPost)} onOpenChange={(o) => !o && setInspectPost(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Post &amp; Reel Analytics</DialogTitle>
          </DialogHeader>
          {inspectPost && (
            <div className="space-y-4 text-xs">
              <p className="text-sm font-medium text-foreground leading-relaxed">
                {inspectPost.caption || '(No caption)'}
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  ['Views', inspectPost.views_count.toLocaleString()],
                  ['Reach', fmtMetric(inspectPost.reach)],
                  ['Likes', inspectPost.like_count.toLocaleString()],
                  ['Comments', inspectPost.comments_count.toLocaleString()],
                  ['Shares', fmtMetric(inspectPost.shares_count)],
                  ['Saves', fmtMetric(inspectPost.saves_count)],
                  ['Total Plays', inspectPost.total_plays?.toLocaleString() ?? '—'],
                  ['Replays', inspectPost.replays?.toLocaleString() ?? '—'],
                  [
                    'Engagement Rate',
                    inspectPost.computed_engagement_rate !== undefined
                      ? `${inspectPost.computed_engagement_rate.toFixed(2)}%`
                      : inspectPost.engagement_rate !== null && inspectPost.engagement_rate !== undefined
                        ? `${Number(inspectPost.engagement_rate).toFixed(2)}%`
                        : '—',
                  ],
                ].map(([label, val]) => (
                  <div key={String(label)} className="p-2.5 rounded-xl bg-muted/40 border border-border">
                    <div className="text-[11px] text-muted-foreground">{label}</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5 text-foreground">{val}</div>
                  </div>
                ))}
              </div>
              {loadingPostStats ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-[#1D61E7]" /> Refreshing live post analytics...
                </div>
              ) : livePostStats ? (
                <details className="rounded-xl border border-border bg-muted/20 p-3">
                  <summary className="cursor-pointer font-semibold text-muted-foreground">
                    View Raw Provider Payload
                  </summary>
                  <pre className="mt-2 max-h-48 overflow-auto text-[10px] text-muted-foreground">
                    {JSON.stringify(livePostStats, null, 2)}
                  </pre>
                </details>
              ) : null}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
