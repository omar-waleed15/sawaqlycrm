'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { closedClientsApi, clientsApi, workflowApi } from '@/lib/api';
import { Client, EngagementType, WorkflowClientSummary } from '@/types';
import EngagementTypeBadge, { engagementTypeOf } from '@/components/closed-client/EngagementTypeBadge';
import { useLanguage } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import Modal from '@/components/Modal';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Search,
  Loader2,
  Users,
  ChevronRight,
  Phone,
  Calendar,
  Mail,
  AlertCircle,
  MoreVertical,
  Pencil,
  Trash2,
  Plus,
  FolderKanban,
  LayoutGrid,
  List,
  ExternalLink,
  ArrowLeftRight,
  ListChecks,
} from 'lucide-react';

function getCairoDateParts() {
  const options = { timeZone: 'Africa/Cairo', year: 'numeric', month: 'numeric', day: 'numeric' } as const;
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts = formatter.formatToParts(new Date());
  const partMap = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return {
    year: parseInt(partMap.year),
    month: parseInt(partMap.month),
    day: parseInt(partMap.day),
  };
}

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function isSetupIncomplete(client: Client): boolean {
  const hasNoTargets = (client.num_posts || 0) === 0 &&
    (client.num_reels || 0) === 0 &&
    (client.num_stories || 0) === 0 &&
    (client.num_photos || 0) === 0;

  return !client.start_date || !client.address || !client.content_plan_link || hasNoTargets;
}

function getDeliverableSummary(client: Client) {
  const done =
    (client.done_posts ?? 0) +
    (client.done_reels ?? 0) +
    (client.done_stories ?? 0) +
    (client.done_photos ?? 0);
  const total =
    (client.num_posts ?? 0) +
    (client.num_reels ?? 0) +
    (client.num_stories ?? 0) +
    (client.num_photos ?? 0);
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return { done, total, pct, isComplete: total > 0 && done >= total };
}

