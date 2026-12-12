'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess } from '@/lib/featureAccess';
import { contentsApi, tasksApi, socialApi, clientMeetingsApi } from '@/lib/api';
import { formatCairoDateTime, isDateOverdue } from '@/lib/dateUtils';
import {
  Client,
  ClientMeeting,
  ClientReport,
  ContentItem,
  SocialAnalyticsOverview,
  Task,
} from '@/types';
import { SocialAvatar, PlatformBadge, DeltaBadge } from '@/components/social/SocialPlatformUi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ClientKpiTargetsCard from '@/components/closed-client/ClientKpiTargetsCard';
import ClientWorkflowCard from '@/components/closed-client/ClientWorkflowCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Layers,
  Share2,
  ListTodo,
  FileText,
  Building2,
  Phone,
  Mail,
  MapPin,
  Calendar,
  ExternalLink,
  FolderKanban,
  Pencil,
  CalendarClock,
  BarChart3,
  ChevronRight,
  Loader2,
  AlertCircle,
  Users,
} from 'lucide-react';

interface ClientOverviewTabProps {
  client: Client;
  reports: ClientReport[];
  canViewTasks: boolean;
  canManageClient: boolean;
  onEditProfile: () => void;
  onOpenOnboarding: () => void;
  onNavigateTab: (
    tab: 'content' | 'socialHub' | 'tasks' | 'meetings' | 'report' | 'faq',
    contentSub?: 'hub' | 'calendar' | 'deliverables'
  ) => void;
}

