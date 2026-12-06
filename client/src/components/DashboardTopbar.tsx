'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess } from '@/lib/featureAccess';
import { Bell, ChevronRight, Home, Search } from 'lucide-react';

interface DashboardTopbarProps {
  hasUnread?: boolean;
}

const ROUTE_LABELS: Array<{ prefix: string; labelKey: string; fallback: string }> = [
  { prefix: '/dashboard/tasks/create', labelKey: 'createTask.createTask', fallback: 'Create Task' },
  { prefix: '/dashboard/tasks/', labelKey: 'nav.allTasks', fallback: 'Tasks' },
  { prefix: '/dashboard/tasks', labelKey: 'nav.allTasks', fallback: 'Tasks' },
  { prefix: '/dashboard/social/callback', labelKey: 'nav.socialHub', fallback: 'Social Connect' },
  { prefix: '/dashboard/social', labelKey: 'nav.socialHub', fallback: 'Social Hub' },
  { prefix: '/dashboard/content', labelKey: 'nav.content', fallback: 'Content Hub' },
  { prefix: '/dashboard/reminders', labelKey: 'nav.reminders', fallback: 'Reminders' },
  { prefix: '/dashboard/chat', labelKey: 'nav.globalChat', fallback: 'Team Chat' },
  { prefix: '/dashboard/client-chat', labelKey: 'nav.clientChat', fallback: 'Client Chat' },
  { prefix: '/dashboard/team/', labelKey: 'nav.team', fallback: 'Team' },
  { prefix: '/dashboard/team', labelKey: 'nav.team', fallback: 'Team' },
  { prefix: '/dashboard/finance', labelKey: 'nav.finance', fallback: 'Finance' },
  { prefix: '/dashboard/my-salary', labelKey: 'nav.mySalary', fallback: 'My Salary' },
  { prefix: '/dashboard/clients', labelKey: 'nav.clients', fallback: 'Clients' },
  { prefix: '/dashboard/closed-clients', labelKey: 'nav.closedClients', fallback: 'Closed Clients' },
  { prefix: '/dashboard/reports', labelKey: 'nav.reportsHub', fallback: 'Reports Hub' },
  { prefix: '/dashboard/daily', labelKey: 'reports.dailyReports', fallback: 'Daily Reports' },
  { prefix: '/dashboard/ideas', labelKey: 'nav.contentIdeas', fallback: 'Content Ideas' },
  { prefix: '/dashboard/calendar', labelKey: 'nav.calendar', fallback: 'Calendar' },
  { prefix: '/dashboard/sales-calendar', labelKey: 'nav.salesCalendar', fallback: 'Sales Calendar' },
  { prefix: '/dashboard/campaigns', labelKey: 'nav.campaigns', fallback: 'WhatsApp Campaigns' },
  { prefix: '/dashboard/notes', labelKey: 'nav.notes', fallback: 'Notes' },
  { prefix: '/dashboard/roles', labelKey: 'nav.roles', fallback: 'Roles' },
  { prefix: '/dashboard/profile', labelKey: 'nav.myProfile', fallback: 'My Profile' },
  { prefix: '/dashboard/settings', labelKey: 'nav.settings', fallback: 'Settings' },
];

