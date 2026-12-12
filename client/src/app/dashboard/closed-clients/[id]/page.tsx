'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter, useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/auth';
import { useFeatureAccess, useEnsureAllowedTab } from '@/lib/featureAccess';
import { closedClientsApi, clientsApi } from '@/lib/api';
import { Client, ClientFAQ, ClientContentPlan, ClientReport, EngagementType } from '@/types';
import EngagementTypeBadge, { engagementTypeOf } from '@/components/closed-client/EngagementTypeBadge';
import { useLanguage } from '@/lib/i18n';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import ClientOverviewTab from '@/components/closed-client/ClientOverviewTab';
import {
  ArrowLeft,
  Loader2,
  LayoutDashboard,
  Layers,
  Share2,
  ListTodo,
  CalendarClock,
  BarChart3,
  HelpCircle,
  FolderKanban,
  Pencil,
  KeyRound,
  Phone,
  Mail,
  Calendar,
  BookOpen,
  FileText,
  AlertCircle,
} from 'lucide-react';

// Each tab's code is downloaded only when that tab is opened, so the client page opens faster.
function TabLoading() {
  return (
    <div className="flex items-center justify-center py-16 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
    </div>
  );
}
const ClosedClientFAQ = dynamic(() => import('@/components/closed-client/ClosedClientFAQ'), { loading: TabLoading });
const ClosedClientAccount = dynamic(() => import('@/components/closed-client/ClosedClientAccount'), { loading: TabLoading });
const ClosedClientContentHub = dynamic(() => import('@/components/closed-client/ClosedClientContentHub'), { loading: TabLoading });
const ClosedClientDeliverables = dynamic(() => import('@/components/closed-client/ClosedClientDeliverables'), { loading: TabLoading });
const ClosedClientCalendar = dynamic(() => import('@/components/closed-client/ClosedClientCalendar'), { loading: TabLoading });
const ClosedClientReport = dynamic(() => import('@/components/closed-client/ClosedClientReport'), { loading: TabLoading });
const ClosedClientTasks = dynamic(() => import('@/components/closed-client/ClosedClientTasks'), { loading: TabLoading });
const ClosedClientMeetings = dynamic(() => import('@/components/closed-client/ClosedClientMeetings'), { loading: TabLoading });
const ClosedClientSocialHub = dynamic(() => import('@/components/closed-client/ClosedClientSocialHub'), { loading: TabLoading });

type MainTab = 'overview' | 'content' | 'socialHub' | 'tasks' | 'meetings' | 'report' | 'faq';
type ContentSubTab = 'hub' | 'calendar' | 'deliverables';

const MAIN_TABS: { key: MainTab; featureKey: string; labelKey: string; fallback: string; icon: React.ElementType }[] = [
  { key: 'overview', featureKey: 'closed_clients.tab.overview', labelKey: 'closedClients.tab.overview', fallback: 'Overview', icon: LayoutDashboard },
  { key: 'content', featureKey: 'closed_clients.tab.content', labelKey: 'closedClients.tab.content', fallback: 'Content', icon: Layers },
  { key: 'socialHub', featureKey: 'closed_clients.tab.social_hub', labelKey: 'closedClient.tabs.socialHub', fallback: 'Social Hub', icon: Share2 },
  { key: 'tasks', featureKey: 'closed_clients.tab.tasks', labelKey: 'closedClients.tab.tasks', fallback: 'Tasks', icon: ListTodo },
  { key: 'meetings', featureKey: 'closed_clients.tab.meetings', labelKey: 'closedClients.tab.meetingsShort', fallback: 'Meetings', icon: CalendarClock },
  { key: 'report', featureKey: 'closed_clients.tab.report', labelKey: 'closedClients.tab.reportShort', fallback: 'Reports', icon: BarChart3 },
  { key: 'faq', featureKey: 'closed_clients.tab.faq', labelKey: 'closedClients.tab.faqOnly', fallback: 'FAQ', icon: HelpCircle },
];

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function isSetupIncomplete(client: Client): boolean {
  const hasNoTargets =
    (client.num_posts || 0) === 0 &&
    (client.num_reels || 0) === 0 &&
    (client.num_stories || 0) === 0 &&
    (client.num_photos || 0) === 0;
  return !client.start_date || !client.address || !client.content_plan_link || hasNoTargets;
}