export default function ClientOverviewTab({
  client,
  reports,
  canViewTasks,
  canManageClient,
  onEditProfile,
  onOpenOnboarding,
  onNavigateTab,
}: ClientOverviewTabProps) {
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';
  const { hasFeature } = useFeatureAccess();

  const canJumpDeliverables = hasFeature('closed_clients.content.deliverables');
  const canJumpSocialHub = hasFeature('closed_clients.tab.social_hub');
  const canJumpContentHub = hasFeature('closed_clients.content.hub');
  const canJumpContentCalendar = hasFeature('closed_clients.content.calendar');
  const canJumpMeetings = hasFeature('closed_clients.tab.meetings');
  const canJumpReport = hasFeature('closed_clients.tab.report');
  const canOpenOnboarding = hasFeature('closed_clients.onboarding');

  const [loadingStats, setLoadingStats] = useState(true);
  const [socialOverview, setSocialOverview] = useState<SocialAnalyticsOverview | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [contents, setContents] = useState<ContentItem[]>([]);
  const [upcomingMeetings, setUpcomingMeetings] = useState<ClientMeeting[]>([]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingStats(true);
      Promise.allSettled([
        socialApi.getClientOverview(client.id, { months: 6 }),
        canViewTasks ? tasksApi.list({ client_id: client.id }) : Promise.resolve({ tasks: [] as Task[] }),
        contentsApi.list({ client_id: client.id }),
        clientMeetingsApi.list({ clientId: client.id, upcoming: true }),
      ])
        .then(([socialRes, tasksRes, contentsRes, meetingsRes]) => {
          if (!active) return;
          if (socialRes.status === 'fulfilled') setSocialOverview(socialRes.value);
          if (tasksRes.status === 'fulfilled') setTasks(tasksRes.value.tasks || []);
          if (contentsRes.status === 'fulfilled') setContents(contentsRes.value.contents || []);
          if (meetingsRes.status === 'fulfilled') setUpcomingMeetings(meetingsRes.value.meetings || []);
        })
        .finally(() => {
          if (active) setLoadingStats(false);
        });
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client.id, canViewTasks]);

  // 1. Deliverables Summary
  const deliverables = useMemo(() => {
    const items = [
      { key: 'post', label: t('closedClients.plan.post'), done: client.done_posts ?? 0, total: client.num_posts ?? 0 },
      { key: 'reel', label: t('closedClients.plan.reel'), done: client.done_reels ?? 0, total: client.num_reels ?? 0 },
      { key: 'story', label: t('closedClients.plan.story'), done: client.done_stories ?? 0, total: client.num_stories ?? 0 },
      { key: 'photo', label: t('closedClients.plan.photo'), done: client.done_photos ?? 0, total: client.num_photos ?? 0 },
    ];
    const done = items.reduce((acc, i) => acc + i.done, 0);
    const total = items.reduce((acc, i) => acc + i.total, 0);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return { items, done, total, pct, isComplete: total > 0 && done >= total };
  }, [client, t]);

  // 2. Tasks Summary
  const taskStats = useMemo(() => {
    let activeCount = 0;
    let completedCount = 0;
    let overdueCount = 0;

    for (const task of tasks) {
      if (task.is_archived) continue;
      const st = task.status || 'todo';
      if (st === 'completed') {
        completedCount += 1;
      } else {
        activeCount += 1;
        if (task.due_date && isDateOverdue(task.due_date)) {
          overdueCount += 1;
        }
      }
    }
    return { activeCount, completedCount, overdueCount, total: activeCount + completedCount };
  }, [tasks]);

  // 3. Content Pipeline Summary
  const contentStats = useMemo(() => {
    let draft = 0;
    let scheduled = 0;
    let published = 0;
    for (const item of contents) {
      const ps = item.publish_status || 'draft';
      if (ps === 'published') published += 1;
      else if (ps === 'scheduled' || ps === 'queued_for_schedule' || ps === 'publishing') scheduled += 1;
      else draft += 1;
    }
    return { total: contents.length, draft, scheduled, published };
  }, [contents]);

  // 4. Connected Social Accounts & Followers Lookup
  const connectedChannels = useMemo(() => {
    const accounts = socialOverview?.accounts || [];
    const breakdownMap = new Map<string, number>();
    for (const row of socialOverview?.accountBreakdown || []) {
      if (row.outstand_account_id) {
        breakdownMap.set(row.outstand_account_id, row.followers_count || 0);
      }
    }
    return accounts.map((acc) => ({
      ...acc,
      followers: breakdownMap.get(acc.outstand_account_id || acc.account_id || '') ?? 0,
    }));
  }, [socialOverview]);

  const nextMeeting = useMemo(() => {
    const scheduled = upcomingMeetings
      .filter((m) => m.status === 'scheduled')
      .sort((a, b) => Date.parse(a.scheduled_at || '') - Date.parse(b.scheduled_at || ''));
    return scheduled[0] || null;
  }, [upcomingMeetings]);

  const latestReport = reports[0] || null;

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const kpis = socialOverview?.kpis;
  const cmp = socialOverview?.periodComparison;
  const totalViews = kpis ? (kpis.views || kpis.impressions || 0) : 0;

  return (
    <div className="space-y-6 text-start">
      {/* Band 1: Basic Live Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Stat 1: Monthly Deliverables */}
        <Card
          className={`border border-border transition-colors ${canJumpDeliverables ? 'hover:border-[#1D61E7]/40 cursor-pointer group' : ''}`}
          onClick={() => { if (canJumpDeliverables) onNavigateTab('content', 'deliverables'); }}
        >
          <CardContent className="p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold flex items-center gap-1.5">
                <Layers className="size-3.5 text-[#1D61E7]" />
                {t('clients.deliverables')}
              </span>
              <ChevronRight className="size-3.5 opacity-50 group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {deliverables.done}
                <span className="text-sm font-medium text-muted-foreground">/{deliverables.total}</span>
              </span>
              <span className={`text-xs font-bold tabular-nums ${deliverables.isComplete ? 'text-emerald-600' : 'text-[#1D61E7]'}`}>
                {deliverables.pct}%
              </span>
            </div>

            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${deliverables.isComplete ? 'bg-emerald-500' : 'bg-[#1D61E7]'}`}
                style={{ width: `${deliverables.pct}%` }}
              />
            </div>

            <p className="text-[11px] text-muted-foreground truncate tabular-nums">
              {deliverables.items.map((it) => `${it.label}: ${it.done}/${it.total}`).join(' · ')}
            </p>
          </CardContent>
        </Card>

        {/* Stat 2: Social Reach & Followers (30d) */}
        <Card
          className={`border border-border transition-colors ${canJumpSocialHub ? 'hover:border-[#1D61E7]/40 cursor-pointer group' : ''}`}
          onClick={() => { if (canJumpSocialHub) onNavigateTab('socialHub'); }}
        >
          <CardContent className="p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold flex items-center gap-1.5">
                <Share2 className="size-3.5 text-[#1D61E7]" />
                {t('overview.socialSnapshot')}
              </span>
              <ChevronRight className="size-3.5 opacity-50 group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
            </div>

            {loadingStats ? (
              <div className="py-3 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : connectedChannels.length === 0 ? (
              <div className="py-1 space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {t('overview.noSocialConnected')}
                </p>
                <p className="text-[11px] text-[#1D61E7] font-medium">
                  {isAr ? 'اربط حسابات العميل من مركز السوشيال' : 'Connect FB / IG / TikTok in Social Hub'}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold tabular-nums text-foreground">
                      {(kpis?.followers_count ?? 0).toLocaleString()}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {t('social.followers')}
                    </span>
                  </div>
                  <DeltaBadge pct={cmp?.followers_pct} />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                  <span>
                    {t('overview.views30d')}: <strong className="text-foreground">{totalViews.toLocaleString()}</strong>
                  </span>
                  <DeltaBadge pct={cmp?.views_pct} />
                </div>

                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {connectedChannels.length} {isAr ? 'حساب مربوط' : `connected account${connectedChannels.length === 1 ? '' : 's'}`} ·{' '}
                  {(kpis?.total_interactions ?? 0).toLocaleString()} {isAr ? 'تفاعل' : 'interactions'}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Stat 3: Tasks Summary (or Published Content for content_creator) */}
        {canViewTasks ? (
          <Card
            className="border border-border hover:border-[#1D61E7]/40 transition-colors cursor-pointer group"
            onClick={() => onNavigateTab('tasks')}
          >
            <CardContent className="p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-semibold flex items-center gap-1.5">
                  <ListTodo className="size-3.5 text-[#1D61E7]" />
                  {t('overview.tasksStatus')}
                </span>
                <ChevronRight className="size-3.5 opacity-50 group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
              </div>

              {loadingStats ? (
                <div className="py-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-bold tabular-nums text-foreground">
                        {taskStats.activeCount}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {t('overview.activeTasks')}
                      </span>
                    </div>
                    {taskStats.overdueCount > 0 && (
                      <Badge variant="outline" className="text-[10px] font-bold bg-rose-500/10 text-rose-600 border-rose-500/20">
                        {taskStats.overdueCount} {t('overview.overdue')}
                      </Badge>
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {taskStats.completedCount} {t('overview.completedTasks')} · {taskStats.total} {isAr ? 'إجمالي' : 'total'}
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card
            className={`border border-border transition-colors ${canJumpContentCalendar ? 'hover:border-[#1D61E7]/40 cursor-pointer group' : ''}`}
            onClick={() => { if (canJumpContentCalendar) onNavigateTab('content', 'calendar'); }}
          >
            <CardContent className="p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-semibold flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-[#1D61E7]" />
                  {t('closedClients.tab.calendar')}
                </span>
                <ChevronRight className="size-3.5 opacity-50 group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums text-foreground">
                  {contentStats.scheduled}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {isAr ? 'محتوى مجدول' : 'scheduled'}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {contentStats.published} {isAr ? 'منشور' : 'published'}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Stat 4: Content Pipeline */}
        <Card
          className={`border border-border transition-colors ${canJumpContentHub ? 'hover:border-[#1D61E7]/40 cursor-pointer group' : ''}`}
          onClick={() => { if (canJumpContentHub) onNavigateTab('content', 'hub'); }}
        >
          <CardContent className="p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold flex items-center gap-1.5">
                <FileText className="size-3.5 text-[#1D61E7]" />
                {t('overview.contentPipeline')}
              </span>
              <ChevronRight className="size-3.5 opacity-50 group-hover:translate-x-0.5 transition-transform rtl:rotate-180" />
            </div>

            {loadingStats ? (
              <div className="py-3 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : (
              <>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-foreground">
                    {contentStats.total}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {isAr ? 'عنصر محتوى' : 'content items'}
                  </span>
                </div>

                <p className="text-[11px] text-muted-foreground tabular-nums truncate">
                  {contentStats.draft} {t('closedClients.plan.draft')} · {contentStats.scheduled} {isAr ? 'مجدول' : 'Scheduled'} · {contentStats.published} {t('closedClients.plan.published')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Monthly KPI targets (set by the Admin) vs the month's report */}
      <ClientWorkflowCard clientId={client.id} />

      <ClientKpiTargetsCard clientId={client.id} />

      {/* Band 2: Basic Key Info & Activity Snapshots */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Basic Key Info + Connected Social Channels */}
        <Card className="lg:col-span-7 border border-border bg-card">
          <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Building2 className="size-4 text-[#1D61E7]" />
              {t('overview.basicInfo')}
            </CardTitle>
            {canManageClient && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs px-2 text-[#1D61E7]"
                onClick={onEditProfile}
              >
                <Pencil className="size-3 mr-1 rtl:ml-1 rtl:mr-0" />
                {t('common.edit')}
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-4 sm:p-5 space-y-5">
            {/* Key Contact & Profile Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
              <div className="flex items-center justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                  <Phone className="size-3.5 text-[#1D61E7]/80" />
                  {t('clients.phone')}
                </span>
                <span className="font-medium text-foreground text-end">{client.phone || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                  <Mail className="size-3.5 text-[#1D61E7]/80" />
                  {t('clients.email')}
                </span>
                <span className="font-medium text-foreground truncate">{client.email || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                  <Calendar className="size-3.5 text-[#1D61E7]/80" />
                  {t('closedClients.clientSince')}
                </span>
                <span className="font-medium text-foreground">{formatDate(client.start_date)}</span>
              </div>

              <div className="flex items-start justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                  <MapPin className="size-3.5 text-[#1D61E7]/80" />
                  {t('clients.address')}
                </span>
                <span className="font-medium text-foreground text-end leading-snug">{client.address || '—'}</span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground">{t('clients.contentPlanLink')}</span>
                {client.content_plan_link ? (
                  <a
                    href={client.content_plan_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#1D61E7] hover:underline font-semibold"
                  >
                    <span>{isAr ? 'فتح الخطة' : 'Open Sheet'}</span>
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 py-1 border-b border-border/40">
                <span className="text-muted-foreground">{t('clients.onboardingDirectory') || 'Brand Brief'}</span>
                {canOpenOnboarding ? (
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="inline-flex items-center gap-1 text-[#1D61E7] hover:underline font-semibold cursor-pointer"
                  >
                    <FolderKanban className="size-3" />
                    <span>{isAr ? 'فتح الملف' : 'Open Brief'}</span>
                  </button>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>
            </div>

            {client.other_deliverables && (
              <div className="rounded-lg bg-muted/30 border border-border/50 px-3 py-2 text-xs flex items-center justify-between gap-2">
                <span className="text-muted-foreground font-medium">{t('clients.otherDeliverables')}:</span>
                <span className="font-semibold text-foreground text-end">{client.other_deliverables}</span>
              </div>
            )}

            {/* Connected Social Channels Strip */}
            <div className="pt-3 border-t border-border/60 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Users className="size-3.5 text-[#1D61E7]" />
                  {t('overview.connectedChannels')} ({connectedChannels.length})
                </h4>
                {canJumpSocialHub && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('socialHub')}
                    className="text-[11px] font-semibold text-[#1D61E7] hover:underline cursor-pointer"
                  >
                    {isAr ? 'إدارة الحسابات' : 'Manage'}
                  </button>
                )}
              </div>

              {loadingStats ? (
                <div className="py-2 text-xs text-muted-foreground flex items-center gap-2">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : connectedChannels.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">
                  {t('overview.noSocialConnected')}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {connectedChannels.map((acc) => (
                    <div
                      key={acc.id}
                      onClick={() => { if (canJumpSocialHub) onNavigateTab('socialHub'); }}
                      className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-border bg-muted/20 transition-colors ${canJumpSocialHub ? 'hover:border-[#1D61E7]/40 cursor-pointer' : ''}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SocialAvatar
                          src={acc.avatar_url}
                          name={acc.account_name || acc.username}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {acc.account_name || acc.username || acc.platform}
                          </p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <PlatformBadge platform={acc.platform} />
                            {acc.token_status && acc.token_status !== 'active' && (
                              <span title={acc.token_error || 'Reconnect required'}>
                                <AlertCircle className="size-3 text-amber-500" />
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <p className="text-xs font-bold tabular-nums text-foreground">
                          {acc.followers.toLocaleString()}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{t('social.followers')}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Right: Upcoming Meeting & Latest Monthly Report Snapshots */}
        <div className="lg:col-span-5 space-y-4">
          {/* Next Upcoming Meeting */}
          <Card className="border border-border bg-card">
            <CardHeader className="pb-2.5 border-b border-border/60 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <CalendarClock className="size-4 text-[#1D61E7]" />
                {t('overview.upcomingMeeting')}
              </CardTitle>
              {canJumpMeetings && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('meetings')}
                  className="text-[11px] font-semibold text-[#1D61E7] hover:underline cursor-pointer"
                >
                  {isAr ? 'الكل' : 'View All'}
                </button>
              )}
            </CardHeader>
            <CardContent className="p-4">
              {loadingStats ? (
                <div className="py-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : nextMeeting ? (
                <div className="space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-sm text-foreground leading-snug">{nextMeeting.title}</p>
                    <Badge variant="outline" className="text-[10px] shrink-0 capitalize">
                      {nextMeeting.meeting_type.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground flex items-center gap-1.5">
                    <Calendar className="size-3.5 text-[#1D61E7]" />
                    <span>{formatCairoDateTime(nextMeeting.scheduled_at, locale)}</span>
                  </p>
                  {nextMeeting.location_or_link && (
                    <p className="text-muted-foreground truncate">
                      {nextMeeting.location_or_link}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground py-1">
                  <span>{t('overview.noUpcomingMeeting')}</span>
                  {canJumpMeetings && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() => onNavigateTab('meetings')}
                    >
                      {isAr ? 'جدولة' : 'Schedule'}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Latest Monthly Report */}
          <Card className="border border-border bg-card">
            <CardHeader className="pb-2.5 border-b border-border/60 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <BarChart3 className="size-4 text-[#1D61E7]" />
                {t('overview.latestReport')}
              </CardTitle>
              {canJumpReport && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('report')}
                  className="text-[11px] font-semibold text-[#1D61E7] hover:underline cursor-pointer"
                >
                  {isAr ? 'التقارير' : 'Open Reports'}
                </button>
              )}
            </CardHeader>
            <CardContent className="p-4">
              {latestReport ? (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('closedClients.report.month')}</span>
                    <Badge variant="outline" className="font-bold tabular-nums">
                      {latestReport.report_month.slice(0, 7)}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/40 text-center">
                      <p className="text-[10px] text-muted-foreground">{t('closedClients.report.views')}</p>
                      <p className="text-sm font-bold tabular-nums text-foreground mt-0.5">
                        {latestReport.views.toLocaleString()}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/40 text-center">
                      <p className="text-[10px] text-muted-foreground">{t('closedClients.report.interactions')}</p>
                      <p className="text-sm font-bold tabular-nums text-foreground mt-0.5">
                        {latestReport.interactions.toLocaleString()}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/40 text-center">
                      <p className="text-[10px] text-muted-foreground">{t('closedClients.report.messages')}</p>
                      <p className="text-sm font-bold tabular-nums text-foreground mt-0.5">
                        {latestReport.messages.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground py-1">
                  <span>{t('overview.noReportsYet')}</span>
                  {canJumpReport && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() => onNavigateTab('report')}
                    >
                      {isAr ? 'فتح التقارير' : 'View Reports'}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
