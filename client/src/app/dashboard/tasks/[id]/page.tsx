'use client';

import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { tasksApi, commentsApi } from '@/lib/api';
import { Task, TaskAssignee, Comment, User } from '@/types';
import { formatCairoDate, formatCairoDateTime, isDateOverdue, isAssigneeSubmittedLate, formatServerTimestamp } from '@/lib/dateUtils';
import { cn } from '@/lib/utils';
import { PriorityBadge, StatusBadge } from '@/components/Badges';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ArrowLeft, Pencil, Trash2, Loader2, Send, CheckCircle2, RotateCcw, Clock, ChevronDown, MoreVertical, Download, ExternalLink, Plus, X, Copy, Check } from 'lucide-react';

function formatDate(dateStr?: string, t?: any, locale?: string): string {
  if (!dateStr) return t ? t('taskDetail.noDueDate') : 'No due date';
  return formatCairoDate(dateStr, locale, { year: 'numeric', month: 'long', day: 'numeric' });
}

function formatDetailDateTime(dateStr?: string, t?: any, locale?: string): string {
  if (!dateStr) return t ? t('taskDetail.noDueDate') : 'No due date';
  return formatCairoDateTime(dateStr, locale, { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(dateStr: string, locale: string): string {
  return formatCairoDateTime(dateStr, locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function timeUntilExpiry(createdAt: string, t: any): string {
  const expiresAt = new Date(createdAt).getTime() + 24 * 60 * 60 * 1000;
  const now = Date.now();
  const diff = expiresAt - now;
  if (diff <= 0) return t('taskDetail.expiring');
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return t('taskDetail.timeLeft', { hours, mins });
  return t('taskDetail.minsLeft', { mins });
}

function formatDuration(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function parseSubmissionLinks(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw.split(/[\n,\s]+/).map(s => s.trim()).filter(s => s.length > 0);
}

export default function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const router = useRouter();

  const [task, setTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [copiedDescription, setCopiedDescription] = useState(false);

  const handleCopyDescription = () => {
    if (!task?.description) return;
    navigator.clipboard.writeText(task.description);
    setCopiedDescription(true);
    setTimeout(() => setCopiedDescription(false), 2000);
  };

  // Member submission state (dynamic list of link inputs)
  const [submissionLinkInputs, setSubmissionLinkInputs] = useState<string[]>(['']);
  const [submittingLink, setSubmittingLink] = useState(false);
  const [completionNote, setCompletionNote] = useState('');

  const handleLinkInputChange = (index: number, value: string) => {
    setSubmissionLinkInputs(prev => {
      const updated = [...prev];
      updated[index] = value;
      return updated;
    });
  };

  const handleAddLinkInput = () => {
    setSubmissionLinkInputs(prev => [...prev, '']);
  };

  const handleRemoveLinkInput = (index: number) => {
    setSubmissionLinkInputs(prev => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== index);
    });
  };

  // Admin review state
  const [revisionFeedback, setRevisionFeedback] = useState<Record<string, string>>({});
  const [revisionDueDate, setRevisionDueDate] = useState<Record<string, string>>({});
  const [revisionDueTime, setRevisionDueTime] = useState<Record<string, string>>({});
  const [submittingReview, setSubmittingReview] = useState<Record<string, boolean>>({});
  const [activeRevisionUserId, setActiveRevisionUserId] = useState<string | null>(null);
  const [activeApprovalUserId, setActiveApprovalUserId] = useState<string | null>(null);
  const [approvalRating, setApprovalRating] = useState<Record<string, number>>({});
  const [approvalFeedback, setApprovalFeedback] = useState<Record<string, string>>({});

  const [statusUpdating, setStatusUpdating] = useState(false);
  const [nowTime, setNowTime] = useState<number>(Date.now());
  const [timerLoading, setTimerLoading] = useState(false);

  // Ticking clock for active timers
  useEffect(() => {
    const hasActiveTimers = task?.task_assignees?.some(a => !!a.timer_started_at);
    if (!hasActiveTimers) return;

    const interval = setInterval(() => {
      setNowTime(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, [task?.task_assignees]);

  const getAssigneeTime = (a: TaskAssignee): number => {
    let elapsed = a.total_time_spent || 0;
    if (a.timer_started_at) {
      const started = new Date(a.timer_started_at).getTime();
      const diffSeconds = Math.max(0, Math.floor((nowTime - started) / 1000));
      elapsed += diffSeconds;
    }
    return elapsed;
  };

  const isOwner = user?.role === 'owner' || user?.role === 'team_leader' || user?.role === 'moderation' || user?.role === 'account_manager';

  // Find the current user's assignment (for members)
  const myAssignment = task?.task_assignees?.find(a => a.user_id === user?.id);

  const isCreator = task?.creator_id === user?.id;
  const hasInternAssignee = task?.task_assignees?.some(a => a.user?.role === 'content_creator_intern');
  const canAdminister = isOwner || ((isCreator || (user?.role === 'content_creator' && hasInternAssignee)) && !myAssignment);

  const loadTask = async () => {
    try {
      const taskData = await tasksApi.get(id);
      setTask(taskData.task);

      // Load member's submission data
      const myA = taskData.task.task_assignees?.find(a => a.user_id === user?.id);
      if (myA) {
        const existing = parseSubmissionLinks(myA.submission_link);
        setSubmissionLinkInputs(existing.length > 0 ? existing : ['']);
        setCompletionNote(myA.completion_note || '');
      }

      // Safely fetch comments
      try {
        const commentsData = await commentsApi.list(id);
        setComments(commentsData.comments || []);
      } catch (err) {
        console.error('Failed to fetch task comments:', err);
        setComments([]);
      }
    } catch (err) {
      console.error('Failed to load task:', err);
      router.replace('/dashboard/tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTask();

    const handleRealtimeTaskUpdate = (e: any) => {
      if (e.detail?.id === id || e.detail?.task_id === id) {
        loadTask();
      }
    };

    window.addEventListener('app-task-updated', handleRealtimeTaskUpdate);
    window.addEventListener('app-comment-changed', handleRealtimeTaskUpdate);

    return () => {
      window.removeEventListener('app-task-updated', handleRealtimeTaskUpdate);
      window.removeEventListener('app-comment-changed', handleRealtimeTaskUpdate);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Comments
  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmittingComment(true);
    try {
      const data = await commentsApi.create(id, commentText.trim());
      setComments(prev => [...prev, data.comment]);
      setCommentText('');
    } catch (err) { console.error(err); }
    finally { setSubmittingComment(false); }
  };

  // Member: submit work
  const handleSubmitWork = async () => {
    const validLinks = submissionLinkInputs.map(l => l.trim()).filter(l => l.length > 0);
    if (validLinks.length === 0) return;

    setSubmittingLink(true);
    try {
      const data = await tasksApi.update(id, {
        submission_link: validLinks.join('\n'),
        status: 'submitted' as any,
        completion_note: completionNote || undefined,
      });
      setTask(data.task);
      setSubmissionLinkInputs(validLinks.length > 0 ? validLinks : ['']);
    } catch (err) { console.error(err); }
    finally { setSubmittingLink(false); }
  };

  // Member: start task
  const handleStartTask = async () => {
    setStatusUpdating(true);
    try {
      const data = await tasksApi.update(id, { status: 'in_progress' as any });
      setTask(data.task);
    } catch (err) { console.error(err); }
    finally { setStatusUpdating(false); }
  };

  // Member: resume work after revision
  const handleResumeWork = async () => {
    setStatusUpdating(true);
    try {
      const data = await tasksApi.update(id, { status: 'in_progress' as any });
      setTask(data.task);
    } catch (err) { console.error(err); }
    finally { setStatusUpdating(false); }
  };

  // Timer: start timer
  const handleStartTimer = async () => {
    setTimerLoading(true);
    try {
      const data = await tasksApi.startTimer(id);
      setTask(data.task);
    } catch (err) {
      console.error(err);
    } finally {
      setTimerLoading(false);
    }
  };

  // Timer: stop/pause timer
  const handleStopTimer = async () => {
    setTimerLoading(true);
    try {
      const data = await tasksApi.stopTimer(id);
      setTask(data.task);
    } catch (err) {
      console.error(err);
    } finally {
      setTimerLoading(false);
    }
  };

  // Admin: review actions
  const handleApprove = async (userId: string) => {
    if (userId === user?.id) {
      alert(locale === 'ar' ? 'لا يمكنك اعتماد عملك الخاص!' : 'You cannot approve your own task assignment!');
      return;
    }
    setSubmittingReview(prev => ({ ...prev, [userId]: true }));
    try {
      const rating = approvalRating[userId] || 10;
      const feedback = approvalFeedback[userId]?.trim() || undefined;
      const data = await tasksApi.updateAssignee(id, userId, {
        status: 'completed',
        rating,
        feedback,
      });
      setTask(data.task);
      setActiveApprovalUserId(null);
    } catch (err) {
      console.error(err);
    } finally {
      setSubmittingReview(prev => ({ ...prev, [userId]: false }));
    }
  };

  const handleRequestRevision = async (userId: string) => {
    if (userId === user?.id) {
      alert(locale === 'ar' ? 'لا يمكنك تقديم طلب تعديل لعملك الخاص!' : 'You cannot request revision on your own task assignment!');
      return;
    }
    const feedback = revisionFeedback[userId] || '';
    if (!feedback.trim()) return;

    let newDueDateStr: string | undefined = undefined;
    if (revisionDueDate[userId]) {
      const datePart = revisionDueDate[userId];
      const timePart = revisionDueTime[userId] || '17:00';
      newDueDateStr = `${datePart}T${timePart}:00`;
    }

    setSubmittingReview(prev => ({ ...prev, [userId]: true }));
    try {
      const data = await tasksApi.updateAssignee(id, userId, {
        status: 'revision',
        feedback: feedback.trim(),
        due_date: newDueDateStr,
      });
      setTask(data.task);
      setActiveRevisionUserId(null);
      setRevisionFeedback(prev => ({ ...prev, [userId]: '' }));
    } catch (err) {
      console.error(err);
    } finally {
      setSubmittingReview(prev => ({ ...prev, [userId]: false }));
    }
  };

  // Admin: delete task
  const handleDelete = async () => {
    if (!confirm(t('taskDetail.deleteConfirm'))) return;
    try {
      await tasksApi.delete(id);
      router.push('/dashboard/tasks');
    } catch (err) { console.error(err); }
  };

  // Admin: archive/unarchive task
  const handleToggleArchive = async (archiveState: boolean) => {
    const confirmMsg = archiveState ? t('taskDetail.archiveConfirm') : t('taskDetail.unarchiveConfirm');
    if (!confirm(confirmMsg)) return;
    setStatusUpdating(true);
    try {
      const data = await tasksApi.update(id, { is_archived: archiveState } as any);
      setTask(data.task);
      alert(archiveState ? t('tasks.archiveSuccess') : t('tasks.unarchiveSuccess'));
    } catch (err) {
      console.error(err);
      alert('Failed to update task archive status');
    } finally {
      setStatusUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="page-container">
        <div className="loading-spinner"><div className="spinner" /></div>
      </div>
    );
  }

  if (!task) return null;

  const assignees = task.task_assignees || [];
  const isOverdue = task.due_date && isDateOverdue(task.due_date) && (assignees.length === 0 || assignees.some(a => a.status !== 'completed' && a.status !== 'submitted'));

  // Compute summary
  const totalAssignees = assignees.length;
  const completedCount = assignees.filter(a => a.status === 'completed').length;
  const submittedCount = assignees.filter(a => a.status === 'submitted').length;

  return (
    <div className="page-container fade-in">
      {/* Header: Back button, pills & Action dropdown */}
      <div className="flex items-center justify-between border-b border-border pb-4 mb-6 flex-wrap gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <Button variant="outline" size="sm" className="gap-1.5 font-semibold" onClick={() => router.back()}>
            <ArrowLeft className="size-4 rtl:rotate-180" /> {t('common.back') || 'Back'}
          </Button>
          {task.client && (
            <Badge variant="outline" className="bg-muted/60 text-foreground border-border font-semibold text-xs py-1 px-2.5">
              {task.client.name}
            </Badge>
          )}
          <PriorityBadge priority={task.priority} />
        </div>

        {/* Action dropdown for Admin tasks */}
        {canAdminister && (
          <div className="flex items-center gap-2 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" className="font-semibold text-xs gap-1.5">
                    {t('common.actions') || 'Actions'} <ChevronDown className="size-3.5" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                {user?.role !== 'moderation' && (
                  <DropdownMenuItem onClick={() => handleToggleArchive(!task.is_archived)} disabled={statusUpdating}>
                    {task.is_archived ? t('taskDetail.unarchiveTask') : t('taskDetail.archiveTask')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => router.push(`/dashboard/tasks/${id}/edit`)}>
                  <Pencil className="size-3.5 me-2 text-muted-foreground" />
                  {t('common.edit')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-rose-600 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-955/20"
                  onClick={handleDelete}
                >
                  <Trash2 className="size-3.5 me-2" />
                  {t('common.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {/* Two-Column Workspace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column (2/3 width on desktop): Main Workspace */}
        <div className="lg:col-span-2 flex flex-col gap-6">

          {/* Archived Banner Notification */}
          {task.is_archived && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-[12px] p-4 text-amber-800 dark:text-amber-300 text-sm font-semibold flex items-center gap-2 text-start">
              {t('taskDetail.archivedBadge')}
            </div>
          )}

          {/* Task Title, Labels & Description Card */}
          <Card className="overflow-hidden">
            <CardContent className="p-6 flex flex-col gap-5 text-start">

              {/* Title + Metadata badges */}
              <div className="flex flex-col gap-2">
                {task.content_type && (
                  <Badge variant="outline" className="bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/50 uppercase text-[10px] font-semibold w-fit">
                    {t('contentType.' + task.content_type.toLowerCase()) || task.content_type}
                  </Badge>
                )}
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground leading-snug">
                  {task.title}
                </h1>
              </div>

              <Separator />

              {/* Description */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{t('taskDetail.description') || 'Description'}</h3>
                  {task.description && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCopyDescription}
                      className="h-7 px-2.5 text-xs font-medium gap-1.5"
                      title={t('taskDetail.copyDescription') || 'Copy Description'}
                    >
                      {copiedDescription ? (
                        <>
                          <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{t('taskDetail.copied') || 'Copied!'}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="size-3.5" />
                          <span>{t('taskDetail.copyDescription') || 'Copy Description'}</span>
                        </>
                      )}
                    </Button>
                  )}
                </div>
                {task.description ? (
                  <p className="text-foreground leading-relaxed text-sm whitespace-pre-wrap">{task.description}</p>
                ) : (
                  <p className="text-muted-foreground italic text-sm">{t('taskDetail.noDescription')}</p>
                )}
              </div>

              {(task.drive_link || task.content_description || (task.attachments && task.attachments.length > 0)) && (
                <div className="border-t border-border pt-4 mt-1 flex flex-col gap-4">
                  <h3 className="text-xs font-bold text-[#1D61E7] dark:text-[#60a5fa] uppercase tracking-wider flex items-center gap-1.5">
                    {t('taskDetail.contentDetailsAssets') || 'Content Details & Assets'}
                  </h3>

                  {/* Resource & Drive Links */}
                  {task.drive_link && (() => {
                    const links = task.drive_link.split(/[\n,\s]+/).map(l => l.trim()).filter(l => l.length > 0);
                    return (
                      <div className="flex flex-col gap-2 text-xs text-start">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-muted-foreground uppercase tracking-wider text-[11px]">
                            {locale === 'ar' ? 'الروابط المرفقة' : 'Resource Links'}
                          </span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">{links.length}</span>
                        </div>
                        <div className="flex flex-col gap-2">
                          {links.map((link, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-3 bg-muted/40 hover:bg-muted/70 border border-border p-3 rounded-[10px] min-w-0 transition-colors">
                              <a
                                href={link.startsWith('http') ? link : `https://${link}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-foreground hover:text-[#1D61E7] font-medium truncate text-xs flex-1 min-w-0 text-start"
                              >
                                {link}
                              </a>
                              <a href={link.startsWith('http') ? link : `https://${link}`} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D61E7] hover:underline">
                                  {t('common.open') || 'Open'}
                                  <ExternalLink className="size-3" />
                                </span>
                              </a>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Uploaded Attachments */}
                  {task.attachments && task.attachments.length > 0 && (
                    <div className="flex flex-col gap-1.5 text-xs text-start">
                      <span className="font-bold text-muted-foreground uppercase tracking-wide">
                        📎 {t('taskDetail.attachments') || 'Attachments'} ({task.attachments.length})
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {task.attachments.map(att => {
                          const isVideo = att.mimetype?.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|3gp)$/i.test(att.filename || '');
                          return (
                            <div
                              key={att.id}
                              className="flex flex-col gap-2 rounded-lg border border-border/80 bg-muted/30 p-2.5 hover:bg-muted/75 transition-colors group min-w-0"
                            >
                              <div className="flex items-center justify-between gap-2.5 min-w-0">
                                <div
                                  onClick={() => att.public_url && window.open(att.public_url, '_blank')}
                                  className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                                >
                                  {isVideo ? (
                                    <div className="size-9 rounded-md bg-purple-50 dark:bg-purple-950/40 border border-purple-200/50 flex items-center justify-center shrink-0 text-purple-600">
                                      <span className="text-sm">🎬</span>
                                    </div>
                                  ) : att.mimetype?.startsWith('image/') ? (
                                    <div className="size-9 rounded-md overflow-hidden bg-muted border border-border shrink-0">
                                      {att.public_url && (
                                        <img
                                          src={att.public_url}
                                          alt={att.filename || 'Attachment'}
                                          className="size-full object-cover"
                                        />
                                      )}
                                    </div>
                                  ) : (
                                    <div className="size-9 rounded-md bg-rose-50 border border-rose-200/50 flex items-center justify-center shrink-0">
                                      <span className="text-sm">📄</span>
                                    </div>
                                  )}
                                  <div className="flex-1 min-w-0 text-start">
                                    <div className="text-xs font-bold truncate group-hover:text-[#1D61E7] transition-colors leading-tight">{att.filename}</div>
                                    <div className="text-[9px] text-muted-foreground mt-0.5">
                                      {(() => {
                                        if (!att.size || isNaN(Number(att.size)) || Number(att.size) <= 0) return 'File';
                                        const sz = Number(att.size);
                                        if (sz < 1024) return sz + ' B';
                                        if (sz < 1024 * 1024) return (sz / 1024).toFixed(1) + ' KB';
                                        return (sz / (1024 * 1024)).toFixed(1) + ' MB';
                                      })()}
                                    </div>
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={
                                        <Button variant="ghost" size="icon" className="size-7 rounded-md hover:bg-muted-foreground/10 shrink-0">
                                          <MoreVertical className="size-3.5 text-muted-foreground" />
                                        </Button>
                                      }
                                    />
                                    <DropdownMenuContent align="end">
                                      <DropdownMenuItem onClick={() => att.public_url && window.open(att.public_url, '_blank')}>
                                        <ExternalLink className="size-3 mr-2 rtl:ml-2 rtl:mr-0 text-muted-foreground" />
                                        {t('common.open') || 'Open'}
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => {
                                        if (!att.public_url) return;
                                        const link = document.createElement('a');
                                        link.href = att.public_url;
                                        link.setAttribute('download', att.filename || 'file');
                                        document.body.appendChild(link);
                                        link.click();
                                        link.remove();
                                      }}>
                                        <Download className="size-3 mr-2 rtl:ml-2 rtl:mr-0 text-muted-foreground" />
                                        {t('common.download') || 'Download'}
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </div>

                              {/* Inline video player preview for video attachments */}
                              {isVideo && att.public_url && (
                                <div className="mt-1 rounded-md overflow-hidden bg-black/90 border border-border/80">
                                  <video
                                    src={att.public_url}
                                    controls
                                    preload="metadata"
                                    className="w-full max-h-52 object-contain"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Guidelines */}
                  {task.content_description && (
                    <div className="flex flex-col gap-2">
                      <span className="text-xs font-bold text-muted-foreground">{t('taskDetail.contentGuidelines')}</span>
                      <p className="text-xs text-foreground whitespace-pre-wrap bg-muted/60 p-3.5 rounded-lg border leading-relaxed font-mono">
                        {task.content_description}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* ========================================== */}
          {/* ACTION HUB (MEMBER TIMER & SUBMISSION OR ADMIN PROGRESS REVIEW) */}
          {/* ========================================== */}

          {/* 4a. MEMBER ASSIGNMENT WORKSPACE */}
          {myAssignment && (
            <div className="flex flex-col gap-4">
              {/* Revision feedback from admin */}
              {myAssignment.feedback && myAssignment.status === 'revision' && (
                <Card className="border-l-4 border-l-amber-500 bg-amber-50/50 dark:bg-amber-955/10 dark:border-l-amber-600">
                  <CardContent className="p-4 flex flex-col gap-1.5 text-start">
                    <span className="text-xs font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                      🔄 {t('taskDetail.revisionFeedbackAdmin') || 'Revision Feedback from Admin'}
                    </span>
                    <p className="text-xs text-amber-900 dark:text-amber-300 whitespace-pre-wrap bg-background/80 border rounded-lg p-2.5 mt-1 leading-relaxed">
                      {myAssignment.feedback}
                    </p>
                  </CardContent>
                </Card>
              )}

              {/* Timer & Work Submission Card */}
              <Card className="overflow-hidden shadow-xs">
                <CardHeader className="bg-muted/30 px-5 py-3 border-b flex flex-row items-center justify-between gap-4 flex-wrap space-y-0">
                  <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    ⚡ {t('taskDetail.actionHub') || 'Task Actions & Workspace'}
                  </CardTitle>
                  <Badge variant="outline" className="text-[10px] font-bold uppercase select-none">
                    {t('status.' + myAssignment.status)}
                  </Badge>
                </CardHeader>
                <CardContent className="p-5 flex flex-col gap-5 text-start">
                  
                  {/* Timer Section (Only shown if task is in progress) */}
                  {myAssignment.status === 'in_progress' && (() => {
                    const currentSec = getAssigneeTime(myAssignment);
                    const estimatedSec = (task.estimated_time_minutes || 0) * 60;
                    const isOvertime = estimatedSec > 0 && currentSec > estimatedSec;
                    const overrunMins = isOvertime ? Math.round((currentSec - estimatedSec) / 60) : 0;

                    return (
                      <div className={`rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-4 transition-all ${
                        isOvertime
                          ? 'bg-rose-50/80 dark:bg-rose-950/40 border-2 border-rose-400 dark:border-rose-800 shadow-xs'
                          : 'bg-muted/40 border border-border/60'
                      }`}>
                        <div className="flex flex-col text-center sm:text-start">
                          <div className="flex items-center gap-2 justify-center sm:justify-start">
                            <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{t('taskDetail.totalLoggedTime')}</span>
                            {estimatedSec > 0 && (
                              <span className="text-[10px] font-bold text-muted-foreground">
                                / {formatDuration(estimatedSec)}
                              </span>
                            )}
                          </div>
                          <span className={`text-3xl font-black font-mono tracking-tight select-all mt-1 ${
                            isOvertime ? 'text-rose-600 dark:text-rose-400 animate-pulse' : 'text-foreground'
                          }`}>
                            {formatDuration(currentSec)}
                          </span>
                          {isOvertime && (
                            <span className="text-xs font-bold text-rose-600 dark:text-rose-400 mt-0.5 flex items-center gap-1 justify-center sm:justify-start">
                              ⚠️ {t('taskDetail.overtimeExceeded')} (+{overrunMins}m)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {myAssignment.timer_started_at ? (
                            <>
                              <span className={`flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider select-none animate-pulse shrink-0 border ${
                                isOvertime
                                  ? 'text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/50 border-rose-300'
                                  : 'text-emerald-600 bg-emerald-50 border-emerald-200/50'
                              }`}>
                                <span className={`size-1.5 rounded-full animate-ping shrink-0 ${isOvertime ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                                {t('taskDetail.timerRunning')}
                              </span>
                              <Button
                                onClick={handleStopTimer}
                                disabled={timerLoading}
                                variant="outline"
                                className="border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/20 font-bold gap-1.5 size-9 sm:w-auto sm:px-4 rounded-lg"
                              >
                                ⏸️ <span className="hidden sm:inline">{t('taskDetail.pauseTimer')}</span>
                              </Button>
                            </>
                          ) : (
                            <Button
                              onClick={handleStartTimer}
                              disabled={timerLoading}
                              className="font-bold gap-1.5 w-full sm:w-auto sm:px-4 rounded-lg shadow-xs"
                            >
                              ▶️ {t('taskDetail.startTimer')}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Todo Status CTA */}
                  {myAssignment.status === 'todo' && (
                    <div className="flex flex-col gap-3 py-1">
                      <p className="text-xs text-muted-foreground leading-normal">
                        {t('taskDetail.todoStartDesc') || 'You are assigned to this task. Click start to begin work and log your time.'}
                      </p>
                      <Button onClick={handleStartTask} disabled={statusUpdating} className="w-fit font-bold gap-1.5 shadow-xs">
                        {statusUpdating ? <Loader2 className="size-4 animate-spin" /> : '⚡'} {t('taskDetail.startWorking')}
                      </Button>
                    </div>
                  )}

                  {/* Revision Status CTA */}
                  {myAssignment.status === 'revision' && (
                    <div className="flex flex-col gap-3 py-1">
                      <p className="text-xs text-muted-foreground leading-normal">
                        {t('taskDetail.revisionResumeDesc') || 'This task requires revisions. Click resume to start logging time again.'}
                      </p>
                      <Button onClick={handleResumeWork} disabled={statusUpdating} className="w-fit font-bold gap-1.5 shadow-xs">
                        <RotateCcw className="size-4" /> {t('taskDetail.resumeWorking')}
                      </Button>
                    </div>
                  )}

                  {/* Submit Form (In Progress) */}
                  {myAssignment.status === 'in_progress' && (
                    <div className="border-t pt-4 flex flex-col gap-4">
                      <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">📤 {t('taskDetail.submitWork')}</h4>

                      {/* Dynamic Multi-Link Inputs */}
                      <div className="flex flex-col gap-2.5">
                        <Label className="text-xs font-bold text-foreground/80 flex items-center justify-between">
                          <span>🔗 {locale === 'ar' ? 'روابط التسليم' : 'Submission Links'} ({submissionLinkInputs.filter(l => l.trim()).length}) *</span>
                        </Label>

                        <div className="flex flex-col gap-2">
                          {submissionLinkInputs.map((linkVal, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <Input
                                type="url"
                                placeholder={
                                  locale === 'ar'
                                    ? `رابط العمل ${idx + 1} (Drive, Figma, Notion...)`
                                    : `Work link ${idx + 1} (Drive, Figma, Notion...)`
                                }
                                value={linkVal}
                                onChange={e => handleLinkInputChange(idx, e.target.value)}
                                className="h-9 text-xs flex-1"
                              />
                              {submissionLinkInputs.length > 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleRemoveLinkInput(idx)}
                                  className="size-9 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                                  title={locale === 'ar' ? 'حذف الرابط' : 'Remove Link'}
                                >
                                  <X className="size-4" />
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>

                        {/* Button to add another link input field */}
                        <Button
                          type="button"
                          onClick={handleAddLinkInput}
                          variant="outline"
                          size="sm"
                          className="w-fit text-xs font-semibold gap-1.5 border-dashed border-[#1D61E7]/40 text-[#1D61E7] hover:bg-[#1D61E7]/5 mt-1"
                        >
                          {locale === 'ar' ? 'إضافة رابط آخر' : 'Add another link'}
                        </Button>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="completion_note" className="text-xs font-bold text-foreground/80">💭 {t('taskDetail.finalThoughtsOptional')}</Label>
                        <Textarea
                          id="completion_note"
                          placeholder={t('taskDetail.completionNotePlaceholder')}
                          value={completionNote}
                          onChange={e => setCompletionNote(e.target.value)}
                          rows={3}
                          className="text-xs"
                        />
                      </div>

                      <div className="flex justify-end">
                        <Button onClick={handleSubmitWork} disabled={submittingLink || submissionLinkInputs.every(l => !l.trim())} className="text-xs font-bold px-4 h-9">
                          {submittingLink ? <Loader2 className="size-4 animate-spin" /> : myAssignment.submission_link ? t('taskDetail.updateResubmit') : t('taskDetail.submitWork')}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Submitted Pending Status */}
                  {myAssignment.status === 'submitted' && (
                    <div className="flex flex-col gap-3 py-1">
                      <p className="text-xs text-primary bg-primary/5 border border-primary/10 rounded-lg p-3 leading-relaxed">
                        {t('taskDetail.submittedPendingDesc') || 'Your work has been submitted. Admins will review it soon.'}
                      </p>
                      <div className="flex flex-col gap-2">
                        <div className="text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 rounded-lg px-2.5 py-1 w-fit">
                          ⏱️ {t('taskDetail.loggedTime')}: {formatDuration(myAssignment.total_time_spent || 0)}
                        </div>
                        {parseSubmissionLinks(myAssignment.submission_link).length > 0 && (
                          <div className="flex flex-col gap-1 mt-1">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase">📎 {locale === 'ar' ? 'روابط التسليم الخاص بك:' : 'Your Submission Links:'}</span>
                            <div className="flex flex-col gap-1">
                              {parseSubmissionLinks(myAssignment.submission_link).map((link, idx) => (
                                <a key={idx} href={link.startsWith('http') ? link : `https://${link}`} target="_blank" rel="noopener noreferrer" className="text-xs text-primary font-semibold flex items-center gap-1 hover:underline break-all">
                                  🔗 {parseSubmissionLinks(myAssignment.submission_link).length > 1 ? `${idx + 1}. ` : ''}{link} ↗
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      {myAssignment.completion_note && (
                        <div className="mt-2 border-t pt-3">
                          <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">💭 {t('taskDetail.yourFinalThoughts')}</span>
                          <p className="text-xs text-foreground bg-muted/40 p-2.5 rounded-lg border leading-relaxed whitespace-pre-wrap">{myAssignment.completion_note}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Completed Approved Status */}
                  {myAssignment.status === 'completed' && (
                    <div className="flex flex-col gap-3 py-1">
                      <p className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-955/10 border border-emerald-100 dark:border-emerald-900/30 rounded-lg p-3 leading-relaxed">
                        ✅ {t('taskDetail.approvedDesc') || 'This task has been approved and completed.'}
                      </p>
                      <div className="flex gap-2 flex-wrap items-center">
                        {myAssignment.rating !== undefined && myAssignment.rating !== null && (
                          <div className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                            ⭐ {t('taskDetail.rating')}: {myAssignment.rating}/10
                          </div>
                        )}
                        <div className="text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 rounded-lg px-2.5 py-1">
                          ⏱️ {t('taskDetail.loggedTime')}: {formatDuration(myAssignment.total_time_spent || 0)}
                        </div>
                      </div>
                      {myAssignment.completion_note && (
                        <div className="mt-2 border-t pt-3">
                          <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">💭 {t('taskDetail.finalThoughts')}</span>
                          <p className="text-xs text-foreground bg-muted/40 p-2.5 rounded-lg border leading-relaxed whitespace-pre-wrap">{myAssignment.completion_note}</p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 4b. ADMIN REVIEW SUBMISSIONS PANEL */}
          {assignees.length > 0 && canAdminister && (
            <Card className="overflow-hidden shadow-xs">
              <CardHeader className="bg-muted/30 px-5 py-3 border-b space-y-0">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  📥 {t('taskDetail.submissionsProgress') || 'Assignee Submissions & Reviews'}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 flex flex-col gap-4 text-start">
                <div className="flex flex-col gap-4 divide-y divide-border/60">
                  {assignees.map((a, index) => {
                    const hasSubmitted = a.submission_link || a.completion_note || a.submitted_at || a.status === 'submitted' || a.status === 'completed';
                    const isSubmitting = submittingReview[a.user_id];
                    const isWritingFeedback = activeRevisionUserId === a.user_id;
                    const isApproving = activeApprovalUserId === a.user_id;

                    return (
                      <div key={a.id} className={cn("flex flex-col gap-3", index > 0 && "pt-4")}>
                        <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-muted/30 p-4">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2.5">
                              <Avatar className="size-8 shrink-0">
                                <AvatarFallback className="bg-[#0F172A] dark:bg-[#1D61E7] text-white text-[10px] font-bold">
                                  {a.user ? getInitials(a.user.name) : '?'}
                                </AvatarFallback>
                              </Avatar>
                              <div>
                                <div className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                                  {a.user?.name}
                                  {a.timer_started_at && (
                                    <span className="flex items-center gap-0.5 text-[9px] text-emerald-600 font-bold bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 px-1.5 py-0.5 rounded-full animate-pulse select-none">
                                      <span className="size-1 rounded-full bg-emerald-500 shrink-0" />
                                      {t('taskDetail.timerRunning')}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span className="capitalize">{a.user?.role}</span>
                                  {a.submitted_at && (
                                    <>
                                      <span>·</span>
                                      <span className="tabular-nums">{formatServerTimestamp(a.submitted_at, locale)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              {(a.status === 'submitted' || a.status === 'completed') && a.submitted_at && (
                                isAssigneeSubmittedLate(task.due_date, a.submitted_at) ? (
                                  <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 px-2 py-0.5 rounded-full">
                                    {locale === 'ar' ? 'تسليم متأخر' : 'Late'}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 px-2 py-0.5 rounded-full">
                                    {locale === 'ar' ? 'في الموعد' : 'On-Time'}
                                  </span>
                                )
                              )}
                              <StatusBadge status={a.status} />
                            </div>
                          </div>

                          {(() => {
                            const assigneeSec = getAssigneeTime(a);
                            const estimatedSec = (task.estimated_time_minutes || 0) * 60;
                            const isAssigneeOvertime = estimatedSec > 0 && assigneeSec > estimatedSec;
                            const pct = estimatedSec > 0 ? Math.min(100, Math.round((assigneeSec / estimatedSec) * 100)) : 0;

                            return (
                              <div className="rounded-[10px] border border-border bg-card px-3 py-2 flex flex-col gap-1.5">
                                <div className="flex items-center justify-between text-[11px] gap-2 tabular-nums">
                                  <span className="text-muted-foreground font-medium">
                                    Tracked: <strong className="text-foreground">{formatDuration(assigneeSec)}</strong>
                                    {estimatedSec > 0 && (
                                      <> / Est: <strong>{formatDuration(estimatedSec)}</strong></>
                                    )}
                                  </span>
                                  {estimatedSec > 0 && (
                                    <span className={cn("font-bold", isAssigneeOvertime ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
                                      {pct}% {locale === 'ar' ? 'من الوقت' : 'of budget'}
                                    </span>
                                  )}
                                </div>
                                {estimatedSec > 0 && (
                                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                    <div
                                      className={cn("h-full rounded-full transition-all", isAssigneeOvertime ? "bg-rose-500" : "bg-[#1D61E7]")}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Submission details */}
                        {hasSubmitted ? (
                          <div className="bg-muted/40 border border-border/40 rounded-lg p-3.5 flex flex-col gap-2.5 ml-10 rtl:ml-0 rtl:mr-10">
                            {a.submitted_at && (
                              <div className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-border/40 flex-wrap">
                                <div className="flex items-center gap-1.5 font-medium text-foreground">
                                  <span className="text-muted-foreground font-bold">📅 {t('taskDetail.submittedAt') || 'Submitted at:'}</span>
                                  <span className="font-semibold text-primary">{formatServerTimestamp(a.submitted_at, locale)}</span>
                                </div>
                              </div>
                            )}
                            {parseSubmissionLinks(a.submission_link).length > 0 && (
                              <div className="flex flex-col gap-1 text-xs">
                                <span className="text-muted-foreground font-bold">{t('taskDetail.submissionLinkLabel') || 'Submission Links:'}</span>
                                <div className="flex flex-col gap-1">
                                  {parseSubmissionLinks(a.submission_link).map((link, idx) => (
                                    <a
                                      key={idx}
                                      href={link.startsWith('http') ? link : `https://${link}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary font-semibold truncate max-w-[340px] hover:underline flex items-center gap-1"
                                    >
                                      🔗 {parseSubmissionLinks(a.submission_link).length > 1 ? `${idx + 1}. ` : ''}{link} ↗
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}
                            {a.completion_note && (
                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-bold text-muted-foreground uppercase">{t('taskDetail.notesThoughts') || 'Assignee Notes:'}</span>
                                <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">{a.completion_note}</p>
                              </div>
                            )}

                            {a.rating !== undefined && a.rating !== null && (
                              <div className="text-[10px] font-extrabold text-green-700 bg-green-50 border border-green-200/50 rounded-full px-2 py-0.5 w-fit flex items-center gap-1">
                                ⭐ {t('taskDetail.rating')}: {a.rating}/10
                              </div>
                            )}
                            
                            {a.feedback && (
                              <div className={cn(
                                "text-xs p-2.5 rounded-lg border mt-1",
                                a.status === 'completed'
                                  ? 'bg-green-50/30 border-green-100 text-green-800'
                                  : 'bg-orange-50/30 border-orange-100 text-orange-800'
                              )}>
                                <span className="font-bold block mb-0.5 text-[10px] uppercase tracking-wide">
                                  {a.status === 'completed' ? t('taskDetail.approvalFeedback') : t('taskDetail.revisionFeedbackLabel')}
                                </span>
                                {a.feedback}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground italic ml-10">
                            {t('taskDetail.noSubmissionYet')} <span className="font-semibold capitalize text-foreground/80">{t('status.' + a.status)}</span>
                          </div>
                        )}

                        {/* Admin Action Forms */}
                        {a.status === 'submitted' && a.user_id !== user?.id && (
                          <div className="flex gap-2 justify-end ml-10 mt-1">
                            {!isWritingFeedback && !isApproving ? (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="text-xs text-orange-600 border-orange-200 hover:bg-orange-50 hover:text-orange-700"
                                  onClick={() => {
                                    setActiveRevisionUserId(a.user_id);
                                    setActiveApprovalUserId(null);
                                    if (task.due_date) {
                                      const parts = task.due_date.split('T');
                                      setRevisionDueDate(prev => ({ ...prev, [a.user_id]: parts[0] }));
                                      setRevisionDueTime(prev => ({ ...prev, [a.user_id]: parts[1] ? parts[1].substring(0, 5) : '17:00' }));
                                    }
                                  }}
                                  disabled={isSubmitting}
                                >
                                  <RotateCcw className="size-3.5" /> {t('taskDetail.requestRevision')}
                                </Button>
                                <Button
                                  size="sm"
                                  className="text-xs bg-green-600 hover:bg-green-700 text-white font-semibold gap-1"
                                  onClick={() => {
                                    setActiveApprovalUserId(a.user_id);
                                    setActiveRevisionUserId(null);
                                    setApprovalRating(prev => ({ ...prev, [a.user_id]: 10 }));
                                  }}
                                  disabled={isSubmitting}
                                >
                                  <CheckCircle2 className="size-3.5" /> {t('taskDetail.approveWork')}
                                </Button>
                              </>
                            ) : isWritingFeedback ? (
                              <div className="flex flex-col gap-2.5 w-full mt-1 bg-orange-50/30 dark:bg-orange-955/10 border border-orange-100 dark:border-orange-900/30 rounded-xl p-3.5 ml-0">
                                <Label htmlFor={`feedback-${a.user_id}`} className="text-xs font-bold text-orange-700">
                                  🔄 {t('taskDetail.revisionInstructions')}
                                </Label>
                                <Textarea
                                  id={`feedback-${a.user_id}`}
                                  placeholder={t('taskDetail.specifyRevision')}
                                  value={revisionFeedback[a.user_id] || ''}
                                  onChange={e => setRevisionFeedback(prev => ({ ...prev, [a.user_id]: e.target.value }))}
                                  rows={2}
                                  className="text-xs"
                                />

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                                  <div className="flex flex-col gap-1">
                                    <Label htmlFor={`rev-date-${a.user_id}`} className="text-[11px] font-bold text-orange-800">
                                      📅 {locale === 'ar' ? 'تاريخ الاستلام الجديد' : 'New Revision Due Date'}
                                    </Label>
                                    <Input
                                      id={`rev-date-${a.user_id}`}
                                      type="date"
                                      className="h-8 text-xs bg-background"
                                      value={revisionDueDate[a.user_id] || ''}
                                      onChange={e => setRevisionDueDate(prev => ({ ...prev, [a.user_id]: e.target.value }))}
                                    />
                                  </div>
                                  <div className="flex flex-col gap-1">
                                    <Label htmlFor={`rev-time-${a.user_id}`} className="text-[11px] font-bold text-orange-800">
                                      ⏰ {locale === 'ar' ? 'وقت التسليم الجديد' : 'New Revision Due Time'}
                                    </Label>
                                    <Input
                                      id={`rev-time-${a.user_id}`}
                                      type="time"
                                      className="h-8 text-xs bg-background"
                                      value={revisionDueTime[a.user_id] || '17:00'}
                                      onChange={e => setRevisionDueTime(prev => ({ ...prev, [a.user_id]: e.target.value }))}
                                    />
                                  </div>
                                </div>
                                <div className="flex gap-2 justify-end">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-xs h-8"
                                    onClick={() => {
                                      setActiveRevisionUserId(null);
                                      setRevisionFeedback(prev => ({ ...prev, [a.user_id]: '' }));
                                    }}
                                    disabled={isSubmitting}
                                  >
                                    {t('common.cancel')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    className="bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold h-8"
                                    onClick={() => handleRequestRevision(a.user_id)}
                                    disabled={isSubmitting || !(revisionFeedback[a.user_id] || '').trim()}
                                  >
                                    {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : null} {t('taskDetail.submitRequest')}
                                  </Button>
                                </div>
                              </div>
                            ) : isApproving ? (
                              <div className="flex flex-col gap-3.5 w-full mt-1 bg-emerald-50/40 dark:bg-emerald-955/15 border border-emerald-200 dark:border-emerald-900/40 rounded-[12px] p-4 ms-0">
                                <div className="flex flex-col gap-3">
                                  <div className="flex flex-col gap-1.5">
                                    <Label className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                                      {t('taskDetail.chooseRating')} (1–10)
                                    </Label>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(num => {
                                        const selected = (approvalRating[a.user_id] || 10) === num;
                                        return (
                                          <button
                                            key={num}
                                            type="button"
                                            onClick={() => setApprovalRating(prev => ({ ...prev, [a.user_id]: num }))}
                                            className={cn(
                                              "size-7 rounded-md text-xs font-semibold border transition-all tabular-nums",
                                              selected
                                                ? "bg-[#0F172A] dark:bg-[#1D61E7] text-white border-[#0F172A] dark:border-[#1D61E7]"
                                                : "bg-card text-foreground border-border hover:bg-muted"
                                            )}
                                          >
                                            {num}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  <div className="flex flex-col gap-1.5">
                                    <Label htmlFor={`approval-feedback-${a.user_id}`} className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                                      {t('taskDetail.approvalFeedbackLabel') || 'Feedback (Optional)'}
                                    </Label>
                                    <Input
                                      id={`approval-feedback-${a.user_id}`}
                                      placeholder={t('taskDetail.approvalFeedbackPlaceholder')}
                                      value={approvalFeedback[a.user_id] || ''}
                                      onChange={e => setApprovalFeedback(prev => ({ ...prev, [a.user_id]: e.target.value }))}
                                      className="h-9 text-xs bg-card"
                                    />
                                  </div>
                                </div>

                                <div className="flex gap-2 justify-end">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-xs h-8"
                                    onClick={() => {
                                      setActiveApprovalUserId(null);
                                      setApprovalFeedback(prev => ({ ...prev, [a.user_id]: '' }));
                                    }}
                                    disabled={isSubmitting}
                                  >
                                    {t('common.cancel')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold h-8 gap-1.5"
                                    onClick={() => handleApprove(a.user_id)}
                                    disabled={isSubmitting}
                                  >
                                    {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />} {t('taskDetail.confirmApproval')}
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* ========================================== */}
          {/* SHARED DISCUSSION (CHAT) */}
          {/* ========================================== */}
          <Card className="shadow-xs">
            <div className="bg-muted/30 px-5 py-3 border-b flex items-center justify-between gap-4 flex-wrap">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                💬 {t('taskDetail.chatDiscussion', { count: comments.length })}
              </CardTitle>
              <div className="flex items-center gap-1.5 text-[9px] text-amber-600 font-extrabold bg-amber-50 border border-amber-200/50 rounded-full px-2.5 py-0.5 select-none shrink-0">
                <Clock className="size-3" />
                {t('taskDetail.messagesExpire')}
              </div>
            </div>
            <CardContent className="p-5 flex flex-col gap-4 text-start">
              <div className="flex flex-col gap-4 max-h-[350px] overflow-y-auto pr-1">
                {comments.length === 0 && (
                  <p className="text-muted-foreground text-xs italic py-4 text-center">{t('taskDetail.noMessages') || 'No messages in this task yet.'}</p>
                )}
                {comments.map((comment: Comment) => {
                  const isMe = comment.user?.id === user?.id;
                  return (
                    <div key={comment.id} className={cn("flex gap-2.5 max-w-[85%]", isMe ? "ms-auto flex-row-reverse" : "me-auto")}>
                      <Avatar className="size-7 shrink-0 mt-0.5">
                        <AvatarFallback className="bg-[#0F172A] dark:bg-[#1D61E7] text-white text-[9px] font-bold">
                          {comment.user ? getInitials(comment.user.name) : '?'}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col gap-1 min-w-0">
                        <div className={cn("flex items-baseline gap-1.5 text-[10px] text-muted-foreground", isMe && "flex-row-reverse")}>
                          <span className="font-bold text-foreground/80">{comment.user?.name || t('common.unknown')}</span>
                          <span>{formatDateTime(comment.created_at, locale)}</span>
                          <span className="text-[8px] text-amber-500 font-bold font-mono">({timeUntilExpiry(comment.created_at, t)})</span>
                        </div>
                        <div className={cn(
                          "text-xs px-3.5 py-2.5 rounded-xl leading-relaxed whitespace-pre-wrap border",
                          isMe
                            ? "bg-[#0F172A] dark:bg-[#1D61E7] text-white border-[#0F172A] dark:border-[#1D61E7] rounded-se-none"
                            : "bg-muted text-foreground border-border rounded-ss-none"
                        )}>
                          {comment.content}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Separator className="my-1" />

              <form onSubmit={handlePostComment} className="flex gap-2.5 items-start">
                <Avatar className="size-8 shrink-0 mt-1">
                  <AvatarFallback className="bg-[#1D61E7] text-white text-[10px] font-bold">
                    {user?.name ? getInitials(user.name) : '?'}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 flex flex-col gap-2">
                  <Textarea
                    placeholder={t('taskDetail.addComment')}
                    value={commentText}
                    onChange={e => setCommentText(e.target.value)}
                    rows={2}
                    className="text-xs resize-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (commentText.trim()) {
                          e.currentTarget.form?.requestSubmit();
                        }
                      }
                    }}
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={submittingComment || !commentText.trim()} className="text-xs font-bold h-8 px-4 gap-1">
                      {submittingComment ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3" />}
                      {t('taskDetail.sendMessage')}
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Right Column (1/3 width on desktop): Metadata Sidebar */}
        <div className="flex flex-col gap-6">
          
          {/* Consolidated Task Details & Assignments Card */}
          <Card>
            <div className="bg-muted/30 px-4 py-3 border-b border-border flex items-center justify-between">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t('taskDetail.taskDetails') || 'Task Details'}
              </CardTitle>
            </div>
            <CardContent className="p-4 flex flex-col gap-3.5 text-start text-xs">
              {isOverdue && (
                <div className="rounded-[10px] border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold text-xs">
                  {t('common.overdue')} · {formatDetailDateTime(task.due_date, t, locale)}
                </div>
              )}

              {/* Metadata rows */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{t('taskDetail.dueDate')}</span>
                  <span className={cn("font-semibold tabular-nums text-end", isOverdue ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                    {formatDetailDateTime(task.due_date, t, locale)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{t('taskDetail.created') || 'Created Date'}</span>
                  <span className="text-foreground font-medium tabular-nums text-end">
                    {formatServerTimestamp(task.created_at, locale)}
                  </span>
                </div>
                {task.estimated_time_minutes && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('createTask.estimatedTime')}</span>
                    <span className="font-semibold text-foreground tabular-nums text-end">
                      {formatDuration(task.estimated_time_minutes * 60)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{t('taskDetail.priority')}</span>
                  <PriorityBadge priority={task.priority} />
                </div>
                {task.content_type && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{t('taskDetail.contentType') || 'Task Type'}</span>
                    <Badge variant="outline" className="bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/50 uppercase text-[10px] font-bold">
                      {t('contentType.' + task.content_type.toLowerCase()) || task.content_type}
                    </Badge>
                  </div>
                )}
              </div>

              {/* Creator ("Created By") & Assigned Members */}
              <div className="flex flex-col gap-3.5 border-t border-border pt-3.5">
                {/* Created By */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{t('taskDetail.createdBy') || 'Created By'}</span>
                  {task.creator && (
                    <div className="flex items-center gap-2">
                      <Avatar className="size-6 shrink-0">
                        <AvatarFallback className="bg-[#1D61E7]/10 text-[#1D61E7] text-[9px] font-bold">
                          {getInitials(task.creator.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="font-semibold text-xs text-foreground">{task.creator.name}</span>
                    </div>
                  )}
                </div>

                {/* Assigned Members (Under "created by") */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                    {t('taskDetail.assignedToCount', { count: totalAssignees }) || 'Assigned Members'}
                  </span>
                  {assignees.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {assignees.map(a => (
                        <div key={a.id} className="flex items-center justify-between gap-2.5 rounded-[10px] border border-border bg-muted/30 px-2.5 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Avatar className="size-7 shrink-0">
                              <AvatarFallback className="bg-[#0F172A] dark:bg-[#1D61E7] text-white text-[9px] font-bold">
                                {a.user ? getInitials(a.user.name) : '?'}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-col min-w-0">
                              <span className="text-xs font-semibold truncate text-foreground">{a.user?.name}</span>
                              {a.total_time_spent > 0 || a.timer_started_at ? (
                                <span className="text-[10px] text-[#1D61E7] dark:text-[#60a5fa] font-semibold tabular-nums">
                                  {formatDuration(getAssigneeTime(a))}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="shrink-0 scale-90 origin-end">
                            <StatusBadge status={a.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground italic py-1 block">{t('common.unassigned')}</span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Attached Files List */}

        </div>
      </div>
    </div>
  );
}