export default function ClosedClientDetailPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const clientId = params.id as string;
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';
  const { hasFeature, hasAnyFeature } = useFeatureAccess();

  const canLoadClosedClient = hasAnyFeature([
    'closed_clients',
    'closed_clients.tab.overview',
    'closed_clients.tab.content',
    'closed_clients.tab.social_hub',
    'closed_clients.tab.tasks',
    'closed_clients.tab.meetings',
    'closed_clients.tab.report',
    'closed_clients.tab.faq',
  ]);

  const [loading, setLoading] = useState(true);
  const [client, setClient] = useState<Client | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('overview');
  const [contentSubTab, setContentSubTab] = useState<ContentSubTab>('hub');

  // Sub-feature data
  const [faqList, setFaqList] = useState<ClientFAQ[]>([]);
  const [plans, setPlans] = useState<ClientContentPlan[]>([]);
  const [reports, setReports] = useState<ClientReport[]>([]);

  // Header Modals
  const [portalOpen, setPortalOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState('');
  const [editForm, setEditForm] = useState({
    name: '',
    company: '',
    email: '',
    phone: '',
    address: '',
    start_date: '',
    status: 'active' as Client['status'],
    engagement_type: 'account' as EngagementType,
  });

  // Initialize tab/sub-tab from URL query params cleanly on client mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      const tabParam = sp.get('tab');
      const subParam = sp.get('sub');

      if (tabParam === 'contentHub' && hasFeature('closed_clients.tab.content')) {
        setActiveTab('content');
        setContentSubTab('hub');
      } else if (tabParam === 'calendar' && hasFeature('closed_clients.tab.content')) {
        setActiveTab('content');
        setContentSubTab('calendar');
      } else if (tabParam === 'contentPlan' && hasFeature('closed_clients.tab.content')) {
        setActiveTab('content');
        setContentSubTab('deliverables');
      } else if (tabParam === 'account') {
        setActiveTab('overview');
        if (hasFeature('closed_clients.action.portal_access')) setPortalOpen(true);
      } else if (tabParam === 'profile' || tabParam === 'overview') {
        setActiveTab('overview');
      } else if (
        tabParam === 'content' ||
        tabParam === 'socialHub' ||
        tabParam === 'tasks' ||
        tabParam === 'meetings' ||
        tabParam === 'report' ||
        tabParam === 'faq'
      ) {
        const matchedTab = MAIN_TABS.find((tItem) => tItem.key === tabParam);
        if (matchedTab && hasFeature(matchedTab.featureKey)) {
          setActiveTab(tabParam);
        }
      }

      if (subParam === 'hub' || subParam === 'calendar' || subParam === 'deliverables') {
        setContentSubTab(subParam);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [hasFeature]);

  const navigateTab = useCallback(
    (tab: MainTab, sub?: ContentSubTab) => {
      setActiveTab(tab);
      if (sub) setContentSubTab(sub);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        if (tab === 'content') {
          url.searchParams.set('sub', sub || contentSubTab);
        } else {
          url.searchParams.delete('sub');
        }
        window.history.replaceState(null, '', url.toString());
      }
    },
    [contentSubTab]
  );

  // Load client and sub-data (no Ideas fetch)
  const loadAll = useCallback(async () => {
    if (!clientId) return;
    try {
      setLoading(true);
      const [clientRes, faqRes, plansRes, reportsRes] = await Promise.all([
        closedClientsApi.get(clientId).catch(() => ({ client: null })),
        closedClientsApi.listFaq(clientId).catch(() => ({ faq: [] })),
        closedClientsApi.listPlans(clientId).catch(() => ({ plans: [] })),
        closedClientsApi.listReports(clientId).catch(() => ({ reports: [] })),
      ]);
      setClient((clientRes as { client?: Client | null }).client || null);
      setFaqList((faqRes as { faq?: ClientFAQ[] }).faq || []);
      setPlans((plansRes as { plans?: ClientContentPlan[] }).plans || []);
      setReports((reportsRes as { reports?: ClientReport[] }).reports || []);
    } catch (err) {
      console.error('Failed to load client data', err);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId || !canLoadClosedClient) return;
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [userId, canLoadClosedClient, loadAll]);

  const refreshFaq = async () => {
    try {
      const res = await closedClientsApi.listFaq(clientId);
      setFaqList(res.faq || []);
    } catch {
      /* silent */
    }
  };

  const refreshReports = async () => {
    try {
      const res = await closedClientsApi.listReports(clientId);
      setReports(res.reports || []);
    } catch {
      /* silent */
    }
  };

  const visibleTabs = useMemo(() => {
    return MAIN_TABS.filter((tab) => hasFeature(tab.featureKey));
  }, [hasFeature]);

  const allowedMainTabKeys = useMemo(() => visibleTabs.map((tItem) => tItem.key), [visibleTabs]);
  useEnsureAllowedTab(allowedMainTabKeys, activeTab, setActiveTab);

  const visibleContentSubTabs = useMemo(() => {
    const items = [
      {
        key: 'hub' as const,
        featureKey: 'closed_clients.content.hub',
        label: t('closedClients.tab.contentHub'),
        icon: BookOpen,
      },
      {
        key: 'calendar' as const,
        featureKey: 'closed_clients.content.calendar',
        label: t('closedClients.tab.calendar'),
        icon: Calendar,
      },
      {
        key: 'deliverables' as const,
        featureKey: 'closed_clients.content.deliverables',
        label:
          t('closedClients.tab.deliverables') !== 'closedClients.tab.deliverables'
            ? t('closedClients.tab.deliverables')
            : isAr
              ? 'التسليمات وخطة العمل'
              : 'Deliverables & Sheet',
        icon: FileText,
      },
    ];
    return items.filter((sub) => hasFeature(sub.featureKey));
  }, [hasFeature, isAr, t]);

  const allowedContentSubTabKeys = useMemo(
    () => visibleContentSubTabs.map((s) => s.key),
    [visibleContentSubTabs]
  );
  useEnsureAllowedTab(allowedContentSubTabKeys, contentSubTab, setContentSubTab);

  const canManageClient = Boolean(
    user && ['owner', 'team_leader', 'account_manager', 'content_creator'].includes(user.role)
  );
  const canManagePortalAccess = hasFeature('closed_clients.action.portal_access');
  const canOpenOnboarding = hasFeature('closed_clients.onboarding');

  const openEditModal = () => {
    if (!client) return;
    setEditForm({
      name: client.name || '',
      company: client.company || '',
      email: client.email || '',
      phone: client.phone || '',
      address: client.address || '',
      start_date: client.start_date ? client.start_date.split('T')[0] : '',
      status: client.status || 'active',
      engagement_type: engagementTypeOf(client),
    });
    setEditError('');
    setEditOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    if (!editForm.name.trim()) {
      setEditError(t('team.nameRequired'));
      return;
    }
    setSavingProfile(true);
    setEditError('');
    try {
      await clientsApi.update(client.id, {
        ...editForm,
        pipeline_stage: 'won',
      });
      setEditOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Failed to update client');
    } finally {
      setSavingProfile(false);
    }
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  if (!user) return null;

  const doneCount = client
    ? (client.done_posts ?? 0) + (client.done_reels ?? 0) + (client.done_stories ?? 0) + (client.done_photos ?? 0)
    : 0;
  const targetCount = client
    ? (client.num_posts ?? 0) + (client.num_reels ?? 0) + (client.num_stories ?? 0) + (client.num_photos ?? 0)
    : 0;

  return (
    <div className="page-container fade-in">
      {/* Back Breadcrumb */}
      <Button
        variant="ghost"
        size="sm"
        className="mb-3 -ml-2 text-muted-foreground hover:text-foreground"
        onClick={() => router.push('/dashboard/closed-clients')}
      >
        <ArrowLeft className="size-4 mr-1.5 rtl:ml-1.5 rtl:mr-0 rtl:rotate-180" />
        {t('closedClients.backToList')}
      </Button>

      {loading && !client ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      ) : !client ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          Client not found
        </div>
      ) : (
        <>
          {/* Persistent Client Profile Banner */}
          <Card className="border border-border bg-card mb-5">
            <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="size-12 sm:size-14 rounded-2xl bg-[#0F172A] dark:bg-[#1D61E7] text-white flex items-center justify-center font-bold text-base sm:text-lg shrink-0">
                  {getInitials(client.name)}
                </div>
                <div className="min-w-0 space-y-1 text-start">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg sm:text-xl font-bold text-foreground tracking-tight truncate">
                      {client.name}
                    </h1>
                    <EngagementTypeBadge type={engagementTypeOf(client)} className="text-[11px]" />
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-semibold ${client.status === 'active'
                        ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground border-border'
                        }`}
                    >
                      {client.status === 'active' ? t('closedClients.activeStatus') : t('closedClients.inactiveStatus')}
                    </Badge>
                    {isSetupIncomplete(client) && (
                      <button
                        type="button"
                        onClick={openEditModal}
                        title={t('closedClients.incompleteSetupDesc')}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 px-2 py-0.5 text-[10px] font-semibold cursor-pointer hover:bg-amber-500/15"
                      >
                        <AlertCircle className="size-3" />
                        <span>{t('closedClients.incompleteSetup')}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {client.company && <span className="font-medium text-foreground/80">{client.company}</span>}
                    {client.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="size-3 text-[#1D61E7]/80" />
                        {client.phone}
                      </span>
                    )}
                    {client.email && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                        <Mail className="size-3 text-[#1D61E7]/80 shrink-0" />
                        <span className="truncate">{client.email}</span>
                      </span>
                    )}
                    {client.start_date && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Calendar className="size-3 text-[#1D61E7]/80" />
                        {t('closedClients.clientSince')}: {formatDate(client.start_date)}
                      </span>
                    )}
                    {targetCount > 0 && (
                      <span className="inline-flex items-center gap-1 font-semibold text-foreground tabular-nums">
                        · {doneCount}/{targetCount} {t('clients.deliverables')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManagePortalAccess && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPortalOpen(true)}
                    className="h-9 text-xs gap-1.5"
                  >
                    <span
                      className={`size-2 rounded-full shrink-0 ${client.user_id ? 'bg-emerald-500' : 'bg-muted-foreground/40'
                        }`}
                    />
                    <KeyRound className="size-3.5" />
                    <span>{t('closedClients.portalAccess')}</span>
                  </Button>
                )}
                {canManageClient && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={openEditModal}
                    className="h-9 text-xs gap-1.5"
                  >
                    <Pencil className="size-3.5" />
                    {t('common.edit')}
                  </Button>
                )}
                {canOpenOnboarding && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => router.push(`/dashboard/closed-clients/${client.id}/onboarding`)}
                    className="h-9 bg-[#1D61E7] hover:bg-[#1553c7] text-white font-semibold text-xs gap-1.5"
                  >
                    <FolderKanban className="size-3.5" />
                    {t('clients.onboardingDirectory') || 'Brand Brief & Assets'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Clean 7-Tab Workspace Navigation */}
          <div className="inline-flex items-center gap-1.5 p-1 rounded-[12px] border border-border bg-muted/50 mb-6 overflow-x-auto max-w-full no-scrollbar">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              const label = t(tab.labelKey) !== tab.labelKey ? t(tab.labelKey) : tab.fallback;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => navigateTab(tab.key)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${isActive
                    ? 'bg-[#0F172A] text-white dark:bg-[#1D61E7]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-background/60'
                    }`}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Section Content */}
          {activeTab === 'overview' && hasFeature('closed_clients.tab.overview') && (
            <ClientOverviewTab
              client={client}
              reports={reports}
              canViewTasks={hasFeature('closed_clients.tab.tasks')}
              canManageClient={canManageClient}
              onEditProfile={openEditModal}
              onOpenOnboarding={() => router.push(`/dashboard/closed-clients/${client.id}/onboarding`)}
              onNavigateTab={(tab, sub) => navigateTab(tab, sub)}
            />
          )}

          {activeTab === 'content' && hasFeature('closed_clients.tab.content') && (
            <div className="space-y-5">
              {/* Segmented Sub-Switch inside Content (Hub | Calendar | Deliverables & Sheet) */}
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1">
                {visibleContentSubTabs.map((sub) => {
                  const SubIcon = sub.icon;
                  const active = contentSubTab === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => navigateTab('content', sub.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${active
                        ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      <SubIcon className="size-3.5" />
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
              </div>

              {contentSubTab === 'hub' && hasFeature('closed_clients.content.hub') && (
                <ClosedClientContentHub clientId={clientId} client={client} />
              )}
              {contentSubTab === 'calendar' && hasFeature('closed_clients.content.calendar') && (
                <ClosedClientCalendar clientId={clientId} plans={plans} client={client} />
              )}
              {contentSubTab === 'deliverables' && hasFeature('closed_clients.content.deliverables') && (
                <ClosedClientDeliverables
                  key={`${client.id}-${client.num_posts}-${client.num_reels}-${client.num_stories}-${client.num_photos}-${client.content_plan_link || ''}-${client.other_deliverables || ''}`}
                  client={client}
                  onRefresh={loadAll}
                />
              )}
            </div>
          )}

          {activeTab === 'socialHub' && hasFeature('closed_clients.tab.social_hub') && (
            <ClosedClientSocialHub clientId={clientId} />
          )}

          {activeTab === 'tasks' && hasFeature('closed_clients.tab.tasks') && (
            <ClosedClientTasks clientId={clientId} client={client} />
          )}

          {activeTab === 'meetings' && hasFeature('closed_clients.tab.meetings') && (
            <ClosedClientMeetings client={client} />
          )}

          {activeTab === 'report' && hasFeature('closed_clients.tab.report') && (
            <ClosedClientReport clientId={clientId} client={client} reports={reports} onRefresh={refreshReports} />
          )}

          {activeTab === 'faq' && hasFeature('closed_clients.tab.faq') && (
            <ClosedClientFAQ client={client} faqList={faqList} onRefresh={refreshFaq} hideClientHeader />
          )}
        </>
      )}

      {/* Client Portal Access Modal */}
      {client && canManagePortalAccess && (
        <Modal
          isOpen={portalOpen}
          onClose={() => setPortalOpen(false)}
          title={t('closedClients.account.title')}
          maxWidth={560}
        >
          <ClosedClientAccount client={client} onClientUpdated={loadAll} compact />
        </Modal>
      )}

      {/* Inline Edit Client Profile Modal */}
      <Modal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('clients.editClient')}
        maxWidth={580}
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-4 text-start">
          {editError && (
            <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs p-2.5 rounded-md">
              {editError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_name">{t('clients.clientName')} *</Label>
              <Input
                id="cp_name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_company">{t('clients.company')}</Label>
              <Input
                id="cp_company"
                value={editForm.company}
                onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_email">{t('clients.email')}</Label>
              <Input
                id="cp_email"
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_phone">{t('clients.phone')}</Label>
              <Input
                id="cp_phone"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_status">{t('clients.statusLabel')}</Label>
              <Select
                value={editForm.status}
                onValueChange={(v) => setEditForm({ ...editForm, status: v as Client['status'] })}
              >
                <SelectTrigger id="cp_status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t('closedClients.activeStatus')}</SelectItem>
                  <SelectItem value="inactive">{t('closedClients.inactiveStatus')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_type">{isAr ? 'النوع' : 'Type'}</Label>
              <Select
                value={editForm.engagement_type}
                onValueChange={(v) => setEditForm({ ...editForm, engagement_type: v as EngagementType })}
              >
                <SelectTrigger id="cp_type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="account">{isAr ? 'حساب أساسي' : 'Main account'}</SelectItem>
                  <SelectItem value="project">{isAr ? 'مشروع' : 'Project'}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp_start">{t('clients.startDate')}</Label>
              <Input
                id="cp_start"
                type="date"
                value={editForm.start_date}
                onChange={(e) => setEditForm({ ...editForm, start_date: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp_address">{t('clients.address')}</Label>
            <Input
              id="cp_address"
              value={editForm.address}
              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={savingProfile} className="bg-[#1D61E7] hover:bg-[#1553c7] text-white">
              {savingProfile && <Loader2 className="size-4 animate-spin mr-1.5 rtl:ml-1.5 rtl:mr-0" />}
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
