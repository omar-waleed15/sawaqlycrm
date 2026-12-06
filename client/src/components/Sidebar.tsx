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
  allowedRoles?: string[];
}

const navItems: NavItem[] = [
  { href: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard, featureKey: 'dashboard' },
  { href: '/dashboard/tasks', labelKey: 'nav.allTasks', icon: CheckSquare, featureKey: 'tasks' },
  { href: '/dashboard/social', labelKey: 'nav.socialHub', icon: Share2, featureKey: 'social' },
  { href: '/dashboard/content', labelKey: 'nav.content', icon: Film, featureKey: 'content' },
  { href: '/dashboard/reminders', labelKey: 'nav.reminders', icon: StickyNote, featureKey: 'reminders' },
  { href: '/dashboard/chat', labelKey: 'nav.globalChat', icon: MessageSquare, featureKey: 'chat' },
  { href: '/dashboard/client-chat', labelKey: 'nav.clientChat', icon: MessageSquare, featureKey: 'client_chat' },
  { href: '/dashboard/team', labelKey: 'nav.team', icon: Users, featureKey: 'team' },
  { href: '/dashboard/finance', labelKey: 'nav.finance', icon: Briefcase, featureKey: 'finance' },
  { href: '/dashboard/my-salary', labelKey: 'nav.mySalary', icon: Wallet, featureKey: 'my_salary' },
  { href: '/dashboard/clients', labelKey: 'nav.clients', icon: Users, featureKey: 'clients' },
  { href: '/dashboard/closed-clients', labelKey: 'nav.closedClients', icon: Archive, featureKey: 'closed_clients' },
  { href: '/dashboard/reports', labelKey: 'nav.reportsHub', icon: FileBarChart, featureKey: 'reports' },
  { href: '/dashboard/ideas', labelKey: 'nav.contentIdeas', icon: Lightbulb, featureKey: 'ideas' },
  { href: '/dashboard/calendar', labelKey: 'nav.calendar', icon: Calendar, featureKey: 'calendar' },
  { href: '/dashboard/sales-calendar', labelKey: 'nav.salesCalendar', icon: CalendarDays, featureKey: 'sales_calendar' },
  { href: '/dashboard/campaigns', labelKey: 'nav.campaigns', icon: Megaphone, featureKey: 'campaigns' },
  { href: '/dashboard/notes', labelKey: 'nav.notes', icon: FileText, featureKey: 'notes' },
  { href: '/dashboard/roles', labelKey: 'nav.roles', icon: Shield, featureKey: 'roles' },
  { href: '/dashboard/profile', labelKey: 'nav.myProfile', icon: UserCircle, featureKey: 'profile' },
  { href: '/dashboard/settings', labelKey: 'nav.settings', icon: Settings, featureKey: 'settings' },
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
        'sidebar bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 shadow-xl',
        isOpen && 'open sidebar-open'
      )}
    >
      {/* Logo */}
      <div className="px-5 py-5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="size-8 flex items-center justify-center overflow-hidden shrink-0">
            <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
          </div>
          <div>
            <div className="text-base font-extrabold text-[#1D61E7] dark:text-blue-400 tracking-tight lowercase leading-none">sawaqly</div>
            <div className="text-[8px] text-[#FFD200] font-extrabold uppercase tracking-widest font-mono mt-0.5">Marketing Agency</div>
          </div>
        </div>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden size-8 text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800"
            onClick={onClose}
            title={t('common.close')}
          >
            <X className="size-5" />
          </Button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 flex flex-col gap-1">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 px-3 pb-2 font-mono">
          {t('nav.navigation')}
        </span>
        {visibleItems.map(item => {
          const Icon = item.icon;
          const isActive = pathname === item.href ||
            (item.href !== '/dashboard' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={cn(
                'flex items-center gap-2.5 px-4 py-2 text-sm font-medium transition-all relative',
                isActive
                  ? 'bg-[#0F172A] dark:bg-blue-600 text-white font-semibold rounded-full shadow-xs'
                  : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 hover:text-[#0F172A] dark:hover:text-slate-100 rounded-full'
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="flex-1">
                {item.href === '/dashboard/finance' && showSalariesOnlyFinanceLabel ? t('finance.salariesTab') : t(item.labelKey)}
              </span>
              {item.href === '/dashboard/chat' && hasNewMessage && (
                <span className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 size-2.5 rounded-full bg-rose-500 animate-pulse shadow-xs" />
              )}
              {item.href === '/dashboard/client-chat' && hasNewClientChatMessage && (
                <span className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 size-2.5 rounded-full bg-rose-500 animate-pulse shadow-xs" />
              )}
              {item.href === '/dashboard/reminders' && hasNewReminder && (
                <span className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 size-2.5 rounded-full bg-rose-500 animate-pulse shadow-xs" />
              )}
              {item.href === '/dashboard/tasks' && hasNewTask && (
                <span className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 size-2.5 rounded-full bg-rose-500 animate-pulse shadow-xs" />
              )}
              {item.href === '/dashboard/social' && hasNewSocialInbox && (
                <span className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 size-2.5 rounded-full bg-rose-500 animate-pulse shadow-xs" />
              )}
            </Link>
          );
        })}
      </nav>

      <Separator className="bg-[#E2E8F0] dark:bg-slate-800" />

      {/* Controls: Language & Theme Toggles */}
      <div className="px-3 py-2 flex items-center gap-2 bg-white dark:bg-slate-900">
        <button
          onClick={toggleLocale}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F1F5F9] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-full transition-colors font-medium shadow-xs"
          title={t('lang.switch')}
        >
          <Globe className="size-3.5 shrink-0" />
          <span>{locale === 'en' ? t('lang.ar') : t('lang.en')}</span>
        </button>

        <button
          onClick={toggleTheme}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F1F5F9] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-full transition-colors font-medium shadow-xs"
          title={t('theme.toggle')}
        >
          {resolvedTheme === 'dark' ? (
            <>
              <Sun className="size-3.5 shrink-0 text-amber-400" />
              <span>{t('theme.light')}</span>
            </>
          ) : (
            <>
              <Moon className="size-3.5 shrink-0 text-indigo-500" />
              <span>{t('theme.dark')}</span>
            </>
          )}
        </button>
      </div>

      <Separator className="bg-[#E2E8F0] dark:bg-slate-800" />

      {/* Footer */}
      <div className="px-3 py-4">
        <div className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
          {hasFeature('profile') ? (
            <Link
              href="/dashboard/profile"
              onClick={() => { if (onClose) onClose(); }}
              className="flex items-center gap-2.5 flex-1 overflow-hidden group text-start"
              title={t('nav.myProfile')}
            >
              <Avatar className="size-8 shrink-0 ring-1 ring-border group-hover:ring-primary transition-all">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.name} className="size-full object-cover animate-fade-in" />
                ) : (
                  <AvatarFallback className="bg-[#1D61E7] text-white text-[11px] font-bold">
                    {user?.name ? getInitials(user.name) : '?'}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 overflow-hidden">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 truncate group-hover:text-primary transition-colors">{user?.name || 'User'}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 capitalize font-mono leading-none">{user?.role ? t(`role.${user.role}`) : t('role.member')}</div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center gap-2.5 flex-1 overflow-hidden text-start">
              <Avatar className="size-8 shrink-0 ring-1 ring-border">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.name} className="size-full object-cover animate-fade-in" />
                ) : (
                  <AvatarFallback className="bg-[#1D61E7] text-white text-[11px] font-bold">
                    {user?.name ? getInitials(user.name) : '?'}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="flex-1 overflow-hidden">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 truncate">{user?.name || 'User'}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 capitalize font-mono leading-none">{user?.role ? t(`role.${user.role}`) : t('role.member')}</div>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md shrink-0"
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

