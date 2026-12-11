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
import { SocialAvatar, PlatformBadge, CounterPill } from '@/components/social/SocialPlatformUi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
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
} from 'lucide-react';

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
      { value: 'all', label: `${t('common.all')} Clients` },
      ...clientsList.map((cl) => ({ value: cl.id, label: cl.company || cl.name })),
    ],
    [clientsList, t]
  );
  const networkFilterItems = useMemo(
    () => [
      { value: 'all', label: `${t('common.all')} Networks` },
      { value: 'instagram', label: 'Instagram' },
      { value: 'facebook', label: 'Facebook' },
      { value: 'x', label: 'X (Twitter)' },
      { value: 'bluesky', label: 'Bluesky' },
      { value: 'threads', label: 'Threads' },
      { value: 'linkedin', label: 'LinkedIn' },
    ],
    [t]
  );
  const commentStatusItems = useMemo(
    () => [
      { value: 'all', label: `${t('common.all')} Comments` },
      { value: 'open', label: 'Open' },
      { value: 'replied', label: 'Replied' },
      { value: 'hidden', label: 'Hidden' },
    ],
    [t]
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
  const renderCommentError = () => {
    if (!commentActionError) return null;
    const failed = commentActionError.comment;
    return (
      <div
        className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 flex flex-wrap items-center gap-2"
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

  return (
    <div className="flex flex-col gap-4">
      {/* Header Controls & Segmented Sub-tabs */}
      <Card className="border border-border">
        <CardContent className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1 w-fit">
            {canViewDms && (
              <button
                type="button"
                onClick={() => setSubTab('dms')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  subTab === 'dms'
                    ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Mail className="size-3.5" />
                <span>{t('social.dmsTab')}</span>
                {unreadDmTotal > 0 && (
                  <CounterPill activeCount={unreadDmTotal} className="px-1.5 py-0 text-[10px]">
                    {unreadDmTotal}
                  </CounterPill>
                )}
              </button>
            )}
            {canViewComments && (
              <button
                type="button"
                onClick={() => setSubTab('comments')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  subTab === 'comments'
                    ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <MessageCircle className="size-3.5" />
                <span>{t('social.commentsTab')}</span>
                {openCommentsCount > 0 && (
                  <CounterPill activeCount={openCommentsCount} className="px-1.5 py-0 text-[10px]">
                    {openCommentsCount}
                  </CounterPill>
                )}
              </button>
            )}
            {canViewLeaderboard && (
              <button
                type="button"
                onClick={() => setSubTab('leaderboard')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  subTab === 'leaderboard'
                    ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Users className="size-3.5" />
                <span>{t('social.moderatorLeaderboard')}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab !== 'leaderboard' && (
              <div className="relative w-full sm:w-52">
                <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('social.inboxSearchPlaceholder')}
                  className="h-8 ps-8 text-xs bg-background"
                />
              </div>
            )}

            {!clientId && (
              <Select value={filterClientId} onValueChange={(v) => setFilterClientId(v || 'all')} items={clientFilterItems}>
                <SelectTrigger className="w-40 h-8 text-xs bg-background">
                  <SelectValue placeholder="Client" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('common.all')} Clients</SelectItem>
                  {clientsList.map((cl) => (
                    <SelectItem key={cl.id} value={cl.id}>
                      {cl.company || cl.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select value={filterNetwork} onValueChange={(v) => setFilterNetwork(v || 'all')} items={networkFilterItems}>
              <SelectTrigger className="w-34 h-8 text-xs bg-background">
                <SelectValue placeholder="Network" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('common.all')} Networks</SelectItem>
                <SelectItem value="instagram">Instagram</SelectItem>
                <SelectItem value="facebook">Facebook</SelectItem>
                <SelectItem value="x">X (Twitter)</SelectItem>
                <SelectItem value="bluesky">Bluesky</SelectItem>
                <SelectItem value="threads">Threads</SelectItem>
                <SelectItem value="linkedin">LinkedIn</SelectItem>
              </SelectContent>
            </Select>

            {subTab === 'dms' && (
              <>
                <Button
                  variant={unreadOnly ? 'default' : 'outline'}
                  size="sm"
                  className={`h-8 text-xs ${unreadOnly ? 'bg-[#1D61E7] hover:bg-[#1553c7] text-white' : ''}`}
                  onClick={() => setUnreadOnly((v) => !v)}
                >
                  {locale === 'ar' ? 'غير المقروءة فقط' : 'Unread only'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  disabled={syncingRemote}
                  onClick={() => loadConversations(true)}
                >
                  <RefreshCw className={`size-3.5 ${syncingRemote ? 'animate-spin' : ''}`} />
                  {syncingRemote ? t('social.syncing') : (locale === 'ar' ? 'جلب المحادثات' : 'Pull Live DMs')}
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── DIRECT MESSAGES SPLIT PANE ── */}
      {subTab === 'dms' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:h-[calc(100vh-21rem)] min-h-[520px]">
          {/* Conversations List */}
          <Card className="lg:col-span-4 border border-border overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-muted/30 shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {locale === 'ar' ? 'المحادثات' : 'Conversations'} ({filteredConversations.length})
              </span>
              {(loadingConvs || syncingRemote) && <Loader2 className="size-3.5 animate-spin text-[#1D61E7]" />}
            </div>
              {convError && (
                <div className="m-3 text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 flex items-start gap-1.5">
                  <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
                  <span>{convError}</span>
                </div>
              )}
            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {filteredConversations.length === 0 && !loadingConvs ? (
                <div className="empty-state py-10 px-5 space-y-3">
                  <div className="size-12 rounded-2xl bg-muted flex items-center justify-center">
                    <MessageSquare className="size-5 text-muted-foreground" />
                  </div>
                  <p className="font-semibold text-sm text-foreground">
                    {locale === 'ar' ? 'لا توجد محادثات رسائل خاصة بعد' : 'No DM conversations synced yet'}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-xs">
                    {locale === 'ar'
                      ? 'لا تستورد Meta أو Outstand رسائل الدردشة القديمة السابقة للربط؛ تصل فقط الرسائل الجديدة الواردة بعد تفعيل صلاحيات الرسائل (pages_messaging / pages_manage_metadata). إذا كانت الصفحة مربوطة مسبقاً، اضغط «Reconnect DMs» من حسابات العملاء ثم أرسل رسالة تجريبية واضغط جلب المحادثات.'
                      : 'Meta & Outstand do not backfill historical chats sent before connecting. Only new DMs arriving after connection with messaging scopes (pages_messaging + pages_manage_metadata) appear. If a page was linked earlier, use Reconnect DMs on the client account, send a new test message, then pull again.'}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs gap-1.5"
                    disabled={syncingRemote}
                    onClick={() => loadConversations(true)}
                  >
                    <RefreshCw className={`size-3.5 ${syncingRemote ? 'animate-spin' : ''}`} />
                    {syncingRemote ? t('social.syncing') : (locale === 'ar' ? 'جلب المحادثات الآن' : 'Pull Live DMs')}
                  </Button>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isSelected = selectedConv?.id === conv.id;
                  const participantLabel = conv.participant_name || conv.participant_username || 'Unknown Contact';
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => selectConversation(conv)}
                      className={`w-full text-start p-3.5 transition-colors hover:bg-muted/40 flex items-start gap-3 cursor-pointer ${
                        isSelected ? 'bg-[#1D61E7]/5 border-s-2 border-s-[#1D61E7]' : ''
                      }`}
                    >
                      <SocialAvatar src={conv.participant_avatar_url} name={participantLabel} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold text-sm truncate text-foreground">
                            {participantLabel}
                          </span>
                          {conv.unread_count > 0 && (
                            <CounterPill activeCount={conv.unread_count} className="px-1.5 py-0 text-[10px]">
                              {conv.unread_count}
                            </CounterPill>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <PlatformBadge platform={conv.network} />
                          {!clientId && conv.client && (
                            <span className="text-[11px] text-muted-foreground truncate">
                              {conv.client.company || conv.client.name}
                            </span>
                          )}
                          <ReplyWindowAge network={conv.network} lastInboundAt={conv.last_inbound_at} />
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-1.5">
                          {conv.last_message_preview || '—'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* Active DM Thread */}
          <Card className="lg:col-span-8 border border-border flex flex-col overflow-hidden">
            {!selectedConv ? (
              <div className="empty-state flex-1 py-12">
                <div className="size-12 rounded-2xl bg-muted flex items-center justify-center mb-3">
                  <MessageSquare className="size-5 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-muted-foreground max-w-xs">
                  {locale === 'ar'
                    ? 'اختر محادثة من القائمة لعرض الرسائل والرد عليها'
                    : 'Select a conversation to read messages and send a reply'}
                </p>
              </div>
            ) : (
              <>
                {/* Thread Header */}
                <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-card shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <SocialAvatar
                      src={selectedConv.participant_avatar_url}
                      name={selectedConv.participant_name || selectedConv.participant_username || 'Contact'}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm truncate">
                          {selectedConv.participant_name || selectedConv.participant_username || 'Contact'}
                        </span>
                        <PlatformBadge platform={selectedConv.network} />
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                        <ReplyWindowAge
                          network={selectedConv.network}
                          lastInboundAt={selectedConv.last_inbound_at}
                          variant="full"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs gap-1"
                      onClick={async () => {
                        await socialApi.updateConversationStatus(selectedConv.id, 'resolved');
                        setSelectedConv({ ...selectedConv, status: 'resolved' });
                        void loadConversations(false);
                      }}
                    >
                      <CheckCheck className="size-3.5" />
                      {locale === 'ar' ? 'إغلاق كمحلولة' : 'Resolve'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground"
                      onClick={async () => {
                        await socialApi.updateConversationStatus(selectedConv.id, 'archived');
                        setSelectedConv(null);
                        void loadConversations(false);
                      }}
                    >
                      <Archive className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Messages Timeline */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/20">
                  {threadError && (
                    <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 flex items-start gap-1.5">
                      <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
                      <span>{threadError}</span>
                    </div>
                  )}
                  {loadingMsgs ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="empty-state py-10">
                      <p className="text-xs text-muted-foreground">No messages loaded yet.</p>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isOutbound = m.direction === 'outbound';
                      const mediaList =
                        m.cached_media_urls && m.cached_media_urls.length > 0
                          ? m.cached_media_urls
                          : (m.attachments || []).map((a) => a.url).filter(Boolean) as string[];

                      return (
                        <div key={m.id} className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                              isOutbound
                                ? 'bg-[#1D61E7] text-white rounded-ee-xs'
                                : 'bg-card border border-border text-foreground rounded-es-xs'
                            }`}
                          >
                            {m.story_ref?.type && (
                              <div className="text-[11px] opacity-85 mb-1 flex items-center gap-1 border-b border-current/20 pb-1">
                                <Sparkles className="size-3" />
                                <span>IG Story {m.story_ref.type}</span>
                                {m.story_ref.url && (
                                  <a href={m.story_ref.url} target="_blank" rel="noreferrer" className="underline">
                                    View
                                  </a>
                                )}
                              </div>
                            )}

                            {m.content && <p className="whitespace-pre-wrap break-words leading-relaxed">{m.content}</p>}

                            {mediaList.length > 0 && (
                              <div className="mt-2 space-y-1">
                                {mediaList.map((u, idx) => (
                                  <a
                                    key={idx}
                                    href={u}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs underline flex items-center gap-1 opacity-90"
                                  >
                                    <ExternalLink className="size-3" /> Attachment {idx + 1}
                                  </a>
                                ))}
                              </div>
                            )}

                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] opacity-75">
                              <span className="tabular-nums">
                                {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                {m.source === 'native_app' && ' · Phone App'}
                                {m.sender?.name && ` · ${m.sender.name}`}
                                {m.status === 'failed' && ' · Failed'}
                              </span>

                              {m.outstand_message_id &&
                                (selectedConv.network === 'instagram' || selectedConv.network === 'bluesky') && (
                                  <button
                                    type="button"
                                    onClick={() => handleReactMessage(m, '❤️')}
                                    className="hover:scale-110 transition-transform cursor-pointer"
                                    title="React ❤️"
                                  >
                                    {m.reaction || <Smile className="size-3" />}
                                  </button>
                                )}
                            </div>
                            {m.error_message && (
                              <div className="mt-1 text-[10px] bg-rose-500/20 text-rose-100 rounded px-1.5 py-0.5">
                                {m.error_message}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Reply Composer */}
                <form onSubmit={handleSendDmReply} className="p-3.5 border-t border-border bg-card space-y-2 shrink-0">
                  <ReplyWindowExpiredNotice network={selectedConv.network} lastInboundAt={selectedConv.last_inbound_at} />
                  {replyError && (
                    <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
                      <AlertCircle className="size-3.5 shrink-0" />
                      <span>{replyError}</span>
                    </div>
                  )}

                  {showQuickRepliesInput && selectedConv.network === 'instagram' && (
                    <Input
                      value={quickRepliesText}
                      onChange={(e) => setQuickRepliesText(e.target.value)}
                      placeholder="Quick reply buttons (comma separated, max 13, <=20 chars each)"
                      className="h-8 text-xs"
                    />
                  )}

                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <Textarea
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={t('social.replyPlaceholder')}
                        rows={2}
                        className="resize-none text-sm rounded-xl focus-visible:ring-[#1D61E7]"
                      />
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Paperclip className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            value={replyMediaUrl}
                            onChange={(e) => setReplyMediaUrl(e.target.value)}
                            placeholder="Optional attachment HTTPS URL..."
                            className="h-7 ps-8 text-xs"
                          />
                        </div>
                        {selectedConv.network === 'instagram' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => setShowQuickRepliesInput((v) => !v)}
                          >
                            + Quick Replies
                          </Button>
                        )}
                      </div>
                    </div>
                    <Button
                      type="submit"
                      disabled={sendingReply}
                      className="h-10 px-4 gap-1.5 bg-[#1D61E7] hover:bg-[#1553c7] text-white rounded-xl"
                    >
                      {sendingReply ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4 rtl:rotate-180" />
                      )}
                      <span>{t('social.sendReply')}</span>
                    </Button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      )}

      {/* ── COMMENTS & IG LIVE COMMENTS TAB ── */}
      {subTab === 'comments' && (
        <Card className="border border-border">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Select value={commentFilterStatus} onValueChange={(v) => setCommentFilterStatus(v || 'all')} items={commentStatusItems}>
                  <SelectTrigger className="w-36 h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('common.all')} Comments</SelectItem>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="replied">Replied</SelectItem>
                    <SelectItem value="hidden">Hidden</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant={onlyLiveComments ? 'default' : 'outline'}
                  className={`h-8 text-xs gap-1.5 ${onlyLiveComments ? 'bg-[#1D61E7] hover:bg-[#1553c7] text-white' : ''}`}
                  onClick={() => setOnlyLiveComments((v) => !v)}
                >
                  <Radio className="size-3.5" />
                  IG Live Only
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <ImportTodayButton
                  busy={importToday.busy}
                  onClick={() => void importToday.start(effectiveClientId ? { clientId: effectiveClientId } : {})}
                />
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={loadComments}>
                  <RefreshCw className={`size-3.5 ${loadingComments ? 'animate-spin' : ''}`} />
                  {t('common.refresh')}
                </Button>
              </div>
            </div>

            <ImportTodayStatus state={importToday.state} onClose={importToday.reset} />

            {renderCommentError()}

            {loadingComments ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
              </div>
            ) : filteredComments.length === 0 ? (
              <div className="empty-state py-12">
                <MessageCircle className="size-10 text-muted-foreground/30 mb-2" />
                <p className="text-sm font-medium text-muted-foreground max-w-sm">
                  {locale === 'ar'
                    ? 'لم يتم التقاط تعليقات واردة بعد. تصل التعليقات تلقائياً فور تفعيل Webhook (comment.received).'
                    : 'No incoming social comments captured yet. Real-time comments arrive once the comment.received webhook is connected.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border border border-border rounded-xl bg-background">
                {filteredComments.map((c) => (
                  <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-muted/20 transition-colors">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">
                          {c.author_name || (c.author_username ? `@${c.author_username}` : 'User')}
                        </span>
                        <PlatformBadge platform={c.network} />
                        {c.is_live && (
                          <Badge variant="destructive" className="text-[10px]">LIVE</Badge>
                        )}
                        {c.is_hidden && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border">
                            Hidden
                          </span>
                        )}
                        {c.private_reply_sent && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                            DM Sent
                          </span>
                        )}
                        {!clientId && c.client && (
                          <span className="text-xs text-muted-foreground">
                            · {c.client.company || c.client.name}
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground tabular-nums">
                          · {new Date(c.commented_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm text-foreground leading-relaxed">{c.text}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => {
                          setReplyingComment(c);
                          setCommentReplyMode('public');
                          setCommentReplyText('');
                          setCommentActionError(null);
                        }}
                      >
                        {t('social.replyComment')}
                      </Button>
                      {(c.network === 'instagram' || c.network === 'facebook' || c.network === 'x') &&
                        !c.private_reply_sent && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs text-[#1D61E7] border-[#1D61E7]/30 hover:bg-[#1D61E7]/5"
                            onClick={() => {
                              setReplyingComment(c);
                              setCommentReplyMode('private_dm');
                              setCommentReplyText('');
                              setCommentActionError(null);
                            }}
                          >
                            {t('social.privateReplyDm')}
                          </Button>
                        )}
                      {(c.network === 'instagram' || c.network === 'threads') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs gap-1"
                          onClick={() => handleHideComment(c)}
                        >
                          {c.is_hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                          {c.is_hidden ? t('social.unhideComment') : t('social.hideComment')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-rose-600 hover:text-rose-700"
                        onClick={() => handleDeleteComment(c)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── MODERATOR ACTIVITY LEADERBOARD ── */}
      {subTab === 'leaderboard' && (
        <Card className="border border-border overflow-hidden">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm text-foreground">{t('social.moderatorLeaderboard')} (30d)</h4>
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={loadModStats}>
                <RefreshCw className={`size-3.5 ${loadingModStats ? 'animate-spin' : ''}`} />
                {t('common.refresh')}
              </Button>
            </div>
            {modStats.length === 0 ? (
              <div className="empty-state py-10">
                <Users className="size-10 text-muted-foreground/30 mb-2" />
                <p className="text-sm text-muted-foreground">No moderation replies recorded yet.</p>
              </div>
            ) : (
              <div className="rounded-xl border border-border overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                        Moderator
                      </TableHead>
                      <TableHead className="text-start text-xs font-bold uppercase text-muted-foreground">
                        Role
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                        DMs
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                        Comments
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                        Private DM
                      </TableHead>
                      <TableHead className="text-end text-xs font-bold uppercase text-muted-foreground">
                        Total
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {modStats.map((st, idx) => {
                      const total = Number(st.dms_replied || 0) + Number(st.comments_replied || 0) + Number(st.comment_to_dm || 0);
                      return (
                        <TableRow key={idx}>
                          <TableCell className="font-semibold text-sm text-start">
                            <div className="flex items-center gap-2.5">
                              <SocialAvatar name={st.user.name} size="sm" />
                              <span>{st.user.name}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-start">
                            <Badge variant="outline" className="text-[10px] capitalize">{st.user.role}</Badge>
                          </TableCell>
                          <TableCell className="text-end tabular-nums font-medium">{st.dms_replied}</TableCell>
                          <TableCell className="text-end tabular-nums font-medium">{st.comments_replied}</TableCell>
                          <TableCell className="text-end tabular-nums font-medium">{st.comment_to_dm}</TableCell>
                          <TableCell className="text-end tabular-nums font-bold text-[#1D61E7]">{total}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Reply / Private-Reply Modal */}
      <Dialog open={Boolean(replyingComment)} onOpenChange={(o) => !o && setReplyingComment(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {commentReplyMode === 'private_dm' ? t('social.privateReplyDm') : t('social.replyComment')}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitCommentModal} className="space-y-3">
            <div className="p-3 rounded-xl bg-muted/50 border border-border text-xs">
              <strong>{replyingComment?.author_name || replyingComment?.author_username}:</strong>{' '}
              {replyingComment?.text}
            </div>
            <Textarea
              value={commentReplyText}
              onChange={(e) => setCommentReplyText(e.target.value)}
              rows={3}
              required
              placeholder={
                commentReplyMode === 'private_dm'
                  ? 'Send 1 private DM within 7 days of the comment...'
                  : 'Write your public comment reply...'
              }
            />
            {renderCommentError()}
            <ImportTodayStatus state={importToday.state} onClose={importToday.reset} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReplyingComment(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={submittingCommentReply}
                className="bg-[#1D61E7] hover:bg-[#1553c7] text-white"
              >
                {submittingCommentReply && <Loader2 className="size-4 animate-spin me-1.5" />}
                {t('social.sendReply')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