export default function DashboardTopbar({ hasUnread = false }: DashboardTopbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const { hasFeature } = useFeatureAccess();
  const [quickQuery, setQuickQuery] = useState('');

  const sectionLabel = useMemo(() => {
    if (pathname === '/dashboard') {
      return t('nav.dashboard') || 'Overview';
    }
    const matched = ROUTE_LABELS.find((r) => pathname.startsWith(r.prefix));
    if (matched) {
      return t(matched.labelKey) || matched.fallback;
    }
    return t('nav.dashboard') || 'Dashboard';
  }, [pathname, t]);

  const subLabel = useMemo(() => {
    if (pathname.endsWith('/onboarding')) return locale === 'ar' ? 'إعداد العميل' : 'Onboarding';
    if (pathname.endsWith('/edit')) return locale === 'ar' ? 'تعديل المهمة' : 'Edit Task';
    if (pathname.startsWith('/dashboard/tasks/') && pathname !== '/dashboard/tasks/create') {
      return locale === 'ar' ? 'تفاصيل المهمة' : 'Task Details';
    }
    if (pathname.startsWith('/dashboard/closed-clients/') && pathname !== '/dashboard/closed-clients') {
      return locale === 'ar' ? 'ملف العميل' : 'Client Profile';
    }
    if (pathname.startsWith('/dashboard/team/') && pathname !== '/dashboard/team') {
      return locale === 'ar' ? 'ملف العضو' : 'Member Profile';
    }
    return null;
  }, [pathname, locale]);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim().toLowerCase();
    if (!q) return;
    if (q.includes('task')) router.push('/dashboard/tasks');
    else if (q.includes('client') || q.includes('lead')) router.push('/dashboard/clients');
    else if (q.includes('fin') || q.includes('pay') || q.includes('sal')) router.push('/dashboard/finance');
    else if (q.includes('cal')) router.push('/dashboard/calendar');
    else if (q.includes('soc')) router.push('/dashboard/social');
    else if (q.includes('rep')) router.push('/dashboard/reports');
    else if (q.includes('set')) router.push('/dashboard/settings');
    else router.push('/dashboard/tasks');
    setQuickQuery('');
  };

  const getInitials = (name: string) =>
    name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);

  return (
    <header className="hidden md:flex h-[68px] px-7 items-center justify-between gap-4 border-b border-border/70 bg-background/95 backdrop-blur-xs sticky top-0 z-30">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] text-muted-foreground min-w-0">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
        >
          <Home className="size-3.5 shrink-0" />
          <span>{t('nav.dashboard') || 'Dashboard'}</span>
        </Link>
        {pathname !== '/dashboard' && (
          <>
            <ChevronRight className="size-3.5 text-muted-foreground/60 rtl:rotate-180 shrink-0" />
            <span className={subLabel ? 'text-muted-foreground truncate' : 'font-semibold text-foreground truncate'}>
              {sectionLabel}
            </span>
          </>
        )}
        {subLabel && (
          <>
            <ChevronRight className="size-3.5 text-muted-foreground/60 rtl:rotate-180 shrink-0" />
            <span className="font-semibold text-foreground truncate">{subLabel}</span>
          </>
        )}
      </nav>

      {/* Quick Actions */}
      <div className="flex items-center gap-2.5 shrink-0">
        <form onSubmit={handleQuickSearch} className="relative">
          <Search className="size-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder={locale === 'ar' ? 'انتقال سريع (المهام، العملاء...)' : 'Quick jump (tasks, clients...)'}
            aria-label="Quick navigation search"
            className="h-9 w-56 rounded-[10px] border border-border bg-card ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-[#1D61E7] focus:ring-2 focus:ring-[#1D61E7]/15 transition-all"
          />
        </form>

        <Link
          href={hasFeature('reminders') ? '/dashboard/reminders' : '/dashboard/tasks'}
          title={locale === 'ar' ? 'الإشعارات والتذكيرات' : 'Reminders & Notifications'}
          className="relative size-9 rounded-[10px] border border-border bg-card hover:bg-muted text-foreground/80 flex items-center justify-center transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <Bell className="size-4" />
          {hasUnread && (
            <span className="absolute top-2 end-2 size-1.5 rounded-full bg-rose-600 ring-2 ring-card" />
          )}
        </Link>

        {hasFeature('profile') ? (
          <Link
            href="/dashboard/profile"
            className="inline-flex items-center gap-2 h-9 ps-1.5 pe-3 rounded-[10px] border border-border bg-card hover:bg-muted transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <span className="size-6 rounded-[7px] bg-[#0F172A] text-[#FFD200] text-[10.5px] font-semibold grid place-items-center overflow-hidden shrink-0">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt={user.name} className="size-full object-cover" />
              ) : (
                user?.name ? getInitials(user.name) : '?'
              )}
            </span>
            <span className="text-xs font-semibold text-foreground truncate max-w-[120px]">
              {user?.name || 'User'}
            </span>
          </Link>
        ) : (
          <div className="inline-flex items-center gap-2 h-9 ps-1.5 pe-3 rounded-[10px] border border-border bg-card">
            <span className="size-6 rounded-[7px] bg-[#0F172A] text-[#FFD200] text-[10.5px] font-semibold grid place-items-center overflow-hidden shrink-0">
              {user?.name ? getInitials(user.name) : '?'}
            </span>
            <span className="text-xs font-semibold text-foreground truncate max-w-[120px]">
              {user?.name || 'User'}
            </span>
          </div>
        )}
      </div>
    </header>
  );
}