export default function ClosedClientsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { t, locale } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  // Current workflow step per client (shown on each card); empty if it fails to load.
  const [workflow, setWorkflow] = useState<Record<string, WorkflowClientSummary>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  // Main (retainer) accounts and one-off projects share this list; this splits them.
  const [typeFilter, setTypeFilter] = useState<'all' | EngagementType>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Modals States
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Client Form State
  const [clientForm, setClientForm] = useState({
    name: '',
    company: '',
    email: '',
    phone: '',
    status: 'active' as Client['status'],
    pipeline_stage: 'won' as Client['pipeline_stage'],
    start_date: '',
    address: '',
    content_plan_link: '',
    num_posts: 0,
    num_reels: 0,
    num_stories: 0,
    num_photos: 0,
    other_deliverables: '',
    deliverables_schedule: {
      posts: [] as string[],
      reels: [] as string[],
      stories: [] as string[],
      photos: [] as string[],
    },
    user_id: '',
    engagement_type: 'account' as EngagementType,
  });

  const loadClients = useCallback(async () => {
    try {
      setLoading(true);
      const [closedRes, workflowRes] = await Promise.all([
        closedClientsApi.list().catch(() => ({ clients: [] })),
        workflowApi.summary().catch(() => ({ clients: {} })),
      ]);
      setClients(closedRes.clients || []);
      setWorkflow(workflowRes.clients || {});
    } catch (err) {
      console.error('Failed to load clients', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load data
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void loadClients();
    }, 0);
    return () => clearTimeout(timer);
  }, [user, loadClients]);

  const resetClientForm = (client?: Client) => {
    if (client) {
      setClientForm({
        name: client.name || '',
        company: client.company || '',
        email: client.email || '',
        phone: client.phone || '',
        status: client.status || 'active',
        pipeline_stage: 'won', // Force won
        start_date: client.start_date ? client.start_date.split('T')[0] : '',
        address: client.address || '',
        content_plan_link: client.content_plan_link || '',
        num_posts: client.num_posts ?? 0,
        num_reels: client.num_reels ?? 0,
        num_stories: client.num_stories ?? 0,
        num_photos: client.num_photos ?? 0,
        other_deliverables: client.other_deliverables || '',
        deliverables_schedule: {
          posts: client.deliverables_schedule?.posts || [],
          reels: client.deliverables_schedule?.reels || [],
          stories: client.deliverables_schedule?.stories || [],
          photos: client.deliverables_schedule?.photos || [],
        },
        user_id: client.user_id || '',
        engagement_type: engagementTypeOf(client),
      });
      setSelectedClient(client);
      setModalMode('edit');
    } else {
      const parts = getCairoDateParts();
      const todayStr = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
      setClientForm({
        name: '',
        company: '',
        email: '',
        phone: '',
        status: 'active',
        pipeline_stage: 'won', // Force won
        start_date: todayStr,
        address: '',
        content_plan_link: '',
        num_posts: 0,
        num_reels: 0,
        num_stories: 0,
        num_photos: 0,
        other_deliverables: '',
        deliverables_schedule: {
          posts: [],
          reels: [],
          stories: [],
          photos: [],
        },
        user_id: '',
        engagement_type: 'account',
      });
      setSelectedClient(null);
      setModalMode('create');
    }
    setErrorMsg('');
    setClientModalOpen(true);
  };

  const handleClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientForm.name) {
      setErrorMsg(t('team.nameRequired'));
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      if (modalMode === 'create') {
        const res = await clientsApi.create(clientForm);
        setClientModalOpen(false);
        if (res?.client?.id) {
          router.push(`/dashboard/closed-clients/${res.client.id}/onboarding`);
          return;
        }
        loadClients();
      } else if (selectedClient) {
        await clientsApi.update(selectedClient.id, clientForm);
        setClientModalOpen(false);
        loadClients();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Switches a client between main account and project (no data is removed).
  const handleSwitchType = async (client: Client) => {
    const next: EngagementType = engagementTypeOf(client) === 'project' ? 'account' : 'project';
    try {
      await clientsApi.update(client.id, { engagement_type: next });
      setClients((prev) => prev.map((c) => (c.id === client.id ? { ...c, engagement_type: next } : c)));
    } catch (err) {
      alert(err instanceof Error ? err.message : (locale === 'ar' ? 'تعذر تغيير النوع' : 'Could not change the type'));
    }
  };

  const handleDeleteClient = async (id: string, name: string) => {
    if (!confirm(t('clients.deleteClientConfirm').replace('{name}', name))) return;
    try {
      await clientsApi.delete(id);
      void loadClients();
    } catch {
      alert('Failed to delete client');
    }
  };

  const statusCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const c of clients) {
      if (c.status === 'active') active += 1;
      else inactive += 1;
    }
    return { all: clients.length, active, inactive };
  }, [clients]);

  const typeCounts = useMemo(() => {
    let account = 0;
    let project = 0;
    for (const c of clients) {
      if (engagementTypeOf(c) === 'project') project += 1;
      else account += 1;
    }
    return { all: clients.length, account, project };
  }, [clients]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clients.filter((c) => {
      if (typeFilter !== 'all' && engagementTypeOf(c) !== typeFilter) return false;
      if (statusFilter === 'active' && c.status !== 'active') return false;
      if (statusFilter === 'inactive' && c.status === 'active') return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q))
      );
    });
  }, [clients, searchQuery, statusFilter, typeFilter]);

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
    });
  };

  const canEditClient = ['owner', 'team_leader', 'account_manager', 'content_creator'].includes(user?.role || '');

  // The client's next workflow step, red when it is late.
  const renderWorkflowStep = (client: Client) => {
    const wf = workflow[client.id];
    if (!wf) return null;
    const isAr = locale === 'ar';
    if (!wf.next) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
          {isAr ? `كل الخطوات خلصت (${wf.done}/${wf.total})` : `All steps done (${wf.done}/${wf.total})`}
        </span>
      );
    }
    const title = isAr ? wf.next.title_ar : wf.next.title_en || wf.next.title_ar;
    return (
      <span
        className={`inline-flex flex-wrap items-center gap-x-1.5 text-[11px] ${wf.next.overdue ? 'text-red-600 font-semibold' : 'text-muted-foreground'}`}
        title={isAr ? 'الخطوة الجاية في خطوات الشغل' : 'Next workflow step'}
      >
        <ListChecks className="size-3 shrink-0" />
        <span>{isAr ? 'الخطوة الجاية:' : 'Next:'}</span>
        <span className="text-foreground font-medium">{title}</span>
        <span className="tabular-nums">({wf.done}/{wf.total})</span>
        {wf.next.overdue && <span>{isAr ? `متأخرة ${wf.next.days_late} يوم` : `${wf.next.days_late}d late`}</span>}
      </span>
    );
  };

  const renderActionsMenu = (client: Client) => {
    if (!canEditClient) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="size-8 p-0 text-muted-foreground hover:text-foreground rounded-md shrink-0 hover:bg-muted"
            >
              <MoreVertical className="size-4" />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => router.push(`/dashboard/closed-clients/${client.id}`)}>
            <ExternalLink className="size-3.5 mr-2 rtl:ml-2 rtl:mr-0 text-[#1D61E7]" />
            {t('closedClients.viewDetails')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push(`/dashboard/closed-clients/${client.id}/onboarding`)}>
            <FolderKanban className="size-3.5 mr-2 rtl:ml-2 rtl:mr-0 text-[#1D61E7]" />
            {t('clients.onboardingDirectory') || 'Brand Brief & Assets'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => resetClientForm(client)}>
            <Pencil className="size-3.5 mr-2 rtl:ml-2 rtl:mr-0 text-muted-foreground" />
            {t('common.edit')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void handleSwitchType(client)}>
            <ArrowLeftRight className="size-3.5 mr-2 rtl:ml-2 rtl:mr-0 text-violet-600" />
            {engagementTypeOf(client) === 'project'
              ? (locale === 'ar' ? 'خلّيه حساب أساسي' : 'Make it a main account')
              : (locale === 'ar' ? 'خلّيه مشروع' : 'Make it a project')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-rose-600 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-950/20"
            onClick={() => handleDeleteClient(client.id, client.name)}
          >
            <Trash2 className="size-3.5 mr-2 rtl:ml-2 rtl:mr-0" />
            {t('common.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  if (!user || !['owner', 'team_leader', 'account_manager', 'moderation', 'content_creator'].includes(user.role)) return null;

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-header-title">{t('closedClients.title')}</h1>
          <p className="page-header-subtitle">{t('closedClients.subtitle')}</p>
        </div>
        {canEditClient && (
          <Button onClick={() => router.push('/dashboard/closed-clients/new/onboarding')} className="bg-[#1D61E7] hover:bg-[#1553c7] text-white font-semibold">
            <Plus className="size-4 mr-1.5 rtl:ml-1.5 rtl:mr-0" />
            {t('clients.addClient')}
          </Button>
        )}
      </div>

      {/* Filter & View Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground size-4 rtl:left-auto rtl:right-3" />
            <Input
              type="text"
              placeholder={t('closedClients.searchPlaceholder')}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9 rtl:pl-3 rtl:pr-9 h-9"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-muted/50 p-1">
            {([
              { key: 'all', label: t('common.all') || 'All', count: statusCounts.all },
              { key: 'active', label: t('closedClients.activeStatus'), count: statusCounts.active },
              { key: 'inactive', label: t('closedClients.inactiveStatus'), count: statusCounts.inactive },
            ] as const).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${statusFilter === item.key
                  ? 'bg-[#0F172A] text-white dark:bg-[#1D61E7]'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>{item.label}</span>
                <span className="text-[10px] opacity-80 tabular-nums">({item.count})</span>
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-muted/50 p-1">
            {([
              { key: 'all', label: locale === 'ar' ? 'كل الأنواع' : 'All types', count: typeCounts.all },
              { key: 'account', label: locale === 'ar' ? 'الحسابات الأساسية' : 'Main accounts', count: typeCounts.account },
              { key: 'project', label: locale === 'ar' ? 'المشاريع' : 'Projects', count: typeCounts.project },
            ] as const).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTypeFilter(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${typeFilter === item.key
                  ? 'bg-[#0F172A] text-white dark:bg-[#1D61E7]'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>{item.label}</span>
                <span className="text-[10px] opacity-80 tabular-nums">({item.count})</span>
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/50 p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Grid view"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${viewMode === 'grid'
              ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
              : 'text-muted-foreground hover:text-foreground'
              }`}
          >
            <LayoutGrid className="size-3.5" />
            <span className="hidden sm:inline">{t('closedClients.viewGrid') || 'Profiles'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-label="Table view"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${viewMode === 'list'
              ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
              : 'text-muted-foreground hover:text-foreground'
              }`}
          >
            <List className="size-3.5" />
            <span className="hidden sm:inline">{t('closedClients.viewList') || 'List'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <Card className="border border-dashed border-border bg-muted/30">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Users className="size-11 text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground max-w-sm">
              {searchQuery ? `No results for "${searchQuery}"` : t('closedClients.noClients')}
            </p>
          </CardContent>
        </Card>
      ) : viewMode === 'list' ? (
        <Card className="border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('clients.clientName') || 'Client'}</TableHead>
                <TableHead>{t('clients.statusLabel') || 'Status'}</TableHead>
                <TableHead>{t('clients.phone') || 'Contact'}</TableHead>
                <TableHead>{t('closedClients.clientSince')}</TableHead>
                <TableHead>{t('clients.deliverables')}</TableHead>
                <TableHead className="w-[60px] text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((client) => {
                const summary = getDeliverableSummary(client);
                const incomplete = isSetupIncomplete(client);
                return (
                  <TableRow
                    key={client.id}
                    className="cursor-pointer hover:bg-muted/40"
                    onClick={() => router.push(`/dashboard/closed-clients/${client.id}`)}
                  >
                    <TableCell>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="size-9 rounded-xl bg-[#1D61E7]/10 text-[#1D61E7] dark:bg-primary/15 dark:text-primary flex items-center justify-center font-bold text-xs shrink-0">
                          {getInitials(client.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-sm text-foreground">
                            <span className="truncate">{client.name}</span>
                            <EngagementTypeBadge type={engagementTypeOf(client)} />
                            {incomplete && (
                              <span title={t('closedClients.incompleteSetupDesc')}>
                                <AlertCircle className="size-3.5 text-amber-500 shrink-0" />
                              </span>
                            )}
                          </div>
                          {client.company && (
                            <p className="text-xs text-muted-foreground truncate">{client.company}</p>
                          )}
                          {renderWorkflowStep(client)}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-semibold ${client.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300'
                          : 'bg-muted text-muted-foreground border-border'
                          }`}
                      >
                        {client.status === 'active' ? t('closedClients.activeStatus') : t('closedClients.inactiveStatus')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {client.phone || client.email || '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {client.start_date ? formatDate(client.start_date) : '—'}
                    </TableCell>
                    <TableCell>
                      {summary.total > 0 ? (
                        <div className="flex items-center gap-2.5 min-w-[140px]">
                          <div className="h-1.5 flex-1 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${summary.isComplete ? 'bg-emerald-500' : 'bg-[#1D61E7]'}`}
                              style={{ width: `${summary.pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-foreground">
                            {summary.done}/{summary.total}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-end" onClick={(e) => e.stopPropagation()}>
                      {renderActionsMenu(client)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((client) => {
            const summary = getDeliverableSummary(client);
            const incomplete = isSetupIncomplete(client);
            return (
              <Card
                key={client.id}
                className="border border-border bg-card hover:shadow-md hover:border-[#1D61E7]/40 transition-all duration-200 cursor-pointer group"
              >
                <CardContent
                  className="p-4 sm:p-5 flex flex-col gap-3.5"
                  onClick={() => router.push(`/dashboard/closed-clients/${client.id}`)}
                >
                  {/* Top Row: Avatar, Name/Company, Status & Actions */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="size-10 rounded-xl bg-[#1D61E7]/10 text-[#1D61E7] dark:bg-primary/15 dark:text-primary flex items-center justify-center font-bold text-sm shrink-0">
                        {getInitials(client.name)}
                      </div>
                      <div className="text-start min-w-0">
                        <h3 className="text-sm font-bold text-foreground leading-snug flex items-center gap-1.5" title={client.name}>
                          <span className="truncate">{client.name}</span>
                          <EngagementTypeBadge type={engagementTypeOf(client)} />
                          {incomplete && (
                            <button
                              type="button"
                              title={t('closedClients.incompleteSetupDesc')}
                              onClick={(e) => {
                                e.stopPropagation();
                                resetClientForm(client);
                              }}
                              className="inline-flex items-center justify-center text-amber-500 hover:text-amber-600 shrink-0 cursor-pointer"
                            >
                              <AlertCircle className="size-3.5" />
                            </button>
                          )}
                        </h3>
                        <p className="text-xs text-muted-foreground truncate" title={client.company || ''}>
                          {client.company || (locale === 'ar' ? 'ملف عميل' : 'Client profile')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold px-2 py-0.5 ${client.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300'
                          : 'bg-muted text-muted-foreground border-border'
                          }`}
                      >
                        {client.status === 'active' ? t('closedClients.activeStatus') : t('closedClients.inactiveStatus')}
                      </Badge>
                      {renderActionsMenu(client)}
                    </div>
                  </div>

                  {/* Single Compact Meta Line */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground min-h-[20px]">
                    {client.phone ? (
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <Phone className="size-3 text-[#1D61E7]/80 shrink-0" />
                        <span className="truncate">{client.phone}</span>
                      </span>
                    ) : client.email ? (
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <Mail className="size-3 text-[#1D61E7]/80 shrink-0" />
                        <span className="truncate">{client.email}</span>
                      </span>
                    ) : null}
                    {client.start_date && (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <Calendar className="size-3 text-[#1D61E7]/80 shrink-0" />
                        <span>{formatDate(client.start_date)}</span>
                      </span>
                    )}
                  </div>

                  {workflow[client.id] && <div className="-mt-1">{renderWorkflowStep(client)}</div>}

                  {/* Single Unified Deliverable Progress Strip */}
                  <div className="pt-2.5 border-t border-border/60 space-y-1.5">
                    {summary.total > 0 ? (
                      <>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground font-medium">
                            {t('clients.deliverables')}
                          </span>
                          <span
                            className={`font-bold tabular-nums ${summary.isComplete ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'
                              }`}
                          >
                            {summary.done}/{summary.total} ({summary.pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${summary.isComplete ? 'bg-emerald-500' : 'bg-[#1D61E7]'
                              }`}
                            style={{ width: `${summary.pct}%` }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{t('clients.deliverables')}</span>
                        <span>{client.other_deliverables ? client.other_deliverables : (locale === 'ar' ? 'غير محدد' : 'Not configured')}</span>
                      </div>
                    )}
                  </div>

                  {/* Compact Footer CTA */}
                  <div className="flex items-center justify-end pt-0.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D61E7] dark:text-primary group-hover:gap-1.5 transition-all">
                      {t('closedClients.viewDetails')}
                      <ChevronRight className="size-3.5 rtl:rotate-180" />
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── CLIENT CREATE / EDIT MODAL ── */}
      <Modal
        isOpen={clientModalOpen}
        onClose={() => setClientModalOpen(false)}
        title={modalMode === 'create' ? t('clients.addClient') : t('clients.editClient')}
        maxWidth={640}
      >
        <form onSubmit={handleClientSubmit} className="flex flex-col gap-4 text-start">
          {errorMsg && (
            <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs p-2.5 rounded-md">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_name">{t('clients.clientName')} *</Label>
              <Input
                id="c_name"
                placeholder="e.g. John Doe"
                value={clientForm.name}
                onChange={e => setClientForm({ ...clientForm, name: e.target.value })}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_company">{t('clients.company')}</Label>
              <Input
                id="c_company"
                placeholder="e.g. Acme Corp"
                value={clientForm.company}
                onChange={e => setClientForm({ ...clientForm, company: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>{locale === 'ar' ? 'النوع' : 'Type'}</Label>
            <div className="inline-flex w-fit items-center gap-1 rounded-[10px] border border-border bg-muted/50 p-1">
              {(['account', 'project'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setClientForm({ ...clientForm, engagement_type: type })}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${clientForm.engagement_type === type
                    ? 'bg-[#0F172A] text-white dark:bg-[#1D61E7]'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {type === 'project'
                    ? (locale === 'ar' ? 'مشروع' : 'Project')
                    : (locale === 'ar' ? 'حساب أساسي' : 'Main account')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_email">{t('clients.email')}</Label>
              <Input
                id="c_email"
                type="email"
                placeholder="john@example.com"
                value={clientForm.email}
                onChange={e => setClientForm({ ...clientForm, email: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_phone">{t('clients.phone')}</Label>
              <Input
                id="c_phone"
                placeholder="e.g. +20 123..."
                value={clientForm.phone}
                onChange={e => setClientForm({ ...clientForm, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_status">{t('clients.statusLabel')}</Label>
              <Select
                value={clientForm.status}
                onValueChange={v => setClientForm({ ...clientForm, status: v as Client['status'] })}
              >
                <SelectTrigger id="c_status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">🟢 {t('clients.active')}</SelectItem>
                  <SelectItem value="inactive">🔴 {t('clients.inactive')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c_start">{t('clients.startDate')}</Label>
              <Input
                id="c_start"
                type="date"
                value={clientForm.start_date}
                onChange={e => setClientForm({ ...clientForm, start_date: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="c_address">{t('clients.address')}</Label>
            <Input
              id="c_address"
              placeholder="e.g. 123 Main St, Cairo, Egypt"
              value={clientForm.address}
              onChange={e => setClientForm({ ...clientForm, address: e.target.value })}
            />
          </div>



          <div className="flex justify-end gap-3 pt-3 border-t">
            <Button type="button" variant="outline" onClick={() => setClientModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t('common.loading') : t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
