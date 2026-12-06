'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { clientChatApi } from '@/lib/api';
import { playNotificationSound } from '@/lib/notificationSound';
import { createBackgroundTimer, sendDesktopNotification } from '@/lib/backgroundNotification';
import { Loader2, LogOut, LayoutDashboard, Calendar, FileText, HelpCircle, User, Settings, Globe, MessageSquare, Menu, ChevronRight, Home, Sun, Moon } from 'lucide-react';

export default function ClientPortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const { t, locale, setLocale } = useLanguage();
  const { setTheme, resolvedTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();

  const isLoginPage = pathname === '/login' || pathname === '/client/login';

  useEffect(() => {
    if (!loading && !user && !isLoginPage) {
      router.replace('/login');
    }
  }, [user, loading, isLoginPage, router]);

  // If loading user state on authenticated pages, show minimal loading screen
  if (loading && !isLoginPage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050506] text-[#8f8f9e]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-5 animate-spin text-white" />
          <span className="text-[10px] tracking-widest uppercase font-mono">{t('common.loading')}</span>
        </div>
      </div>
    );
  }

  // If login page, just render the login view directly
  if (isLoginPage) {
    return <>{children}</>;
  }

  // Safeguard: if logged in but not a client role, block access
  if (user && user.role !== 'client') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#050506] text-[#f4f4f5] p-4 text-center select-none font-sans">
        <h1 className="text-sm font-bold uppercase tracking-widest mb-2 text-white">Access Denied</h1>
        <p className="text-xs text-[#8f8f9e] mb-6 max-w-sm font-medium leading-relaxed">This portal is specifically for client accounts. Please sign out and log in to the agency dashboard.</p>
        <button
          onClick={logout}
          className="h-10 px-6 border border-[#2d2d34] bg-[#0c0c0e] hover:bg-[#121214] text-white font-semibold uppercase tracking-widest text-[10px] transition-colors font-mono"
        >
          <LogOut className="size-3.5 me-2 inline" /> Sign Out
        </button>
      </div>
    );
  }

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const prevUnreadChatRef = useRef(false);
  const toggleLocale = () => setLocale(locale === 'en' ? 'ar' : 'en');

  // Check unread chat for client portal
  useEffect(() => {
    if (!user || user.role !== 'client') return;

    if (pathname === '/client/chat') {
      localStorage.setItem('last_read_client_portal_chat_time', new Date().toISOString());
      setHasUnreadChat(false);
      prevUnreadChatRef.current = false;
      return;
    }

    const checkUnreadChat = async () => {
      try {
        const res = await clientChatApi.listMessages(user.id).catch(() => ({ messages: [] }));
        const messages = res.messages || [];
        if (messages.length === 0) return;
        const latestMsg = messages[messages.length - 1];
        if (latestMsg.sender_type === 'user') {
          const lastRead = localStorage.getItem('last_read_client_portal_chat_time');
          const isNew = !lastRead || new Date(latestMsg.created_at) > new Date(lastRead);
          if (isNew && !prevUnreadChatRef.current) {
            playNotificationSound('message');
            sendDesktopNotification(locale === 'ar' ? '💬 رسالة جديدة من فريق العمل' : '💬 New Message from Agency', {
              body: locale === 'ar' ? 'وصلتك رسالة جديدة في المحادثة المباشرة.' : 'You have a new chat message from the agency.',
              tag: 'client-portal-chat',
            });
          }
          prevUnreadChatRef.current = isNew;
          setHasUnreadChat(isNew);
        }
      } catch {
        // Silently swallow background polling errors
      }
    };

    checkUnreadChat();
    const cleanupWorker = createBackgroundTimer(checkUnreadChat, 3000);
    return () => cleanupWorker();
  }, [pathname, user, locale]);

  const navLinks = [
    { label: t('portal.overview'), href: '/client', icon: LayoutDashboard },
    { label: t('portal.chat') || 'Chat', href: '/client/chat', icon: MessageSquare },
    { label: t('portal.contentPlan'), href: '/client/content', icon: FileText },
    { label: t('portal.calendar'), href: '/client/calendar', icon: Calendar },
    { label: t('portal.faq'), href: '/client/faq', icon: HelpCircle },
    { label: t('portal.settings'), href: '/client/settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row font-sans select-none overflow-hidden" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      {/* Mobile Header Bar */}
      <header className="md:hidden flex items-center justify-between px-4 h-14 bg-card border-b border-border shrink-0 z-30">
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 text-muted-foreground hover:bg-muted rounded-lg transition-colors"
        >
          <Menu className="size-5" />
        </button>

        <div className="flex items-center gap-2">
          <div className="size-7 flex items-center justify-center overflow-hidden shrink-0">
            <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
          </div>
          <span className="text-sm font-semibold text-foreground tracking-tight">Sawaqly</span>
        </div>

        <button
          onClick={toggleLocale}
          className="text-xs font-medium text-foreground bg-background border border-border px-2.5 py-1 rounded-lg"
        >
          {locale === 'en' ? 'AR' : 'EN'}
        </button>
      </header>

      {/* Mobile Navigation Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left/Right Sidebar based on locale */}
      <aside
        className={`fixed md:static inset-y-0 z-50 w-60 border-border bg-card text-foreground flex flex-col justify-between shrink-0 transition-transform duration-200 ${locale === 'ar' ? 'right-0 border-l' : 'left-0 border-r'
          } ${mobileMenuOpen ? 'translate-x-0' : (locale === 'ar' ? 'translate-x-full md:translate-x-0' : '-translate-x-full md:translate-x-0')}`}
      >
        <div className="flex flex-col">
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <div className="size-8 flex items-center justify-center overflow-hidden shrink-0">
                <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
              </div>
              <div className="flex flex-col text-start leading-none">
                <span className="text-[15px] font-semibold text-foreground tracking-tight">Sawaqly</span>
                <span className="text-[9.5px] text-muted-foreground uppercase tracking-wider mt-0.5 font-medium">
                  {locale === 'ar' ? 'بوابة العميل' : 'Client Portal'}
                </span>
              </div>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden p-1 text-muted-foreground hover:text-foreground rounded-md"
            >
              <LogOut className="size-4 rotate-180" />
            </button>
          </div>

          {/* Top Quick Controls (Theme + Language) */}
          <div className="px-3.5 pb-3 border-b border-border/70 flex items-center justify-between gap-2">
            <div
              className="inline-flex items-center p-0.5 rounded-[9px] bg-muted/60 border border-border"
              role="group"
              aria-label={t('theme.toggle')}
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`size-6 rounded-[7px] flex items-center justify-center transition-all cursor-pointer ${resolvedTheme !== 'dark'
                  ? 'bg-card text-amber-500 shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
                title={t('theme.light')}
              >
                <Sun className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`size-6 rounded-[7px] flex items-center justify-center transition-all cursor-pointer ${resolvedTheme === 'dark'
                  ? 'bg-[#0F172A] text-[#FFD200] shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
                title={t('theme.dark')}
              >
                <Moon className="size-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[11.5px] bg-card border border-border hover:bg-muted text-foreground rounded-[9px] transition-colors font-semibold cursor-pointer"
              title={t('lang.switch')}
            >
              <Globe className="size-3 text-muted-foreground shrink-0" />
              <span>{locale === 'en' ? 'EN' : 'AR'}</span>
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-col gap-0.5 px-3 py-2.5">
            {navLinks.map((link, idx) => {
              const isActive = pathname === link.href || (link.href === '/client' && pathname === '/');
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2.5 h-[34px] px-2.5 transition-colors text-[13px] relative ${idx === 4 ? 'mt-3 pt-0' : ''
                    } ${isActive
                      ? 'bg-[#0F172A] dark:bg-[#1D61E7] text-white font-medium rounded-[10px]'
                      : 'text-foreground/80 hover:bg-muted hover:text-foreground rounded-[9px]'
                    }`}
                >
                  <Icon className={`size-4 shrink-0 ${isActive ? 'text-[#FFD200]' : 'text-muted-foreground'}`} />
                  <span className="flex-1 truncate">{link.label}</span>
                  {link.href === '/client/chat' && hasUnreadChat && (
                    <span className="size-2 rounded-full bg-[#1D61E7] animate-pulse shrink-0" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-border bg-card flex flex-col gap-2">
          <div className="flex items-center gap-2 px-2 py-1.5 border border-border bg-background rounded-[10px]">
            <div className="size-7 rounded-lg bg-[#0F172A] text-[#FFD200] flex items-center justify-center text-[11px] font-semibold overflow-hidden shrink-0">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt={user.name} className="size-full object-cover" />
              ) : (
                (user?.name || 'C').slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1 text-start">
              <div className="text-xs font-semibold text-foreground truncate">{user?.name}</div>
              <div className="text-[11px] text-muted-foreground truncate leading-tight">
                {locale === 'ar' ? 'حساب عميل' : 'Retainer Client'}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="size-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
              title={t('portal.signOut')}
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-[calc(100vh-3.5rem)] md:h-screen overflow-y-auto bg-background">
        {/* Desktop Topbar */}
        <header className="hidden md:flex h-[68px] px-7 items-center justify-between gap-4 border-b border-border/70 bg-background/95 backdrop-blur-xs shrink-0 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Home className="size-3.5" />
            <span>{locale === 'ar' ? 'بوابة العميل' : 'Client Portal'}</span>
            <ChevronRight className="size-3.5 text-muted-foreground/60 rtl:rotate-180" />
            <span className="font-semibold text-foreground">
              {navLinks.find((l) => pathname === l.href || (l.href === '/client' && pathname === '/'))?.label || t('portal.overview')}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-2 h-9 ps-1.5 pe-3 rounded-[10px] border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <span className="size-6 rounded-[7px] bg-[#0F172A] text-[#FFD200] text-[10.5px] font-semibold grid place-items-center shrink-0">
                {(user?.name || 'C').slice(0, 2).toUpperCase()}
              </span>
              <span className="text-xs font-semibold text-foreground truncate max-w-[140px]">{user?.name}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-4 md:px-8 md:py-7 flex flex-col min-h-0 text-start min-w-0 max-w-[1260px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
