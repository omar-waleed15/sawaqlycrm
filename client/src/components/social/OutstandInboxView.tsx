'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { socialApi, clientsApi, closedClientsApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { ReplyWindowAge, ReplyWindowExpiredNotice } from '@/components/social/ReplyWindowAge';
import { ImportTodayButton, ImportTodayStatus, useImportTodayPosts } from '@/components/social/ImportTodayPosts';
import { describeSocialError, type SocialErrorHelp } from '@/lib/socialErrors';
import { useFeatureAccess, useEnsureAllowedTab } from '@/lib/featureAccess';
import {
  SocialConversation,
  SocialMessage,
  SocialComment,
  SocialReplyStat,
  Client,
} from '@/types';
import { SocialAvatar, PlatformBadge } from '@/components/social/SocialPlatformUi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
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
  MessageSquare,
  MessageCircle,
  Send,
  RefreshCw,
  CheckCheck,
  Archive,
  EyeOff,
  Eye,
  Trash2,
  Mail,
  Sparkles,
  Loader2,
  Paperclip,
  Users,
  Smile,
  ExternalLink,
  AlertCircle,
  Radio,
  Search,
  ArrowLeft,
  X,
  Reply,
  type LucideIcon,
} from 'lucide-react';

/** Time for a list row: the time today, "Yesterday", the weekday this week, else the date. */
function formatListTime(iso: string | null | undefined, isAr: boolean): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const lang = isAr ? 'ar-EG' : 'en-US';
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (date.getTime() >= startOfToday) {
    return date.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
  }
  if (date.getTime() >= startOfToday - day) return isAr ? 'أمس' : 'Yesterday';
  if (date.getTime() >= startOfToday - 6 * day) return date.toLocaleDateString(lang, { weekday: 'short' });
  return date.toLocaleDateString(lang, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Divider label between messages of different days. */
function dayLabel(iso: string, isAr: boolean): string {
  const date = new Date(iso);
  const now = new Date();
  if (dayKey(iso) === dayKey(now.toISOString())) return isAr ? 'اليوم' : 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return isAr ? 'أمس' : 'Yesterday';
  return date.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

interface OutstandInboxViewProps {
  clientId?: string;
}

/**
 * With "Unread only" on, opening a conversation marks it read, so the next refresh would drop it
 * from the list while it is still open. Keep it listed until another one is opened.
 */
function keepOpenConversation(
  list: SocialConversation[],
  open: SocialConversation | null,
  unreadOnly: boolean
): SocialConversation[] {
  if (!unreadOnly || !open || list.some((c) => c.id === open.id)) return list;
  return [...list, open].sort((a, b) =>
    String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''))
  );
}

