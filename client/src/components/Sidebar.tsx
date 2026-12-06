'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { useFeatureAccess } from '@/lib/featureAccess';
import { cn } from '@/lib/utils';
import { chatApi, remindersApi, tasksApi, clientChatApi, socialApi } from '@/lib/api';
import { playNotificationSound } from '@/lib/notificationSound';
import { createBackgroundTimer, sendDesktopNotification } from '@/lib/backgroundNotification';
import { initRealtimeSubscriptions } from '@/lib/realtime';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  LayoutDashboard,
  CheckSquare,
  Users,
  Briefcase,
  Lightbulb,
  Calendar,
  CalendarDays,
  Settings,
  LogOut,
  X,
  Globe,
  MessageSquare,
  Archive,
  StickyNote,
  Sun,
  Moon,
  Film,
  FileText,
  Megaphone,
  Shield,
  Wallet,
  UserCircle,
  FileBarChart,
  Share2,
} from 'lucide-react';

interface NavItem {
  href: string;
  labelKey: string;
  icon: React.ElementType;
  featureKey: string;
  group: 'core' | 'operations' | 'account';
  allowedRoles?: string[];
}

const navItems: NavItem[] = [
  { href: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard, featureKey: 'dashboard', group: 'core' },
  { href: '/dashboard/tasks', labelKey: 'nav.allTasks', icon: CheckSquare, featureKey: 'tasks', group: 'core' },
  { href: '/dashboard/social', labelKey: 'nav.socialHub', icon: Share2, featureKey: 'social', group: 'core' },
  { href: '/dashboard/content', labelKey: 'nav.content', icon: Film, featureKey: 'content', group: 'core' },
  { href: '/dashboard/reminders', labelKey: 'nav.reminders', icon: StickyNote, featureKey: 'reminders', group: 'core' },
  { href: '/dashboard/chat', labelKey: 'nav.globalChat', icon: MessageSquare, featureKey: 'chat', group: 'core' },
  { href: '/dashboard/client-chat', labelKey: 'nav.clientChat', icon: MessageSquare, featureKey: 'client_chat', group: 'core' },

  { href: '/dashboard/team', labelKey: 'nav.team', icon: Users, featureKey: 'team', group: 'operations' },
  { href: '/dashboard/finance', labelKey: 'nav.finance', icon: Briefcase, featureKey: 'finance', group: 'operations' },
  { href: '/dashboard/my-salary', labelKey: 'nav.mySalary', icon: Wallet, featureKey: 'my_salary', group: 'operations' },
  { href: '/dashboard/clients', labelKey: 'nav.clients', icon: Users, featureKey: 'clients', group: 'operations' },
  { href: '/dashboard/closed-clients', labelKey: 'nav.closedClients', icon: Archive, featureKey: 'closed_clients', group: 'operations' },
  { href: '/dashboard/reports', labelKey: 'nav.reportsHub', icon: FileBarChart, featureKey: 'reports', group: 'operations' },
  { href: '/dashboard/ideas', labelKey: 'nav.contentIdeas', icon: Lightbulb, featureKey: 'ideas', group: 'operations' },
  { href: '/dashboard/calendar', labelKey: 'nav.calendar', icon: Calendar, featureKey: 'calendar', group: 'operations' },
  { href: '/dashboard/sales-calendar', labelKey: 'nav.salesCalendar', icon: CalendarDays, featureKey: 'sales_calendar', group: 'operations' },
  { href: '/dashboard/campaigns', labelKey: 'nav.campaigns', icon: Megaphone, featureKey: 'campaigns', group: 'operations' },
  { href: '/dashboard/notes', labelKey: 'nav.notes', icon: FileText, featureKey: 'notes', group: 'operations' },

  { href: '/dashboard/roles', labelKey: 'nav.roles', icon: Shield, featureKey: 'roles', group: 'account' },
  { href: '/dashboard/profile', labelKey: 'nav.myProfile', icon: UserCircle, featureKey: 'profile', group: 'account' },
  { href: '/dashboard/settings', labelKey: 'nav.settings', icon: Settings, featureKey: 'settings', group: 'account' },
];

