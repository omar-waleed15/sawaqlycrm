'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess } from '@/lib/featureAccess';
import { tasksApi, contractsApi } from '@/lib/api';
import { DashboardStats, Task, FinanceStats } from '@/types';
import TaskCard from '@/components/TaskCard';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { sortActiveTasks } from '@/lib/taskSortUtils';
import { Badge } from '@/components/ui/badge';
import { getCairoTodayString, formatCairoDate, getCairoDateParts } from '@/lib/dateUtils';
import {
  Plus,
  ArrowRight,
  ClipboardList,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Users,
  Briefcase,
  DollarSign,
  TrendingUp,
  Clock,
  TrendingDown,
} from 'lucide-react';

// Loaded only when shown, so the page itself opens faster.
function SectionLoading() {
  return (
    <div className="loading-spinner" style={{ minHeight: 160 }}>
      <div className="spinner" />
    </div>
  );
}
const SalesDashboard = dynamic(() => import('@/components/SalesDashboard'), { loading: SectionLoading });

function formatCurrency(amount: number, locale: string): string {
  const formatted = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
  }).format(amount);
  return formatted.replace('US$', '$').replace('USD', '$').replace('دولار أمريكي', '$');
}

// PIPELINE_STAGES removed

export default function DashboardPage() {
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const { hasFeature } = useFeatureAccess();

  const isOwner = user?.role === 'owner';
  const isTeamLeader = user?.role === 'team_leader';
  const isSales = !isOwner && hasFeature('dashboard.sales_panel');
  const isDeveloper = user?.role === 'developer';
  const isGraphicDesigner = user?.role === 'graphic_designer';
  const isVideoEditor = user?.role === 'video_editor';
  const isReelMaker = user?.role === 'reel_maker';
  const isMember = user?.role === 'member' || isDeveloper || isGraphicDesigner || isVideoEditor || isReelMaker || user?.role === 'hr';
  const isModerator = user?.role === 'moderation';
  const isAccountManager = user?.role === 'account_manager';
  const isContentCreator = user?.role === 'content_creator' || user?.role === 'content_creator_intern';

  const showFinanceAndClients = hasFeature('dashboard.overview_finance');
  const showTasks = hasFeature('dashboard.overview_tasks');
  const isTaskAdmin = isOwner || isTeamLeader || isModerator || isAccountManager;
  const canCreateTasks = hasFeature('tasks.action.manage');
  const canViewFinancePage = hasFeature('finance');
  const canViewTasksPage = hasFeature('tasks');

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [recentTasks, setRecentTasks] = useState<Task[]>([]);
  const [financeStats, setFinanceStats] = useState<FinanceStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);

  // Load task data
  const loadDashboardTasks = () => {
    if (!showTasks) { setLoading(false); return; }
    Promise.all([
      tasksApi.stats(),
      tasksApi.list(),
    ]).then(([statsData, tasksData]) => {
      setStats(statsData.stats);
      setAllTasks(tasksData.tasks);
      setRecentTasks(tasksData.tasks.slice(0, 6));
    }).catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDashboardTasks();
  }, [showTasks]);

  // Load owner/sales analytics data
  useEffect(() => {
    if (!showFinanceAndClients) { setAnalyticsLoading(false); return; }
    contractsApi.stats().then((financeData) => {
      setFinanceStats(financeData.stats);
    }).catch(console.error)
      .finally(() => setAnalyticsLoading(false));
  }, [showFinanceAndClients]);

  // Personal workload calculation
  const myTasks = allTasks.filter(task =>
    task.task_assignees?.some(a => a.user_id === user?.id)
  );

  const myActiveTasks = sortActiveTasks(
    myTasks.filter(task => {
      const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
      return myAssignee?.status !== 'completed';
    }),
    user?.id
  );

  const myInProgressCount = myTasks.filter(task => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    return myAssignee?.status === 'in_progress';
  }).length;

  const myCompletedCount = myTasks.filter(task => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    return myAssignee?.status === 'completed';
  }).length;

  const todayStr = getCairoTodayString();
  const myOverdueCount = myTasks.filter(task => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    return task.due_date && task.due_date < todayStr && myAssignee?.status !== 'completed' && myAssignee?.status !== 'submitted';
  }).length;

  // Time performance statistics for all employees
  const myCompletedTasksWithEstimate = myTasks.filter(task => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    return myAssignee?.status === 'completed' && task.estimated_time_minutes != null && task.estimated_time_minutes > 0;
  });

  const myOnTimeCount = myCompletedTasksWithEstimate.filter(task => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    const estimatedSec = (task.estimated_time_minutes || 0) * 60;
    const actualSec = myAssignee?.total_time_spent || 0;
    return actualSec <= estimatedSec;
  }).length;

  const myOnTimeRate = myCompletedTasksWithEstimate.length > 0
    ? Math.round((myOnTimeCount / myCompletedTasksWithEstimate.length) * 100)
    : null;

  const myTotalEstimatedSec = myCompletedTasksWithEstimate.reduce((sum, task) => sum + ((task.estimated_time_minutes || 0) * 60), 0);
  const myTotalActualSec = myCompletedTasksWithEstimate.reduce((sum, task) => {
    const myAssignee = task.task_assignees?.find(a => a.user_id === user?.id);
    return sum + (myAssignee?.total_time_spent || 0);
  }, 0);

  const myNetVarianceSec = myTotalEstimatedSec - myTotalActualSec;

  const formatHoursMinutes = (totalSec: number) => {
    const absSec = Math.abs(totalSec);
    const hrs = Math.floor(absSec / 3600);
    const mins = Math.round((absSec % 3600) / 60);
    if (hrs === 0) return `${mins}m`;
    return `${hrs}h ${mins}m`;
  };

  const today = formatCairoDate(new Date(), locale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const getGreetingKey = () => {
    const hr = getCairoDateParts().hour;
    if (hr < 12) return 'dashboard.greeting.morning';
    if (hr < 17) return 'dashboard.greeting.afternoon';
    return 'dashboard.greeting.evening';
  };

  if (isSales) {
    return (
      <div className="page-container fade-in pb-12">
        <div className="page-header flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="page-header-left">
            <h1 className="page-header-title">
              {t(getGreetingKey())}, {user?.name?.split(' ')[0]} 👋
            </h1>
            <p className="page-header-subtitle">{t('dashboard.salesWorkspaceSubtitle', { date: today })}</p>
          </div>
        </div>
        <SalesDashboard />
      </div>
    );
  }

  return (
    <div className="page-container fade-in pb-12">
      {/* Header */}
      <div className="page-header flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
        <div className="page-header-left">
          <h1 className="page-header-title">
            {t(getGreetingKey())}, {user?.name?.split(' ')[0]} 👋
          </h1>
          <p className="page-header-subtitle">{today}</p>
        </div>
        {canCreateTasks && (
          <Link href="/dashboard/tasks/create" className={cn(buttonVariants({ variant: "default" }), "gap-1.5 h-9 px-4 shrink-0")}>
            <Plus className="size-4" /> {t('tasks.createTask')}
          </Link>
        )}
      </div>

      {/* SKELETON LOADERS */}
      {((showFinanceAndClients && (loading || analyticsLoading)) || (!showFinanceAndClients && loading)) ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <Card key={i} className="animate-pulse">
                <CardContent className="pt-6">
                  <div className="h-4 bg-muted rounded w-1/3 mb-3" />
                  <div className="h-8 bg-muted rounded w-1/2 mb-2" />
                  <div className="h-3 bg-muted rounded w-2/3" />
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {[...Array(2)].map((_, i) => (
              <Card key={i} className="animate-pulse h-[300px]">
                <CardHeader>
                  <div className="h-5 bg-muted rounded w-1/3" />
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="h-10 bg-muted rounded w-full" />
                  <div className="h-4 bg-muted rounded w-5/6" />
                  <div className="h-4 bg-muted rounded w-2/3" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {/* KPI ROW: Task & Performance Overview */}
          {showTasks && (
            <div className="space-y-6">
              {isTaskAdmin ? (
                <>
                  {/* Task Admin View: Team Workload Overview */}
                  {stats && (
                    <div className="space-y-3">
                      <h3 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                        {locale === 'ar' ? 'إحصائيات الفريق' : 'Team Workload Overview'}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Total Tasks */}
                        <Card className="py-4 gap-2 hover:shadow-md transition-all">
                          <CardContent className="px-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-muted-foreground">{t('dashboard.totalTasks')}</span>
                              <span className="size-7 rounded-lg bg-[#e8f0fe] dark:bg-blue-950/50 text-[#1D61E7] dark:text-blue-400 grid place-items-center">
                                <ClipboardList className="size-3.5" />
                              </span>
                            </div>
                            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{stats.total}</div>
                          </CardContent>
                        </Card>

                        {/* In Progress */}
                        <Card className="py-4 gap-2 hover:shadow-md transition-all">
                          <CardContent className="px-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-muted-foreground">{t('dashboard.inProgress')}</span>
                              <span className="size-7 rounded-lg bg-[#e8f0fe] dark:bg-blue-950/50 text-[#1D61E7] dark:text-blue-400 grid place-items-center">
                                <Zap className="size-3.5" />
                              </span>
                            </div>
                            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{stats.inProgress}</div>
                          </CardContent>
                        </Card>

                        {/* Completed */}
                        <Card className="py-4 gap-2 hover:shadow-md transition-all">
                          <CardContent className="px-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-muted-foreground">{t('status.completed')}</span>
                              <span className="size-7 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 grid place-items-center">
                                <CheckCircle2 className="size-3.5" />
                              </span>
                            </div>
                            <div className="text-2xl font-semibold tracking-tight tabular-nums text-violet-700 dark:text-violet-300">{stats.completed}</div>
                          </CardContent>
                        </Card>

                        {/* Overdue */}
                        <Card className={`py-4 gap-2 hover:shadow-md transition-all ${stats.overdue > 0 ? 'border-rose-200 dark:border-rose-900/60' : ''
                          }`}>
                          <CardContent className="px-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-muted-foreground">{t('dashboard.overdueTasks')}</span>
                              <span className={`size-7 rounded-lg grid place-items-center ${stats.overdue > 0 ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400' : 'bg-muted text-muted-foreground'}`}>
                                <AlertTriangle className="size-3.5" />
                              </span>
                            </div>
                            <div className={`text-2xl font-semibold tracking-tight tabular-nums ${stats.overdue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>
                              {stats.overdue}
                            </div>
                          </CardContent>
                        </Card>
                      </div>
                    </div>
                  )}

                  {/* Admin Personal Efficiency Strip when Finance hidden; otherwise rendered alongside Revenue below */}
                  {!showFinanceAndClients && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <Card className="hover:shadow-md transition-shadow border-[#1D61E7]/20 bg-[#1D61E7]/[0.03]">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-xs font-medium text-muted-foreground">{t('dashboard.onTimeCompletion')}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-2xl font-semibold tabular-nums text-[#1D61E7]">
                            {myOnTimeRate !== null ? `${myOnTimeRate}%` : '—'}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 truncate">
                            {myCompletedTasksWithEstimate.length > 0
                              ? t('dashboard.onTimeTasksDesc', { count: myOnTimeCount, total: myCompletedTasksWithEstimate.length })
                              : (locale === 'ar' ? 'لا توجد مهام بوقت مقدر' : 'No estimated tasks yet')}
                          </p>
                        </CardContent>
                      </Card>

                      <Card className="hover:shadow-md transition-shadow">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-xs font-medium text-muted-foreground">{t('dashboard.timeEfficiency')}</span>
                        </CardHeader>
                        <CardContent>
                          <div className={`text-2xl font-semibold tabular-nums ${myCompletedTasksWithEstimate.length === 0
                            ? 'text-muted-foreground'
                            : myNetVarianceSec >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                            }`}>
                            {myCompletedTasksWithEstimate.length > 0
                              ? (myNetVarianceSec >= 0
                                ? `+${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'مُوفّر' : 'Saved'}`
                                : `-${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'زائد' : 'Exceeded'}`)
                              : '—'}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 truncate">
                            {t('dashboard.timeSavedDesc')}
                          </p>
                        </CardContent>
                      </Card>
                    </div>
                  )}
                </>
              ) : (
                /* Non-Admin Employee View: Personal Workload + Time Performance Cards (No Duplicates) */
                <div className="space-y-6">
                  {/* Workload Row */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {locale === 'ar' ? 'مهامي وإحصائياتي' : 'My Workload Overview'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {/* My Active Tasks */}
                      <Card className="hover:shadow-md transition-shadow border-[#1D61E7]/15 bg-[#1D61E7]/5 dark:bg-[#1D61E7]/5">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{locale === 'ar' ? 'مهامي النشطة' : 'My Active Tasks'}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-3xl font-extrabold text-[#1D61E7]">{myActiveTasks.length}</div>
                          <p className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {locale === 'ar' ? 'المهام غير المنتهية' : 'Pending assigned tasks'}
                          </p>
                        </CardContent>
                      </Card>

                      {/* My In Progress */}
                      <Card className="hover:shadow-md transition-shadow">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{locale === 'ar' ? 'قيد التنفيذ' : 'In Progress'}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-3xl font-extrabold text-blue-600 dark:text-blue-400">{myInProgressCount}</div>
                          <p className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {locale === 'ar' ? 'قيد العمل حالياً' : 'Currently active tasks'}
                          </p>
                        </CardContent>
                      </Card>

                      {/* My Completed */}
                      <Card className="hover:shadow-md transition-shadow">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{locale === 'ar' ? 'مكتملة' : 'Completed'}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-3xl font-extrabold text-green-600 dark:text-green-400">{myCompletedCount}</div>
                          <p className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {locale === 'ar' ? 'أُنجزت بنجاح' : 'Tasks delivered successfully'}
                          </p>
                        </CardContent>
                      </Card>

                      {/* My Overdue */}
                      <Card className={`hover:shadow-md transition-all duration-200 ${myOverdueCount > 0 ? 'border-rose-200 bg-rose-50/20 dark:bg-rose-950/5' : ''
                        }`}>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{locale === 'ar' ? 'متأخرة' : 'Overdue'}</span>
                        </CardHeader>
                        <CardContent>
                          <div className={`text-3xl font-extrabold ${myOverdueCount > 0 ? 'text-rose-600' : ''}`}>{myOverdueCount}</div>
                          <p className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {locale === 'ar' ? 'تجاوزت الموعد المحدد' : 'Incomplete tasks past deadline'}
                          </p>
                        </CardContent>
                      </Card>
                    </div>
                  </div>

                  {/* Time Intelligence & Performance Row */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {locale === 'ar' ? 'أدائي في كفاءة الوقت والإنجاز' : 'My Performance & Velocity'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {/* Weekly Completed Tasks */}
                      <Card className="hover:shadow-md transition-shadow border-teal-200/80 bg-teal-50/30 dark:bg-teal-950/10">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{t('dashboard.weeklyCompletedTasks')}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-3xl font-extrabold text-teal-700 dark:text-teal-300">
                            {stats?.completedThisWeek ?? 0}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {t('dashboard.completedLastWeek')}: <span className="font-extrabold text-foreground">{stats?.completedLastWeek ?? 0}</span>
                          </p>
                        </CardContent>
                      </Card>

                      {/* On-Time Completion Rate */}
                      <Card className="hover:shadow-md transition-shadow border-[#1D61E7]/25 bg-[#1D61E7]/[0.04]">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{t('dashboard.onTimeCompletion')}</span>
                        </CardHeader>
                        <CardContent>
                          <div className="text-3xl font-extrabold text-[#1D61E7] dark:text-[#60a5fa] tabular-nums">
                            {myOnTimeRate !== null ? `${myOnTimeRate}%` : '—'}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {myCompletedTasksWithEstimate.length > 0
                              ? t('dashboard.onTimeTasksDesc', { count: myOnTimeCount, total: myCompletedTasksWithEstimate.length })
                              : (locale === 'ar' ? 'لا توجد مهام بوقت مقدر' : 'No estimated tasks completed yet')}
                          </p>
                        </CardContent>
                      </Card>

                      {/* Time Saved / Wasted */}
                      <Card className={`hover:shadow-md transition-shadow ${myCompletedTasksWithEstimate.length > 0
                        ? myNetVarianceSec >= 0
                          ? 'border-emerald-200 bg-emerald-50/30 dark:bg-emerald-950/10'
                          : 'border-amber-200 bg-amber-50/30 dark:bg-amber-950/10'
                        : ''
                        }`}>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                          <span className="text-sm font-medium text-muted-foreground">{t('dashboard.timeEfficiency')}</span>
                        </CardHeader>
                        <CardContent>
                          <div className={`text-3xl font-extrabold ${myCompletedTasksWithEstimate.length === 0
                            ? 'text-muted-foreground'
                            : myNetVarianceSec >= 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-300'
                            }`}>
                            {myCompletedTasksWithEstimate.length > 0
                              ? (myNetVarianceSec >= 0
                                ? `+${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'مُوفّر' : 'Saved'}`
                                : `-${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'زائد' : 'Exceeded'}`)
                              : '—'}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 uppercase tracking-wider font-semibold">
                            {t('dashboard.timeSavedDesc')}
                          </p>
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DETAILS SECTION */}
          {showFinanceAndClients ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Column: Finance Analytics + Spark Trend */}
              <Card className="lg:col-span-7 py-5 gap-4 hover:shadow-md transition-shadow">
                <CardHeader className="px-5 pb-3 border-b border-border/70 flex flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="size-9 rounded-[10px] bg-[#e8f0fe] dark:bg-blue-950/50 text-[#1D61E7] grid place-items-center shrink-0">
                      <DollarSign className="size-4" />
                    </div>
                    <div>
                      <CardTitle className="text-[15px] font-semibold">{t('dashboard.revenueBilling')}</CardTitle>
                      <CardDescription className="text-xs mt-0.5">{t('dashboard.revenueBillingDesc')}</CardDescription>
                    </div>
                  </div>
                  {canViewFinancePage && (
                    <Link href="/dashboard/finance" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 text-xs font-semibold gap-1 text-[#1D61E7] hover:text-[#1553c7]")}>
                      {t('dashboard.viewAll')} <ArrowRight className="size-3.5 rtl:rotate-180" />
                    </Link>
                  )}
                </CardHeader>

                <CardContent className="px-5 flex flex-col gap-5">
                  {financeStats ? (
                    <>
                      {/* Revenue Curve Preview */}
                      <div className="rounded-xl border border-border/80 bg-muted/30 p-4">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-medium text-muted-foreground">{t('dashboard.monthlyRevenue')}</span>
                          <Badge variant="outline" className="bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300 text-[11px]">
                            <TrendingUp className="size-3" /> {formatCurrency(financeStats.monthlyRevenue, locale)}
                          </Badge>
                        </div>
                        <svg viewBox="0 0 420 96" className="w-full h-24 overflow-visible" fill="none">
                          <defs>
                            <linearGradient id="mrrFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#1D61E7" stopOpacity="0.18" />
                              <stop offset="100%" stopColor="#1D61E7" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>
                          <path d="M 8 82 C 80 74, 150 62, 220 48 C 290 34, 355 24, 412 16 L 412 92 L 8 92 Z" fill="url(#mrrFill)" />
                          <path d="M 8 82 C 80 74, 150 62, 220 48 C 290 34, 355 24, 412 16" stroke="#1D61E7" strokeWidth="2.5" strokeLinecap="round" />
                          <circle cx="412" cy="16" r="4.5" fill="#1D61E7" stroke="#ffffff" strokeWidth="2" />
                        </svg>
                      </div>

                      {/* 3 Bottom Metrics Row */}
                      <div className="grid grid-cols-3 gap-3 pt-1">
                        <div className="p-3 rounded-xl border border-border bg-card">
                          <div className="text-[11px] font-medium text-muted-foreground">{t('dashboard.monthlyRevenue')}</div>
                          <div className="text-lg font-semibold tabular-nums mt-0.5">{formatCurrency(financeStats.monthlyRevenue, locale)}</div>
                        </div>
                        <div className="p-3 rounded-xl border border-border bg-card">
                          <div className="text-[11px] font-medium text-muted-foreground">{t('dashboard.activeProjects')}</div>
                          <div className="text-lg font-semibold tabular-nums mt-0.5">{financeStats.activeProjects}</div>
                        </div>
                        <div className="p-3 rounded-xl border border-border bg-card">
                          <div className="text-[11px] font-medium text-muted-foreground">{t('dashboard.renewals30d')}</div>
                          <div className={`text-lg font-semibold tabular-nums mt-0.5 ${financeStats.upcomingRenewalsCount > 0 ? 'text-amber-600' : ''}`}>
                            {financeStats.upcomingRenewalsCount}
                          </div>
                        </div>
                      </div>

                      {financeStats.upcomingRenewalsCount > 0 ? (
                        <div className="flex items-center justify-between gap-3 p-3 border border-s-4 border-s-amber-500 bg-amber-50/40 dark:bg-amber-950/10 rounded-xl text-amber-950 dark:text-amber-300">
                          <div className="flex items-center gap-2 overflow-hidden">
                            <AlertTriangle className="size-4 text-amber-500 shrink-0" />
                            <span className="text-xs truncate font-medium">
                              {t('dashboard.renewingSoon', { count: financeStats.upcomingRenewalsCount })}
                            </span>
                          </div>
                          {canViewFinancePage && (
                            <Link href="/dashboard/finance" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-7 text-xs font-semibold shrink-0")}>{t('dashboard.review')}</Link>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 p-3 border border-s-4 border-s-[#1D61E7] bg-[#e8f0fe]/50 dark:bg-blue-950/20 rounded-xl text-[#1D61E7] dark:text-blue-300">
                          <CheckCircle2 className="size-4 shrink-0" />
                          <span className="text-xs font-medium">{t('dashboard.allAccountsPaid')}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-center py-10 text-xs text-muted-foreground italic">
                      {t('dashboard.noFinancialMetrics')}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Right Column: Personal Time Efficiency Gauge */}
              <Card className="lg:col-span-5 py-5 gap-4 hover:shadow-md transition-shadow">
                <CardHeader className="px-5 pb-3 border-b border-border/70 flex flex-row items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-[10px] bg-muted text-foreground/80 grid place-items-center shrink-0">
                      <TrendingUp className="size-4" />
                    </div>
                    <CardTitle className="text-[15px] font-semibold">
                      {locale === 'ar' ? 'كفاءة الوقت الشخصية' : 'Personal Time Efficiency'}
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="px-5 flex flex-col justify-between gap-5 flex-1">
                  {/* Semi-Gauge */}
                  <div className="flex flex-col items-center justify-center py-2">
                    <svg viewBox="0 0 180 100" className="w-44 h-24">
                      <path
                        d="M 20 88 A 70 70 0 0 1 160 88"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="12"
                        strokeLinecap="round"
                        className="text-muted"
                      />
                      <path
                        d="M 20 88 A 70 70 0 0 1 160 88"
                        fill="none"
                        stroke="#1D61E7"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray="220"
                        strokeDashoffset={220 - (220 * (myOnTimeRate ?? 0)) / 100}
                      />
                    </svg>
                    <div className="-mt-7 text-center">
                      <div className="text-3xl font-semibold tabular-nums text-foreground">
                        {myOnTimeRate !== null ? `${myOnTimeRate}%` : '—'}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">{t('dashboard.onTimeCompletion')}</div>
                    </div>
                  </div>

                  {/* Breakdown Progress Bars */}
                  <div className="space-y-3 pt-1">
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-foreground/80">{t('dashboard.onTimeCompletion')}</span>
                        <span className="font-semibold tabular-nums">{myOnTimeRate !== null ? `${myOnTimeRate}%` : '—'}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className="h-full rounded-full bg-[#1D61E7]" style={{ width: `${myOnTimeRate ?? 0}%` }} />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-foreground/80">{t('status.completed')}</span>
                        <span className="font-semibold tabular-nums">
                          {stats && stats.total > 0 ? `${Math.round((stats.completed / stats.total) * 100)}%` : '0%'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${stats && stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0}%` }}
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-muted/40 border border-border flex items-center justify-between text-xs">
                      <span className="text-muted-foreground font-medium">{t('dashboard.timeEfficiency')}</span>
                      <span className={`font-semibold tabular-nums ${myNetVarianceSec >= 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {myCompletedTasksWithEstimate.length > 0
                          ? (myNetVarianceSec >= 0
                            ? `+${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'مُوفّر' : 'Saved'}`
                            : `-${formatHoursMinutes(myNetVarianceSec)} ${locale === 'ar' ? 'زائد' : 'Exceeded'}`)
                          : '—'}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : showTasks ? (
            // TEAM LEADER / MEMBER DETAILS VIEW
            <div className="w-full">
              <Card className="hover:shadow-md transition-shadow">
                <CardHeader className="border-b pb-4 flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2">
                      <AlertTriangle className="size-4 text-rose-500" /> {t('dashboard.actionablePriorities')}
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">{t('dashboard.actionablePrioritiesDesc')}</CardDescription>
                  </div>
                  {canViewTasksPage && (
                    <Link href="/dashboard/tasks" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 text-xs font-semibold gap-1 text-[#1D61E7] hover:text-[#1553c7]")}>
                      {t('tasks.title')} <ArrowRight className="size-3.5" />
                    </Link>
                  )}
                </CardHeader>

                <CardContent className="pt-5">
                  {recentTasks.filter(t => t.status !== 'completed' && (t.priority === 'urgent' || t.priority === 'high')).length > 0 ? (
                    <div className="tasks-grid">
                      {recentTasks
                        .filter(t => t.status !== 'completed' && (t.priority === 'urgent' || t.priority === 'high'))
                        .slice(0, 3)
                        .map(task => (
                          <TaskCard
                            key={task.id}
                            task={task}
                            onTaskUpdated={loadDashboardTasks}
                            onTaskDeleted={loadDashboardTasks}
                          />
                        ))
                      }
                    </div>
                  ) : (
                    <div className="text-center py-10 text-xs text-muted-foreground italic">
                      {t('dashboard.noUrgentTasks')}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      )}
      {/* MY ASSIGNED TASKS (For Admins/TLs/Management who have tasks assigned to them) */}
      {showTasks && !loading && isTaskAdmin && myActiveTasks.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <span className="size-2 rounded-full bg-[#1D61E7] animate-pulse" />
              {locale === 'ar' ? 'مهامي النشطة المسندة إلي' : 'My Active Assigned Tasks'}
              <Badge variant="secondary" className="text-xs bg-[#1D61E7]/10 text-[#1D61E7] dark:bg-[#1D61E7]/20 dark:text-[#1D61E7]">
                {myActiveTasks.length}
              </Badge>
            </h2>
          </div>
          <div className="tasks-grid">
            {myActiveTasks.slice(0, 6).map(task => (
              <TaskCard
                key={task.id}
                task={task}
                onTaskUpdated={loadDashboardTasks}
                onTaskDeleted={loadDashboardTasks}
              />
            ))}
          </div>
        </div>
      )}

      {/* RECENT TASKS GRID */}
      {showTasks && !loading && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <h2 className="text-base font-bold text-foreground">
              {isTaskAdmin ? t('dashboard.recentTeamActivity') : t('dashboard.myRecentTasks')}
            </h2>
            {canViewTasksPage && (
              <Link href="/dashboard/tasks" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8 text-xs font-semibold")}>
                {t('dashboard.viewAllTasks')} {locale === 'ar' ? '←' : '→'}
              </Link>
            )}
          </div>

          {recentTasks.length > 0 ? (
            <div className="tasks-grid">
              {sortActiveTasks(recentTasks, user?.id).map(task => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onTaskUpdated={loadDashboardTasks}
                  onTaskDeleted={loadDashboardTasks}
                />
              ))}
            </div>
          ) : (
            <Card className="border-dashed py-12 text-center flex flex-col items-center justify-center">
              <div className="size-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground mb-3">
                <ClipboardList className="size-6" />
              </div>
              <h3 className="font-semibold text-base mb-1">{t('dashboard.noTasksAssigned')}</h3>
              <p className="text-xs text-muted-foreground max-w-sm mb-4">
                {isTaskAdmin ? t('dashboard.adminNoTasksDescLong') : t('dashboard.memberNoTasksDescLong')}
              </p>
              {canCreateTasks && (
                <Link href="/dashboard/tasks/create" className={buttonVariants({ variant: "default", size: "sm" })}>{t('dashboard.createFirst')}</Link>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