export default function OutstandInboxView({ clientId }: OutstandInboxViewProps) {
  const { t, locale } = useLanguage();
  const { hasFeature } = useFeatureAccess();
  const [subTab, setSubTab] = useState<'dms' | 'comments' | 'leaderboard'>('dms');

  const canViewDms = clientId ? hasFeature('closed_clients.social.inbox') : hasFeature('social.inbox.dms');
  const canViewComments = clientId ? hasFeature('closed_clients.social.inbox') : hasFeature('social.inbox.comments');
  const canViewLeaderboard = clientId ? hasFeature('closed_clients.social.inbox') : hasFeature('social.inbox.leaderboard');
  const allowedInboxTabs = useMemo(() => {
    const list: Array<'dms' | 'comments' | 'leaderboard'> = [];
    if (canViewDms) list.push('dms');
    if (canViewComments) list.push('comments');
    if (canViewLeaderboard) list.push('leaderboard');
    return list;
  }, [canViewDms, canViewComments, canViewLeaderboard]);
  useEnsureAllowedTab(allowedInboxTabs, subTab, setSubTab);

  // Filters
  const [clientsList, setClientsList] = useState<Client[]>([]);
  const [filterClientId, setFilterClientId] = useState<string>(clientId || 'all');
  const [filterNetwork, setFilterNetwork] = useState<string>('all');
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // DMs State
  const [conversations, setConversations] = useState<SocialConversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [syncingRemote, setSyncingRemote] = useState(false);
  const [selectedConv, setSelectedConv] = useState<SocialConversation | null>(null);
  const [messages, setMessages] = useState<SocialMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyMediaUrl, setReplyMediaUrl] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [convError, setConvError] = useState<string | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [quickRepliesText, setQuickRepliesText] = useState('');
  const [showQuickRepliesInput, setShowQuickRepliesInput] = useState(false);
  const [showAttachmentInput, setShowAttachmentInput] = useState(false);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const lastScrolledConvRef = useRef<string | null>(null);

  // Comments State
  const [comments, setComments] = useState<SocialComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentFilterStatus, setCommentFilterStatus] = useState<string>('all');
  const [onlyLiveComments, setOnlyLiveComments] = useState<boolean>(false);
  const [replyingComment, setReplyingComment] = useState<SocialComment | null>(null);
  const [commentReplyMode, setCommentReplyMode] = useState<'public' | 'private_dm'>('public');
  const [commentReplyText, setCommentReplyText] = useState('');
  const [submittingCommentReply, setSubmittingCommentReply] = useState(false);
  const [commentActionError, setCommentActionError] = useState<(SocialErrorHelp & { comment?: SocialComment }) | null>(null);

  // Moderator Leaderboard
  const [modStats, setModStats] = useState<SocialReplyStat[]>([]);
  const [loadingModStats, setLoadingModStats] = useState(false);

  useEffect(() => {
    if (!clientId) {
      // Closed clients only (the Clients tab), not leads. If that list is not allowed for this
      // user, fall back to the full list filtered to won clients, as the Social hub page does.
      closedClientsApi
        .list()
        .catch(() =>
          clientsApi.list().then((res) => ({
            clients: (res.clients || []).filter((c) => c.pipeline_stage === 'won'),
          }))
        )
        .then((res) => {
          const list = [...(res.clients || [])];
          list.sort((a, b) => (a.company || a.name || '').localeCompare(b.company || b.name || ''));
          setClientsList(list);
        })
        .catch(() => {});
    }
  }, [clientId]);

  const effectiveClientId = clientId || (filterClientId !== 'all' ? filterClientId : undefined);

  // Labels for the filter dropdowns, so the selected one shows its name and not its value (a client ID).
  const clientFilterItems = useMemo(
    () => [
      { value: 'all', label: locale === 'ar' ? 'كل العملاء' : 'All clients' },
      ...clientsList.map((cl) => ({ value: cl.id, label: cl.company || cl.name })),
    ],
    [clientsList, locale]
  );
  const networkFilterItems = useMemo(
    () => [
      { value: 'all', label: locale === 'ar' ? 'كل المنصات' : 'All networks' },
      { value: 'instagram', label: 'Instagram' },
      { value: 'facebook', label: 'Facebook' },
      { value: 'x', label: 'X (Twitter)' },
      { value: 'bluesky', label: 'Bluesky' },
      { value: 'threads', label: 'Threads' },
      { value: 'linkedin', label: 'LinkedIn' },
    ],
    [locale]
  );
  const commentStatusItems = useMemo(
    () => [
      { value: 'all', label: locale === 'ar' ? 'كل التعليقات' : 'All comments' },
      { value: 'open', label: locale === 'ar' ? 'بانتظار الرد' : 'Needs reply' },
      { value: 'replied', label: locale === 'ar' ? 'تم الرد' : 'Replied' },
      { value: 'hidden', label: locale === 'ar' ? 'مخفية' : 'Hidden' },
    ],
    [locale]
  );

  const loadConversations = useCallback(async (sync = false) => {
    if (sync) setSyncingRemote(true);
    else setLoadingConvs(true);
    try {
      const res = await socialApi.listConversations({
        clientId: effectiveClientId,
        network: filterNetwork !== 'all' ? filterNetwork : undefined,
        unreadOnly,
        sync,
      });
      setConversations(res.conversations || []);
      setConvError(res.syncError ? `Live sync from Outstand failed: ${res.syncError}` : null);
    } catch (err) {
      console.error('Failed to load conversations', err);
      setConvError(err instanceof Error ? err.message : 'Failed to load conversations');
    } finally {
      setLoadingConvs(false);
      setSyncingRemote(false);
    }
  }, [effectiveClientId, filterNetwork, unreadOnly]);

  const loadComments = useCallback(async () => {
    setLoadingComments(true);
    try {
      const res = await socialApi.listComments({
        clientId: effectiveClientId,
        network: filterNetwork !== 'all' ? filterNetwork : undefined,
        status: commentFilterStatus !== 'all' ? commentFilterStatus : undefined,
        isLive: onlyLiveComments || undefined,
      });
      setComments(res.comments || []);
    } catch (err) {
      console.error('Failed to load comments', err);
    } finally {
      setLoadingComments(false);
    }
  }, [effectiveClientId, filterNetwork, commentFilterStatus, onlyLiveComments]);

  // Posts published straight from Facebook, Instagram or TikTok must be imported before their comments can be answered.
  const importToday = useImportTodayPosts(() => {
    setCommentActionError(null);
    void loadComments();
  });

  /** A failed comment action, explained, with the button for the next step when there is one. */
  const renderCommentError = (variant: 'strip' | 'box') => {
    if (!commentActionError) return null;
    const failed = commentActionError.comment;
    return (
      <div
        className={`flex flex-wrap items-center gap-2 text-xs text-rose-600 dark:text-rose-400 ${
          variant === 'strip'
            ? 'shrink-0 border-b border-border bg-rose-500/5 px-4 py-2'
            : 'rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2'
        }`}
        title={commentActionError.detail}
      >
        <AlertCircle className="size-3.5 shrink-0" />
        <span className="flex-1 min-w-[12rem]">{commentActionError.message}</span>
        {commentActionError.action === 'import_today' && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1 bg-background"
            disabled={importToday.busy}
            onClick={() =>
              void importToday.start(
                failed?.outstand_account_id ? { accountId: failed.outstand_account_id } : effectiveClientId ? { clientId: effectiveClientId } : {}
              )
            }
          >
            {importToday.busy ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
            {t('social.err.tryImportButton')}
          </Button>
        )}
        {commentActionError.action === 'refresh' && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1 bg-background"
            onClick={() => {
              setCommentActionError(null);
              void loadComments();
            }}
          >
            <RefreshCw className="size-3" />
            {t('social.err.refreshButton')}
          </Button>
        )}
      </div>
    );
  };

  const loadModStats = useCallback(async () => {
    setLoadingModStats(true);
    try {
      const res = await socialApi.getModeratorStats();
      setModStats(res.stats || []);
    } catch (err) {
      console.error('Failed to load moderator stats', err);
    } finally {
      setLoadingModStats(false);
    }
  }, []);


  // Live refresh: Outstand's webhook saves new DMs on the server as they arrive, so re-read the
  // CRM's own list while the DMs tab is on screen. This never calls Outstand.
  const selectedConvRef = useRef<SocialConversation | null>(null);
  const messagesRef = useRef<SocialMessage[]>([]);
  const pollingRef = useRef(false);
  useEffect(() => {
    selectedConvRef.current = selectedConv;
  }, [selectedConv]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const pollInbox = useCallback(async () => {
    if (pollingRef.current || document.visibilityState !== 'visible') return;
    pollingRef.current = true;
    try {
      const res = await socialApi.listConversations({
        clientId: effectiveClientId,
        network: filterNetwork !== 'all' ? filterNetwork : undefined,
        unreadOnly,
      });
      const list = keepOpenConversation(res.conversations || [], selectedConvRef.current, unreadOnly);
      setConversations(list);

      const open = selectedConvRef.current;
      if (!open) return;
      const fresh = list.find((c) => c.id === open.id);
      const changed =
        fresh &&
        (fresh.last_message_at !== open.last_message_at ||
          fresh.last_message_preview !== open.last_message_preview);
      const awaitingDelivery = messagesRef.current.some(
        (m) => m.direction === 'outbound' && m.status === 'pending'
      );
      if (!changed && !awaitingDelivery) return;

      // The webhook already stored the new messages; read them from the database only.
      const thread = await socialApi.listConversationMessages(open.id, false);
      if (selectedConvRef.current?.id !== open.id) return;
      setSelectedConv(thread.conversation);
      setMessages(thread.messages || []);
    } catch {
      // Keep what is on screen; the next tick retries.
    } finally {
      pollingRef.current = false;
    }
  }, [effectiveClientId, filterNetwork, unreadOnly]);

  useEffect(() => {
    if (subTab !== 'dms') return;
    const timer = setInterval(() => void pollInbox(), 10_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void pollInbox();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [subTab, pollInbox]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (subTab === 'dms') {
        // The webhook keeps the stored conversations current; "Pull Live DMs" still pulls from Outstand on demand.
        void loadConversations(false);
      } else if (subTab === 'comments') {
        void loadComments();
      } else {
        void loadModStats();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [subTab, loadConversations, loadComments, loadModStats]);

  // Open a conversation at its newest message, and follow new ones unless the reader scrolled up.
  useEffect(() => {
    const el = threadScrollRef.current;
    if (!el || loadingMsgs) return;
    const convId = selectedConv?.id ?? null;
    const switched = lastScrolledConvRef.current !== convId;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (switched || nearBottom) el.scrollTop = el.scrollHeight;
    lastScrolledConvRef.current = convId;
  }, [messages, selectedConv?.id, loadingMsgs]);

  const selectConversation = async (conv: SocialConversation) => {
    setSelectedConv(conv);
    setReplyError(null);
    setThreadError(null);
    setLoadingMsgs(true);
    try {
      // Stored messages only: the webhook saves new ones, so opening a chat needs no call to Outstand.
      const res = await socialApi.listConversationMessages(conv.id, false);
      setSelectedConv(res.conversation);
      setMessages(res.messages || []);
      if (res.syncError) setThreadError(`Could not refresh messages from Outstand: ${res.syncError}`);
      const hasUnread =
        conv.unread_count > 0 ||
        (res.messages || []).some((m) => m.direction === 'inbound' && m.status === 'received');
      if (hasUnread) {
        await socialApi.markConversationRead(conv.id).catch(() => {});
        setConversations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c))
        );
        setSelectedConv((prev) => (prev && prev.id === conv.id ? { ...prev, unread_count: 0 } : prev));
      }
    } catch (err) {
      console.error('Failed to load thread', err);
      setThreadError(err instanceof Error ? err.message : 'Failed to load messages');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleSendDmReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv) return;
    if (!replyText.trim() && !replyMediaUrl.trim()) return;
    setSendingReply(true);
    setReplyError(null);

    try {
      const quickReplies = quickRepliesText
        .split(',')
        .map((q) => q.trim())
        .filter(Boolean)
        .slice(0, 13)
        .map((title, idx) => ({
          title: title.slice(0, 20),
          id: `QR_${Date.now()}_${idx}`,
        }));

      const res = await socialApi.replyConversation(selectedConv.id, {
        ...(replyText.trim() ? { content: replyText.trim() } : {}),
        ...(replyMediaUrl.trim() ? { media_urls: [replyMediaUrl.trim()] } : {}),
        ...(selectedConv.network === 'instagram' && quickReplies.length > 0
          ? { instagram: { quick_replies: quickReplies } }
          : {}),
      });

      setMessages((prev) => [...prev, res.message]);
      if (res.warning) setReplyError(res.warning);
      setReplyText('');
      setReplyMediaUrl('');
      setQuickRepliesText('');
      setShowQuickRepliesInput(false);
      setShowAttachmentInput(false);
    } catch (err: unknown) {
      setReplyError(describeSocialError(err, t, 'Failed to send reply').message);
    } finally {
      setSendingReply(false);
    }
  };

  const handleReactMessage = async (msg: SocialMessage, emoji: string) => {
    if (!selectedConv || !msg.outstand_message_id) return;
    try {
      const nextEmoji = msg.reaction === emoji ? '' : emoji;
      await socialApi.reactToMessage(selectedConv.id, msg.outstand_message_id, nextEmoji);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, reaction: nextEmoji || null } : m))
      );
    } catch (err: unknown) {
      setReplyError(err instanceof Error ? err.message : 'Reaction failed on this platform');
    }
  };

  const handleSubmitCommentModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyingComment || !commentReplyText.trim()) return;
    setSubmittingCommentReply(true);
    setCommentActionError(null);
    try {
      if (commentReplyMode === 'private_dm') {
        await socialApi.privateReplyComment(replyingComment.id, {
          content: commentReplyText.trim(),
        });
      } else {
        await socialApi.replyComment(replyingComment.id, commentReplyText.trim());
      }
      setReplyingComment(null);
      setCommentReplyText('');
      void loadComments();
    } catch (err: unknown) {
      setCommentActionError({
        ...describeSocialError(err, t, 'Failed to send comment reply'),
        comment: replyingComment,
      });
    } finally {
      setSubmittingCommentReply(false);
    }
  };

  const handleHideComment = async (c: SocialComment) => {
    try {
      await socialApi.hideComment(c.id, !c.is_hidden);
      void loadComments();
    } catch (err: unknown) {
      setCommentActionError({ ...describeSocialError(err, t, 'Unable to hide/unhide on this platform'), comment: c });
    }
  };

  const handleDeleteComment = async (c: SocialComment) => {
    if (!confirm(locale === 'ar' ? 'حذف هذا التعليق نهائياً من المنصة؟' : 'Permanently delete this comment?')) return;
    try {
      await socialApi.deleteComment(c.id);
      setComments((prev) => prev.filter((item) => item.id !== c.id));
    } catch (err: unknown) {
      setCommentActionError({ ...describeSocialError(err, t, 'Unable to delete comment'), comment: c });
    }
  };

  const unreadDmTotal = useMemo(
    () => conversations.reduce((s, c) => s + Number(c.unread_count || 0), 0),
    [conversations]
  );

  const openCommentsCount = useMemo(
    () => comments.filter((c) => c.status === 'open').length,
    [comments]
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const name = (c.participant_name || c.participant_username || '').toLowerCase();
      const clientLabel = (c.client?.company || c.client?.name || '').toLowerCase();
      const preview = (c.last_message_preview || '').toLowerCase();
      return name.includes(q) || clientLabel.includes(q) || preview.includes(q);
    });
  }, [conversations, searchQuery]);

  const filteredComments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter((c) => {
      const author = (c.author_name || c.author_username || '').toLowerCase();
      const text = (c.text || '').toLowerCase();
      const clientLabel = (c.client?.company || c.client?.name || '').toLowerCase();
      return author.includes(q) || text.includes(q) || clientLabel.includes(q);
    });
  }, [comments, searchQuery]);

  const isAr = locale === 'ar';
  const tr = (en: string, ar: string) => (isAr ? ar : en);

  const tabs = [
    canViewDms && { key: 'dms' as const, label: t('social.dmsTab'), icon: Mail, count: unreadDmTotal },
    canViewComments && { key: 'comments' as const, label: t('social.commentsTab'), icon: MessageCircle, count: openCommentsCount },
    canViewLeaderboard && { key: 'leaderboard' as const, label: t('social.moderatorLeaderboard'), icon: Users, count: 0 },
  ].filter(Boolean) as Array<{ key: 'dms' | 'comments' | 'leaderboard'; label: string; icon: LucideIcon; count: number }>;

  const countBadge = (n: number) =>
    n > 0 ? (
      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1D61E7] px-1.5 text-[10px] font-bold tabular-nums text-white">
        {n > 99 ? '99+' : n}
      </span>
    ) : null;

  const toggleChip = (on: boolean, onClick: () => void, Icon: LucideIcon, label: string) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
        on
          ? 'border-[#1D61E7]/40 bg-[#1D61E7]/10 text-[#1D61E7] dark:border-primary/40 dark:bg-primary/15 dark:text-primary'
          : 'border-input bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground'
      }`}
    >
      <Icon className="size-3.5" />
      {label}
    </button>
  );

  const renderEmpty = (Icon: LucideIcon, title: string, body?: string, action?: React.ReactNode) => (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="mb-1 grid size-11 place-items-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" />
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {body && <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{body}</p>}
      {action}
    </div>
  );

  const renderSpinner = () => (
    <div className="grid h-full min-h-[200px] place-items-center">
      <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
    </div>
  );

  /** A full-width strip under the toolbar, for errors that are not tied to one row. */
  const renderStrip = (message: string) => (
    <div className="flex shrink-0 items-start gap-2 border-b border-border bg-rose-500/5 px-4 py-2 text-xs text-rose-600 dark:text-rose-400">
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  );

  const resultCount =
    subTab === 'dms'
      ? tr(`${filteredConversations.length} conversations`, `${filteredConversations.length} محادثة`)
      : tr(`${filteredComments.length} comments`, `${filteredComments.length} تعليق`);
  const listLoading = subTab === 'dms' ? loadingConvs || syncingRemote : loadingComments;

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[540px] flex-col overflow-hidden rounded-xl border border-border bg-card lg:h-[calc(100dvh-16rem)] lg:min-h-[600px]">
      {/* Tabs and the current tab's actions */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-border px-2 sm:px-3">
        <div role="tablist" className="-mb-px flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = subTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.key)}
                title={tab.label}
                aria-label={tab.label}
                className={`inline-flex h-12 items-center gap-2 whitespace-nowrap border-b-2 px-2.5 text-sm font-semibold transition-colors cursor-pointer sm:px-3 ${
                  active
                    ? 'border-[#1D61E7] text-[#1D61E7] dark:border-primary dark:text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="size-4" />
                {/* On phones only the open tab spells out its name. */}
                <span className={active ? '' : 'hidden sm:inline'}>{tab.label}</span>
                {countBadge(tab.count)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 py-2">
          {subTab === 'dms' && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={syncingRemote}
              onClick={() => loadConversations(true)}
              title={tr('Pull the latest conversations from Outstand', 'جلب أحدث المحادثات من Outstand')}
            >
              <RefreshCw className={`size-3.5 ${syncingRemote ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncingRemote ? t('social.syncing') : tr('Pull Live DMs', 'جلب المحادثات')}</span>
            </Button>
          )}
          {subTab === 'comments' && (
            <>
              <ImportTodayButton
                busy={importToday.busy}
                onClick={() => void importToday.start(effectiveClientId ? { clientId: effectiveClientId } : {})}
              />
              <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={loadingComments} onClick={loadComments}>
                <RefreshCw className={`size-3.5 ${loadingComments ? 'animate-spin' : ''}`} />
                {t('common.refresh')}
              </Button>
            </>
          )}
          {subTab === 'leaderboard' && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={loadingModStats} onClick={loadModStats}>
              <RefreshCw className={`size-3.5 ${loadingModStats ? 'animate-spin' : ''}`} />
              {t('common.refresh')}
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div
        className={`${subTab === 'dms' && selectedConv ? 'hidden lg:flex' : 'flex'} min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2`}
      >
        {subTab === 'leaderboard' ? (
          <p className="text-xs text-muted-foreground">
            {tr('Replies each team member sent in the last 30 days', 'الردود التي أرسلها كل عضو في الفريق خلال آخر 30 يوماً')}
          </p>
        ) : (
          <>
            <div className="relative w-full sm:w-64">
              <Search className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('social.inboxSearchPlaceholder')}
                className="h-8 bg-background ps-8 text-xs"
              />
            </div>

            {!clientId && (
              <Select value={filterClientId} onValueChange={(v) => setFilterClientId(v || 'all')} items={clientFilterItems}>
                <SelectTrigger className="h-8 w-40 bg-background text-xs">
                  <SelectValue placeholder="Client" />
                </SelectTrigger>
                <SelectContent>
                  {clientFilterItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select value={filterNetwork} onValueChange={(v) => setFilterNetwork(v || 'all')} items={networkFilterItems}>
              <SelectTrigger className="h-8 w-36 bg-background text-xs">
                <SelectValue placeholder="Network" />
              </SelectTrigger>
              <SelectContent>
                {networkFilterItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {subTab === 'dms' &&
              toggleChip(unreadOnly, () => setUnreadOnly((v) => !v), Mail, tr('Unread only', 'غير المقروءة فقط'))}

            {subTab === 'comments' && (
              <>
                <Select value={commentFilterStatus} onValueChange={(v) => setCommentFilterStatus(v || 'all')} items={commentStatusItems}>
                  <SelectTrigger className="h-8 w-36 bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {commentStatusItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {toggleChip(onlyLiveComments, () => setOnlyLiveComments((v) => !v), Radio, tr('IG Live only', 'لايف إنستجرام فقط'))}
              </>
            )}

            <span className="ms-auto flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
              {listLoading && <Loader2 className="size-3 animate-spin" />}
              {resultCount}
            </span>
          </>
        )}
      </div>

      {/* ── DIRECT MESSAGES ── */}
      {subTab === 'dms' && (
        <div className="flex min-h-0 flex-1">
          {/* Conversations (on phones, shown until one is opened) */}
          <div
            className={`${selectedConv ? 'hidden lg:flex' : 'flex'} min-h-0 w-full shrink-0 flex-col border-border lg:w-[340px] lg:border-e xl:w-[360px]`}
          >
            {convError && renderStrip(convError)}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {filteredConversations.length === 0 ? (
                loadingConvs || syncingRemote ? (
                  renderSpinner()
                ) : (
                  renderEmpty(
                    MessageSquare,
                    searchQuery || unreadOnly
                      ? tr('No conversations match these filters', 'لا توجد محادثات تطابق هذه الفلاتر')
                      : tr('No DM conversations yet', 'لا توجد محادثات رسائل خاصة بعد'),
                    searchQuery || unreadOnly
                      ? undefined
                      : tr(
                          'New DMs appear here as they arrive. Meta and Outstand do not bring in chats sent before a page was connected.',
                          'تظهر الرسائل الجديدة هنا فور وصولها. لا تستورد Meta أو Outstand المحادثات السابقة لربط الصفحة.'
                        )
                  )
                )
              ) : (
                filteredConversations.map((conv) => {
                  const isSelected = selectedConv?.id === conv.id;
                  const unread = Number(conv.unread_count || 0);
                  const participantLabel = conv.participant_name || conv.participant_username || 'Unknown Contact';
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => selectConversation(conv)}
                      className={`relative flex w-full items-start gap-3 border-b border-border/60 px-3 py-3 text-start transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1D61E7]/[0.07] before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-[#1D61E7] dark:bg-primary/10'
                          : 'hover:bg-muted/40'
                      }`}
                    >
                      <SocialAvatar src={conv.participant_avatar_url} name={participantLabel} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span dir="auto" className={`truncate text-sm text-foreground ${unread > 0 ? 'font-bold' : 'font-medium'}`}>
                            {participantLabel}
                          </span>
                          <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
                            {formatListTime(conv.last_message_at, isAr)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <p
                            dir="auto"
                            className={`flex-1 truncate text-start text-xs ${unread > 0 ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                          >
                            {conv.last_message_preview || '—'}
                          </p>
                          {countBadge(unread)}
                        </div>
                        <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
                          <PlatformBadge platform={conv.network} />
                          {!clientId && conv.client && (
                            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                              {conv.client.company || conv.client.name}
                            </span>
                          )}
                          <span className="ms-auto shrink-0">
                            <ReplyWindowAge network={conv.network} lastInboundAt={conv.last_inbound_at} />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Open conversation */}
          <div className={`${selectedConv ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-1 flex-col`}>
            {!selectedConv ? (
              renderEmpty(
                MessageSquare,
                tr('No conversation open', 'لا توجد محادثة مفتوحة'),
                tr('Pick a conversation on the left to read it and reply.', 'اختر محادثة من القائمة لقراءتها والرد عليها.')
              )
            ) : (
              <>
                <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-2.5 sm:gap-3 sm:px-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 lg:hidden"
                    onClick={() => setSelectedConv(null)}
                    aria-label={tr('Back to conversations', 'العودة إلى المحادثات')}
                  >
                    <ArrowLeft className="size-4 rtl:rotate-180" />
                  </Button>
                  <SocialAvatar
                    src={selectedConv.participant_avatar_url}
                    name={selectedConv.participant_name || selectedConv.participant_username || 'Contact'}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span dir="auto" className="truncate text-sm font-bold">
                        {selectedConv.participant_name || selectedConv.participant_username || 'Contact'}
                      </span>
                      <PlatformBadge platform={selectedConv.network} />
                    </div>
                    <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                      {!clientId && selectedConv.client && (
                        <span className="min-w-0 truncate">{selectedConv.client.company || selectedConv.client.name}</span>
                      )}
                      <span className="shrink-0 sm:hidden">
                        <ReplyWindowAge network={selectedConv.network} lastInboundAt={selectedConv.last_inbound_at} />
                      </span>
                      <span className="hidden min-w-0 sm:block">
                        <ReplyWindowAge network={selectedConv.network} lastInboundAt={selectedConv.last_inbound_at} variant="full" />
                      </span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 gap-1.5 text-xs"
                    disabled={selectedConv.status === 'resolved'}
                    onClick={async () => {
                      await socialApi.updateConversationStatus(selectedConv.id, 'resolved');
                      setSelectedConv({ ...selectedConv, status: 'resolved' });
                      void loadConversations(false);
                    }}
                  >
                    <CheckCheck className="size-3.5" />
                    <span className="hidden sm:inline">
                      {selectedConv.status === 'resolved' ? tr('Resolved', 'تم الحل') : tr('Resolve', 'إغلاق كمحلولة')}
                    </span>
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                    title={tr('Archive', 'أرشفة')}
                    aria-label={tr('Archive', 'أرشفة')}
                    onClick={async () => {
                      await socialApi.updateConversationStatus(selectedConv.id, 'archived');
                      setSelectedConv(null);
                      void loadConversations(false);
                    }}
                  >
                    <Archive className="size-4" />
                  </Button>
                </div>

                {threadError && renderStrip(threadError)}

                <div ref={threadScrollRef} className="min-h-0 flex-1 overflow-y-auto bg-muted/30 px-3 py-4 sm:px-5">
                  {loadingMsgs ? (
                    renderSpinner()
                  ) : messages.length === 0 ? (
                    renderEmpty(MessageSquare, tr('No messages yet', 'لا توجد رسائل بعد'))
                  ) : (
                    messages.map((m, idx) => {
                      const prev = messages[idx - 1];
                      const isOutbound = m.direction === 'outbound';
                      const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                      const grouped =
                        !!prev &&
                        !newDay &&
                        prev.direction === m.direction &&
                        new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
                      const mediaList =
                        m.cached_media_urls && m.cached_media_urls.length > 0
                          ? m.cached_media_urls
                          : ((m.attachments || []).map((a) => a.url).filter(Boolean) as string[]);

                      return (
                        <div key={m.id}>
                          {newDay && (
                            <div className="my-3 flex items-center gap-3 first:mt-0">
                              <span className="h-px flex-1 bg-border" />
                              <span className="text-[11px] font-medium text-muted-foreground">{dayLabel(m.created_at, isAr)}</span>
                              <span className="h-px flex-1 bg-border" />
                            </div>
                          )}
                          <div className={`flex ${isOutbound ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-1' : 'mt-3'}`}>
                            <div
                              className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm sm:max-w-[70%] ${
                                isOutbound
                                  ? `bg-[#1D61E7] text-white ${grouped ? '' : 'rounded-ee-md'}`
                                  : `border border-border bg-card text-foreground ${grouped ? '' : 'rounded-es-md'}`
                              } ${m.status === 'failed' ? 'ring-2 ring-rose-500/60' : ''}`}
                            >
                              {m.story_ref?.type && (
                                <div className="mb-1 flex items-center gap-1 border-b border-current/20 pb-1 text-[11px] opacity-85">
                                  <Sparkles className="size-3" />
                                  <span>IG Story {m.story_ref.type}</span>
                                  {m.story_ref.url && (
                                    <a href={m.story_ref.url} target="_blank" rel="noreferrer" className="underline">
                                      View
                                    </a>
                                  )}
                                </div>
                              )}

                              {m.content && (
                                <p dir="auto" className="whitespace-pre-wrap break-words leading-relaxed">
                                  {m.content}
                                </p>
                              )}

                              {mediaList.length > 0 && (
                                <div className="mt-1.5 space-y-1">
                                  {mediaList.map((u, i) => (
                                    <a
                                      key={i}
                                      href={u}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="flex items-center gap-1 text-xs underline opacity-90"
                                    >
                                      <ExternalLink className="size-3" /> {tr('Attachment', 'مرفق')} {i + 1}
                                    </a>
                                  ))}
                                </div>
                              )}

                              <div className="mt-1 flex items-center justify-end gap-2 text-[10px] opacity-70">
                                <span className="tabular-nums">
                                  {new Date(m.created_at).toLocaleTimeString(isAr ? 'ar-EG' : 'en-US', { hour: 'numeric', minute: '2-digit' })}
                                  {m.source === 'native_app' && ` · ${tr('Phone app', 'من التطبيق')}`}
                                  {m.sender?.name && ` · ${m.sender.name}`}
                                  {m.status === 'pending' && ` · ${tr('Sending…', 'جارٍ الإرسال…')}`}
                                  {m.status === 'failed' && ` · ${tr('Failed', 'فشل')}`}
                                </span>
                                {m.outstand_message_id &&
                                  (selectedConv.network === 'instagram' || selectedConv.network === 'bluesky') && (
                                    <button
                                      type="button"
                                      onClick={() => handleReactMessage(m, '❤️')}
                                      className="cursor-pointer transition-transform hover:scale-110"
                                      title="React ❤️"
                                    >
                                      {m.reaction || <Smile className="size-3" />}
                                    </button>
                                  )}
                              </div>
                              {m.error_message && (
                                <p className={`mt-1 text-[11px] ${isOutbound ? 'text-rose-100' : 'text-rose-600'}`}>{m.error_message}</p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Composer */}
                <form onSubmit={handleSendDmReply} className="shrink-0 space-y-2 border-t border-border bg-card p-3">
                  <ReplyWindowExpiredNotice network={selectedConv.network} lastInboundAt={selectedConv.last_inbound_at} />
                  {replyError && (
                    <p className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                      <span>{replyError}</span>
                    </p>
                  )}
                  <div className="rounded-xl border border-input bg-background transition-colors focus-within:border-[#1D61E7]/60 focus-within:ring-2 focus-within:ring-[#1D61E7]/15">
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                      }}
                      placeholder={t('social.replyPlaceholder')}
                      rows={2}
                      className="block max-h-40 min-h-[3.25rem] w-full resize-none bg-transparent px-3 pt-2.5 text-sm outline-none placeholder:text-muted-foreground"
                    />
                    {(showAttachmentInput || replyMediaUrl) && (
                      <div className="flex items-center gap-2 px-3 pb-1">
                        <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                        <input
                          value={replyMediaUrl}
                          onChange={(e) => setReplyMediaUrl(e.target.value)}
                          placeholder={tr('Link to an image or file (https://…)', 'رابط صورة أو ملف (https://…)')}
                          className="h-7 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                        />
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-foreground cursor-pointer"
                          aria-label={tr('Remove attachment', 'إزالة المرفق')}
                          onClick={() => {
                            setReplyMediaUrl('');
                            setShowAttachmentInput(false);
                          }}
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    )}
                    {showQuickRepliesInput && selectedConv.network === 'instagram' && (
                      <div className="flex items-center gap-2 px-3 pb-1">
                        <Sparkles className="size-3.5 shrink-0 text-muted-foreground" />
                        <input
                          value={quickRepliesText}
                          onChange={(e) => setQuickRepliesText(e.target.value)}
                          placeholder={tr(
                            'Quick reply buttons, separated by commas (up to 13, 20 characters each)',
                            'أزرار رد سريع مفصولة بفواصل (حتى 13، و20 حرفاً لكل زر)'
                          )}
                          className="h-7 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-1 px-1.5 pb-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={`size-8 ${showAttachmentInput || replyMediaUrl ? 'text-[#1D61E7]' : 'text-muted-foreground'}`}
                        title={tr('Attach a link', 'إرفاق رابط')}
                        aria-pressed={showAttachmentInput}
                        onClick={() => setShowAttachmentInput((v) => !v)}
                      >
                        <Paperclip className="size-4" />
                      </Button>
                      {selectedConv.network === 'instagram' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={`h-8 gap-1 text-xs ${showQuickRepliesInput ? 'text-[#1D61E7]' : 'text-muted-foreground'}`}
                          aria-pressed={showQuickRepliesInput}
                          onClick={() => setShowQuickRepliesInput((v) => !v)}
                        >
                          <Sparkles className="size-3.5" />
                          {tr('Quick replies', 'ردود سريعة')}
                        </Button>
                      )}
                      <span className="ms-auto hidden text-[11px] text-muted-foreground md:inline">
                        {tr('Enter to send · Shift+Enter for a new line', 'Enter للإرسال · Shift+Enter لسطر جديد')}
                      </span>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={sendingReply || (!replyText.trim() && !replyMediaUrl.trim())}
                        className="ms-auto h-8 gap-1.5 bg-[#1D61E7] px-3 text-white hover:bg-[#1553c7] md:ms-2"
                      >
                        {sendingReply ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5 rtl:rotate-180" />}
                        {t('social.sendReply')}
                      </Button>
                    </div>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── COMMENTS & IG LIVE ── */}
      {subTab === 'comments' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <ImportTodayStatus state={importToday.state} onClose={importToday.reset} variant="strip" />
          {renderCommentError('strip')}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {filteredComments.length === 0 ? (
              loadingComments ? (
                renderSpinner()
              ) : (
                renderEmpty(
                  onlyLiveComments ? Radio : MessageCircle,
                  onlyLiveComments
                    ? tr('No IG Live comments', 'لا توجد تعليقات لايف')
                    : searchQuery || commentFilterStatus !== 'all'
                      ? tr('No comments match these filters', 'لا توجد تعليقات تطابق هذه الفلاتر')
                      : tr('No comments yet', 'لا توجد تعليقات بعد'),
                  onlyLiveComments
                    ? tr('Comments on Instagram Live videos show here while the live is on.', 'تظهر هنا تعليقات بث إنستجرام المباشر أثناء البث.')
                    : tr(
                        'New comments arrive here on their own. For a post published straight from Facebook, Instagram or TikTok, click "Import today\'s posts" first.',
                        'تصل التعليقات الجديدة هنا تلقائياً. للمنشورات المنشورة مباشرة من فيسبوك أو إنستجرام أو تيك توك، اضغط "استيراد منشورات اليوم" أولاً.'
                      )
                )
              )
            ) : (
              <ul className="divide-y divide-border">
                {filteredComments.map((c) => {
                  const author = c.author_name || (c.author_username ? `@${c.author_username}` : 'User');
                  return (
                    <li key={c.id} className="flex gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30">
                      <SocialAvatar name={author} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span dir="auto" className="text-sm font-semibold text-foreground">
                            {author}
                          </span>
                          <PlatformBadge platform={c.network} />
                          {c.is_live && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-md bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                              <Radio className="size-3" />
                              LIVE
                            </span>
                          )}
                          {c.status === 'replied' && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCheck className="size-3" />
                              {tr('Replied', 'تم الرد')}
                            </span>
                          )}
                          {c.is_hidden && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-md bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">
                              <EyeOff className="size-3" />
                              {tr('Hidden', 'مخفي')}
                            </span>
                          )}
                          {c.private_reply_sent && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-md bg-[#1D61E7]/10 px-1.5 text-[10px] font-semibold text-[#1D61E7] dark:text-primary">
                              <Mail className="size-3" />
                              {tr('DM sent', 'تم إرسال رسالة')}
                            </span>
                          )}
                          <span className="ms-auto text-[11px] tabular-nums text-muted-foreground" title={new Date(c.commented_at).toLocaleString()}>
                            {!clientId && c.client && `${c.client.company || c.client.name} · `}
                            {formatListTime(c.commented_at, isAr)}
                          </span>
                        </div>
                        <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-start text-sm leading-relaxed text-foreground">
                          {c.text}
                        </p>
                        <div className="-ms-2 mt-1.5 flex flex-wrap items-center gap-0.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 gap-1.5 text-xs text-[#1D61E7] hover:text-[#1553c7] dark:text-primary"
                            onClick={() => {
                              setReplyingComment(c);
                              setCommentReplyMode('public');
                              setCommentReplyText('');
                              setCommentActionError(null);
                            }}
                          >
                            <Reply className="size-3.5 rtl:-scale-x-100" />
                            {t('social.replyComment')}
                          </Button>
                          {(c.network === 'instagram' || c.network === 'facebook' || c.network === 'x') && !c.private_reply_sent && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                setReplyingComment(c);
                                setCommentReplyMode('private_dm');
                                setCommentReplyText('');
                                setCommentActionError(null);
                              }}
                            >
                              <Mail className="size-3.5" />
                              {t('social.privateReplyDm')}
                            </Button>
                          )}
                          {(c.network === 'instagram' || c.network === 'threads') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => handleHideComment(c)}
                            >
                              {c.is_hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                              {c.is_hidden ? t('social.unhideComment') : t('social.hideComment')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-rose-600"
                            onClick={() => handleDeleteComment(c)}
                          >
                            <Trash2 className="size-3.5" />
                            {tr('Delete', 'حذف')}
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ── MODERATOR ACTIVITY ── */}
      {subTab === 'leaderboard' && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {modStats.length === 0 ? (
            loadingModStats ? (
              renderSpinner()
            ) : (
              renderEmpty(Users, tr('No replies recorded yet', 'لا توجد ردود مسجلة بعد'))
            )
          ) : (
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10 ps-4 text-start text-xs font-semibold text-muted-foreground">#</TableHead>
                  <TableHead className="text-start text-xs font-semibold text-muted-foreground">{tr('Moderator', 'المشرف')}</TableHead>
                  <TableHead className="text-start text-xs font-semibold text-muted-foreground">{tr('Role', 'الدور')}</TableHead>
                  <TableHead className="text-end text-xs font-semibold text-muted-foreground">{tr('DMs', 'رسائل')}</TableHead>
                  <TableHead className="text-end text-xs font-semibold text-muted-foreground">{tr('Comments', 'تعليقات')}</TableHead>
                  <TableHead className="text-end text-xs font-semibold text-muted-foreground">{tr('Private DM', 'رد خاص')}</TableHead>
                  <TableHead className="pe-4 text-end text-xs font-semibold text-muted-foreground">{tr('Total', 'الإجمالي')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {modStats.map((st, idx) => {
                  const total = Number(st.dms_replied || 0) + Number(st.comments_replied || 0) + Number(st.comment_to_dm || 0);
                  return (
                    <TableRow key={st.user.id || idx}>
                      <TableCell className="ps-4 text-start text-xs tabular-nums text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="text-start text-sm font-semibold">
                        <div className="flex items-center gap-2.5">
                          <SocialAvatar src={st.user.avatar_url} name={st.user.name} size="sm" />
                          <span>{st.user.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-start">
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {st.user.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-end font-medium tabular-nums">{st.dms_replied}</TableCell>
                      <TableCell className="text-end font-medium tabular-nums">{st.comments_replied}</TableCell>
                      <TableCell className="text-end font-medium tabular-nums">{st.comment_to_dm}</TableCell>
                      <TableCell className="pe-4 text-end font-bold tabular-nums text-[#1D61E7] dark:text-primary">{total}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      {/* Reply / private reply */}
      <Dialog open={Boolean(replyingComment)} onOpenChange={(o) => !o && setReplyingComment(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {commentReplyMode === 'private_dm' ? t('social.privateReplyDm') : t('social.replyComment')}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitCommentModal} className="space-y-3">
            <blockquote dir="auto" className="border-s-2 border-[#1D61E7]/40 ps-3 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">
                {replyingComment?.author_name || replyingComment?.author_username}
              </span>{' '}
              {replyingComment?.text}
            </blockquote>
            <Textarea
              value={commentReplyText}
              onChange={(e) => setCommentReplyText(e.target.value)}
              rows={3}
              required
              placeholder={
                commentReplyMode === 'private_dm'
                  ? tr('One private message, within 7 days of the comment…', 'رسالة خاصة واحدة خلال 7 أيام من التعليق…')
                  : tr('Write your public reply…', 'اكتب ردك العام…')
              }
            />
            {renderCommentError('box')}
            <ImportTodayStatus state={importToday.state} onClose={importToday.reset} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReplyingComment(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={submittingCommentReply}
                className="bg-[#1D61E7] text-white hover:bg-[#1553c7]"
              >
                {submittingCommentReply && <Loader2 className="me-1.5 size-4 animate-spin" />}
                {t('social.sendReply')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