export default function Sidebar({ isOpen, onClose, onUnreadChange }: { isOpen?: boolean; onClose?: () => void; onUnreadChange?: (hasUnread: boolean) => void }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { t, locale, setLocale } = useLanguage();
  const { theme, setTheme, resolvedTheme, toggleTheme } = useTheme();
  const { hasFeature, hasAnyFeature } = useFeatureAccess();

  const [hasNewMessage, setHasNewMessage] = useState(false);
  const [hasNewClientChatMessage, setHasNewClientChatMessage] = useState(false);
  const [hasNewReminder, setHasNewReminder] = useState(false);
  const [hasNewTask, setHasNewTask] = useState(false);
  const [hasNewSocialInbox, setHasNewSocialInbox] = useState(false);

  // Track previous unread flags to play chime on new incoming items
  const prevUnreadRef = useRef({
    reminder: false,
    task: false,
    chat: false,
    clientChat: false,
  });

  // Clear unread on route entry
  useEffect(() => {
    if (pathname.startsWith('/dashboard/chat')) {
      localStorage.setItem('last_read_chat_time', new Date().toISOString());
      setHasNewMessage(false);
    }
    if (pathname.startsWith('/dashboard/client-chat')) {
      localStorage.setItem('last_read_client_chat_time', new Date().toISOString());
      setHasNewClientChatMessage(false);
    }
    if (pathname.startsWith('/dashboard/reminders')) {
      localStorage.setItem('last_read_reminders_time', new Date().toISOString());
      setHasNewReminder(false);
    }
    if (pathname.startsWith('/dashboard/tasks')) {
      localStorage.setItem('last_read_tasks_time', new Date().toISOString());
      setHasNewTask(false);
    }
  }, [pathname]);

  // Unthrottled Web Worker background unread polling loop (runs every 3s even when tab is minimized/hidden)
  useEffect(() => {
    if (!user) return;

    const checkUnreads = async () => {
      if (!user) return;
      try {
        // 1. Check Reminders
        if (hasFeature('reminders')) {
          const remindersRes = await remindersApi.list().catch(() => ({ reminders: [] }));
          const inboxReminders = (remindersRes.reminders || []).filter((r: any) => r.receiver_id === user.id);
          const hasUnreadR = inboxReminders.some((r: any) => !r.read_at);
          if (hasUnreadR && !prevUnreadRef.current.reminder) {
            playNotificationSound('reminder');
            sendDesktopNotification(locale === 'ar' ? '🔔 تذكير جديد' : '🔔 New Reminder Received', {
              body: locale === 'ar' ? 'لديك تذكير جديد في صندوق الوارد.' : 'You have a new reminder waiting in your Inbox.',
              tag: 'reminder-notification',
            });
          }
          prevUnreadRef.current.reminder = hasUnreadR;
          setHasNewReminder(pathname.startsWith('/dashboard/reminders') ? false : hasUnreadR);
        } else {
          setHasNewReminder(false);
        }

        // 2. Check Tasks
        if (hasFeature('tasks')) {
          const tasksRes = await tasksApi.list({ assignee_id: user.id }).catch(() => ({ tasks: [] }));
          const userTasks = tasksRes.tasks || [];
          const lastReadTasks = localStorage.getItem('last_read_tasks_time');
          const hasUnreadT = userTasks.some((t: any) => {
            if (t.status === 'completed' || t.is_archived) return false;
            if (!lastReadTasks) return true;
            return new Date(t.created_at) > new Date(lastReadTasks);
          });
          if (hasUnreadT && !prevUnreadRef.current.task) {
            playNotificationSound('task');
            sendDesktopNotification(locale === 'ar' ? '📋 مهمة جديدة مكلفة لك' : '📋 New Task Assigned', {
              body: locale === 'ar' ? 'تم تكليفك بمهمة جديدة في النظام.' : 'A new task has been assigned to you.',
              tag: 'task-notification',
            });
          }
          prevUnreadRef.current.task = hasUnreadT;
          setHasNewTask(pathname.startsWith('/dashboard/tasks') ? false : hasUnreadT);
        } else {
          setHasNewTask(false);
        }

        // 3. Check Global Chat
        if (hasFeature('chat')) {
          const chatRes = await chatApi.list().catch(() => ({ messages: [] }));
          const messages = chatRes.messages || [];
          if (messages.length > 0) {
            const latestMessage = messages[messages.length - 1];
            if (latestMessage.user_id !== user.id) {
              const lastReadChat = localStorage.getItem('last_read_chat_time');
              const isNewMsg = !lastReadChat || new Date(latestMessage.created_at) > new Date(lastReadChat);
              if (isNewMsg && !prevUnreadRef.current.chat) {
                playNotificationSound('message');
                sendDesktopNotification(locale === 'ar' ? '💬 رسالة محادثة جديدة' : '💬 New Team Chat Message', {
                  body: `${(latestMessage as any).user_name || (latestMessage as any).user?.name || 'Team member'}: ${latestMessage.content.slice(0, 50)}`,
                  tag: 'chat-notification',
                });
              }
              prevUnreadRef.current.chat = isNewMsg;
              setHasNewMessage(pathname.startsWith('/dashboard/chat') ? false : isNewMsg);
            }
          }
        } else {
          setHasNewMessage(false);
        }

        // 4. Check Client Chat
        if (hasFeature('client_chat')) {
          const clientChatRes = await clientChatApi.listRooms().catch(() => ({ rooms: [] }));
          const rooms = clientChatRes.rooms || [];
          const lastReadClientChat = localStorage.getItem('last_read_client_chat_time');
          const hasUnreadCC = rooms.some((r: any) => {
            if (r.unread_count > 0) return true;
            if (!r.last_message) return false;
            if (r.last_message.sender_type === 'user' && r.last_message.sender_id === user.id) return false;
            if (!lastReadClientChat) return true;
            return new Date(r.last_message.created_at) > new Date(lastReadClientChat);
          });
          if (hasUnreadCC && !prevUnreadRef.current.clientChat) {
            playNotificationSound('message');
            sendDesktopNotification(locale === 'ar' ? '💬 رسالة عميل جديدة' : '💬 New Client Message', {
              body: locale === 'ar' ? 'وصلت رسالة جديدة من أحد العملاء.' : 'A client sent a new chat message.',
              tag: 'client-chat-notification',
            });
          }
          prevUnreadRef.current.clientChat = hasUnreadCC;
          setHasNewClientChatMessage(pathname.startsWith('/dashboard/client-chat') ? false : hasUnreadCC);
        } else {
          setHasNewClientChatMessage(false);
        }

        // 5. Check Outstand Social Inbox Unread Count
        if (hasAnyFeature(['social.tab.inbox', 'closed_clients.social.inbox'])) {
          const socialUnread = await socialApi.getUnreadInboxCount().catch(() => ({ total: 0 }));
          setHasNewSocialInbox(pathname.startsWith('/dashboard/social') ? false : (socialUnread.total || 0) > 0);
        } else {
          setHasNewSocialInbox(false);
        }
      } catch {
        // Silently swallow errors during server restart
      }
    };

    checkUnreads();

    // Initialize Realtime WebSocket subscriptions
    const cleanupRealtime = initRealtimeSubscriptions();

    // Event listeners for instant updates when DB changes occur
    const handleRealtimeUpdate = () => checkUnreads();
    window.addEventListener('app-reminder-changed', handleRealtimeUpdate);
    window.addEventListener('app-global-message', handleRealtimeUpdate);
    window.addEventListener('app-client-message', handleRealtimeUpdate);
    window.addEventListener('app-task-created', handleRealtimeUpdate);
    window.addEventListener('app-task-updated', handleRealtimeUpdate);

    // Passive fallback timer (2 minutes instead of 3 seconds)
    const cleanupWorker = createBackgroundTimer(checkUnreads, 120000);

    return () => {
      window.removeEventListener('app-reminder-changed', handleRealtimeUpdate);
      window.removeEventListener('app-global-message', handleRealtimeUpdate);
      window.removeEventListener('app-client-message', handleRealtimeUpdate);
      window.removeEventListener('app-task-created', handleRealtimeUpdate);
      window.removeEventListener('app-task-updated', handleRealtimeUpdate);
      cleanupWorker();
      cleanupRealtime();
    };
  }, [pathname, user, locale, hasFeature, hasAnyFeature]);

  const hasAnyUnread = hasNewMessage || hasNewClientChatMessage || hasNewReminder || hasNewTask || hasNewSocialInbox;

  useEffect(() => {
    if (onUnreadChange) {
      onUnreadChange(hasAnyUnread);
    }
  }, [hasAnyUnread, onUnreadChange]);

  const visibleItems = navItems.filter(item => Boolean(user) && hasFeature(item.featureKey));
  const showSalariesOnlyFinanceLabel =
    !hasAnyFeature([
      'finance.tab.overview',
      'finance.tab.analytics',
      'finance.tab.contracts',
      'finance.expenses.operating',
      'finance.tab.report',
    ]) && hasFeature('finance.expenses.salaries');

  const getInitials = (name: string) =>
    name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  const toggleLocale = () => setLocale(locale === 'en' ? 'ar' : 'en');

  return (
    <aside
      className={cn(
        'sidebar bg-card border-border text-foreground',
        isOpen && 'open sidebar-open'
      )}
    >
      {/* Logo */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between">
        <Link href="/dashboard" onClick={onClose} className="flex items-center gap-2.5 group">
          <div className="size-8 flex items-center justify-center overflow-hidden shrink-0">
            <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-[15px] font-semibold tracking-tight text-foreground">
              {t('common.appName') || 'Sawaqly'}
            </span>
            <span className="text-[9.5px] font-medium uppercase tracking-wider text-muted-foreground mt-0.5">
              {locale === 'ar' ? 'نظام الوكالة' : 'Agency CRM'}
            </span>
          </div>
        </Link>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden size-8 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            title={t('common.close')}
          >
            <X className="size-5" />
          </Button>
        )}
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
            className={cn(
              'size-6 rounded-[7px] flex items-center justify-center transition-all cursor-pointer',
              resolvedTheme !== 'dark'
                ? 'bg-card text-amber-500 shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
            title={t('theme.light')}
            aria-label={t('theme.light')}
          >
            <Sun className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={cn(
              'size-6 rounded-[7px] flex items-center justify-center transition-all cursor-pointer',
              resolvedTheme === 'dark'
                ? 'bg-[#0F172A] text-[#FFD200] shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
            title={t('theme.dark')}
            aria-label={t('theme.dark')}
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

      {/* Nav */}
      <nav className="flex-1 px-3 py-2.5 overflow-y-auto flex flex-col gap-3">
        {(['core', 'operations', 'account'] as const).map((groupKey) => {
          const groupItems = visibleItems.filter((item) => item.group === groupKey);
          if (groupItems.length === 0) return null;
          return (
            <div
              key={groupKey}
              className={cn(
                'flex flex-col gap-0.5',
                groupKey !== 'core' && 'pt-3 border-t border-muted'
              )}
            >
              {groupItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href ||
                  (item.href !== '/dashboard' && pathname.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className={cn(
                      'flex items-center gap-2.5 h-[33px] px-2.5 text-[13px] transition-colors relative rounded-[9px]',
                      isActive
                        ? 'bg-[#0F172A] dark:bg-[#1D61E7] text-white font-medium rounded-[10px]'
                        : 'text-foreground/80 hover:bg-muted hover:text-foreground font-normal'
                    )}
                  >
                    <Icon className={cn('size-4 shrink-0', isActive ? 'text-[#FFD200]' : 'text-muted-foreground')} />
                    <span className="flex-1 truncate">
                      {item.href === '/dashboard/finance' && showSalariesOnlyFinanceLabel ? t('finance.salariesTab') : t(item.labelKey)}
                    </span>
                    {item.href === '/dashboard/chat' && hasNewMessage && (
                      <span className="size-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                    {item.href === '/dashboard/client-chat' && hasNewClientChatMessage && (
                      <span className="size-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                    {item.href === '/dashboard/reminders' && hasNewReminder && (
                      <span className="size-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                    {item.href === '/dashboard/tasks' && hasNewTask && (
                      <span className="size-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                    {item.href === '/dashboard/social' && hasNewSocialInbox && (
                      <span className="size-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className="p-3 border-t border-border bg-card">
        <div className="flex items-center gap-2 px-2 py-1.5 rounded-[10px] bg-background border border-border">
          {hasFeature('profile') ? (
            <Link
              href="/dashboard/profile"
              onClick={() => { if (onClose) onClose(); }}
              className="flex items-center gap-2 flex-1 min-w-0 group text-start"
              title={t('nav.myProfile')}
            >
              <Avatar className="size-7 rounded-lg shrink-0">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.name} className="size-full object-cover" />
                ) : (
                  <AvatarFallback className="rounded-lg bg-[#0F172A] text-[#FFD200] text-[11px] font-semibold">
                    {user?.name ? getInitials(user.name) : '?'}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-foreground truncate group-hover:text-primary transition-colors">{user?.name || 'User'}</div>
                <div className="text-[11px] text-muted-foreground capitalize truncate leading-tight">{user?.role ? t(`role.${user.role}`) : t('role.member')}</div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center gap-2 flex-1 min-w-0 text-start">
              <Avatar className="size-7 rounded-lg shrink-0">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.name} className="size-full object-cover" />
                ) : (
                  <AvatarFallback className="rounded-lg bg-[#0F172A] text-[#FFD200] text-[11px] font-semibold">
                    {user?.name ? getInitials(user.name) : '?'}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-foreground truncate">{user?.name || 'User'}</div>
                <div className="text-[11px] text-muted-foreground capitalize truncate leading-tight">{user?.role ? t(`role.${user.role}`) : t('role.member')}</div>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md shrink-0"
            onClick={() => {
              if (onClose) onClose();
              logout();
            }}
            title={t('common.signOut')}
          >
            <LogOut className="size-3.5" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

