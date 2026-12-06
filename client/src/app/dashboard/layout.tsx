'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { FeatureAccessProvider, useFeatureAccess } from '@/lib/featureAccess';
import FeatureGate from '@/components/FeatureGate';
import Sidebar from '@/components/Sidebar';
import DashboardTopbar from '@/components/DashboardTopbar';
import { Menu, LogOut } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const { hasFeature } = useFeatureAccess();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);

  const getInitials = (name: string) =>
    name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  return (
    <div className="app-layout">
      {/* Mobile Topbar */}
      <header className="mobile-topbar md:hidden flex items-center justify-between px-4 border-b border-border bg-card fixed top-0 left-0 right-0 z-40 h-[68px]">
        <button
          onClick={() => setSidebarOpen(true)}
          className="p-2 -ms-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors relative"
          title={t('nav.openMenu')}
        >
          <Menu className="size-6" />
          {hasUnread && (
            <span className="absolute top-1.5 end-1.5 size-2.5 rounded-full bg-rose-500 animate-pulse border-2 border-card" />
          )}
        </button>
        <div className="flex items-center gap-2">
          <div className="size-8 flex items-center justify-center overflow-hidden shrink-0">
            <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
          </div>
          <span className="text-sm font-semibold text-foreground tracking-tight">{t('common.appName') || 'Sawaqly'}</span>
        </div>
        <div className="flex items-center gap-2">
          {hasFeature('profile') ? (
            <Link href="/dashboard/profile" title={t('nav.myProfile')}>
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="size-8 rounded-lg object-cover shrink-0 border border-border hover:ring-2 hover:ring-[#1D61E7] transition-all"
                  title={`${user.name} (${user.role})`}
                />
              ) : (
                <div className="size-8 rounded-lg bg-[#0F172A] text-[#FFD200] flex items-center justify-center text-[11px] font-semibold shrink-0 hover:ring-2 hover:ring-[#1D61E7] transition-all" title={`${user?.name} (${user?.role})`}>
                  {user?.name ? getInitials(user.name) : '?'}
                </div>
              )}
            </Link>
          ) : (
            user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.name}
                className="size-8 rounded-lg object-cover shrink-0 border border-border"
                title={`${user.name} (${user.role})`}
              />
            ) : (
              <div className="size-8 rounded-lg bg-[#0F172A] text-[#FFD200] flex items-center justify-center text-[11px] font-semibold shrink-0" title={`${user?.name} (${user?.role})`}>
                {user?.name ? getInitials(user.name) : '?'}
              </div>
            )
          )}
          <button
            onClick={logout}
            className="p-2 -me-2 text-muted-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors"
            title={t('common.signOut')}
          >
            <LogOut className="size-5 rtl:rotate-180" />
          </button>
        </div>
      </header>

      {/* Backdrop Overlay for mobile drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 md:hidden transition-opacity duration-300"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onUnreadChange={setHasUnread}
      />
      <main className="main-content flex flex-col">
        <DashboardTopbar hasUnread={hasUnread} />
        <div className="flex-1 min-w-0">
          <FeatureGate>{children}</FeatureGate>
        </div>
      </main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.replace('/login');
      } else if (user.role === 'client') {
        router.replace('/client');
      }
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="loading-spinner" style={{ minHeight: '100vh' }}>
        <div className="spinner" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <FeatureAccessProvider>
      <DashboardShell>{children}</DashboardShell>
    </FeatureAccessProvider>
  );
}
