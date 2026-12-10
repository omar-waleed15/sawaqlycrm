'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BriefQuestionItem,
  Client,
  ClientMeeting,
  ClientMeetingStatus,
  ClientMeetingType,
  User,
} from '@/types';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { clientMeetingsApi, clientOnboardingApi, usersApi } from '@/lib/api';
import { formatCairoDateTime, getCairoTodayString, toCairoISOString } from '@/lib/dateUtils';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import BriefQuestionsEditor from '@/components/onboarding/BriefQuestionsEditor';
import PreMeetingBriefModal from '@/components/onboarding/PreMeetingBriefModal';
import { FALLBACK_DEFAULT_BRIEF_QUESTIONS, isBriefAnswerFilled } from '@/components/onboarding/briefHelpers';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';

interface ClosedClientMeetingsProps {
  client: Client;
}

export default function ClosedClientMeetings({ client }: ClosedClientMeetingsProps) {
  const { user } = useAuth();
  const { t, locale } = useLanguage();

  const canManageMeetings = !!(
    user &&
    ['owner', 'team_leader', 'account_manager', 'sales'].includes(user.role)
  );
  // Anyone who can manage meetings can adjust a meeting's questions; the standard questions live in Settings.
  const canEditQuestions = Boolean(user);

  const [loading, setLoading] = useState(true);
  const [meetings, setMeetings] = useState<ClientMeeting[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  // Pre-meeting Brief modal state
  const [activeBriefMeetingId, setActiveBriefMeetingId] = useState<string | null>(null);

  // Schedule meeting modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  const [teamMembers, setTeamMembers] = useState<User[]>([]);
  const [title, setTitle] = useState('');
  const [meetingType, setMeetingType] = useState<ClientMeetingType>('monthly_review');
  const [scheduledAt, setScheduledAt] = useState('');
  const [locationOrLink, setLocationOrLink] = useState('');
  const [notes, setNotes] = useState('');
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);

  const [showCustomQuestions, setShowCustomQuestions] = useState(false);
  const [clientQuestions, setClientQuestions] = useState<BriefQuestionItem[]>(
    FALLBACK_DEFAULT_BRIEF_QUESTIONS
  );
  const [customMeetingQuestions, setCustomMeetingQuestions] = useState<BriefQuestionItem[]>(
    FALLBACK_DEFAULT_BRIEF_QUESTIONS
  );

  const refreshMeetings = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const res = await clientMeetingsApi.list({ clientId: client.id });
      setMeetings(res.meetings || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load meetings');
    } finally {
      setLoading(false);
    }
  }, [client.id]);

  useEffect(() => {
    let active = true;
    clientMeetingsApi
      .list({ clientId: client.id })
      .then((res) => {
        if (!active) return;
        setMeetings(res.meetings || []);
        setErrorMsg('');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load meetings');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client.id]);

  const openCreateModal = async () => {
    setCreateError('');
    setTitle(`${client.company || client.name} — `);
    setMeetingType('monthly_review');
    setScheduledAt('');
    setLocationOrLink('');
    setNotes('');
    setAttendeeIds([]);
    setShowCustomQuestions(false);
    setCreateOpen(true);

    try {
      const [usersRes, onboardingRes] = await Promise.all([
        teamMembers.length === 0 ? usersApi.list().catch(() => ({ users: [] })) : Promise.resolve({ users: teamMembers }),
        clientOnboardingApi.get(client.id).catch(() => null),
      ]);
      if (usersRes?.users) {
        setTeamMembers(usersRes.users.filter((u: User) => u.role !== 'client'));
      }
      const qList = onboardingRes?.onboarding?.brief_questions || FALLBACK_DEFAULT_BRIEF_QUESTIONS;
      setClientQuestions(qList);
      setCustomMeetingQuestions(qList);
    } catch {
      /* ignore prefill failures */
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduledAt) {
      setCreateError(locale === 'ar' ? 'يرجى تحديد تاريخ ووقت الاجتماع' : 'Please select meeting date & time');
      return;
    }

    setSubmitting(true);
    setCreateError('');
    try {
      await clientMeetingsApi.create({
        client_id: client.id,
        title: title.trim() || undefined,
        meeting_type: meetingType,
        scheduled_at: toCairoISOString(scheduledAt),
        location_or_link: locationOrLink.trim() || undefined,
        notes: notes.trim() || undefined,
        attendee_ids: attendeeIds,
        prefill_from_client: true,
        ...(canEditQuestions && showCustomQuestions
          ? { brief_questions: customMeetingQuestions }
          : {}),
      });
      setCreateOpen(false);
      refreshMeetings();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Failed to schedule meeting');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (meetingId: string, status: ClientMeetingStatus) => {
    try {
      await clientMeetingsApi.update(meetingId, { status });
      refreshMeetings();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update meeting status');
    }
  };

  const handleDelete = async (meetingId: string) => {
    if (!confirm(t('meetings.deleteConfirm'))) return;
    try {
      await clientMeetingsApi.delete(meetingId);
      refreshMeetings();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete meeting');
    }
  };

  const statusBadgeClass = (status: ClientMeetingStatus) => {
    switch (status) {
      case 'scheduled':
        return 'bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-900';
      case 'completed':
        return 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900';
      case 'cancelled':
        return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400';
    }
  };

  return (
    <div className="space-y-5 text-start">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <Calendar className="size-4 text-indigo-600" />
            {t('meetings.sectionTitle')}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('meetings.sectionSubtitle')}
          </p>
        </div>

        {canManageMeetings && (
          <Button
            type="button"
            size="sm"
            onClick={openCreateModal}
            className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold gap-1.5 rounded-full px-4 self-start sm:self-auto"
          >
            <Plus className="size-3.5" />
            {t('meetings.scheduleBtn')}
          </Button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900/50 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-indigo-600" />
          <span>{t('common.loading')}</span>
        </div>
      ) : meetings.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center space-y-3">
            <Calendar className="size-9 text-muted-foreground/50 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">{t('meetings.emptyTitle')}</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {t('meetings.emptyDesc')}
              </p>
            </div>
            {canManageMeetings && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openCreateModal}
                className="text-xs gap-1.5 rounded-full"
              >
                <Plus className="size-3.5" />
                {t('meetings.scheduleBtn')}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5">
          {meetings.map((m) => {
            const activeQs = (m.brief_questions || []).filter((q) => q.is_active !== false);
            const answeredCount = activeQs.filter((q) =>
              isBriefAnswerFilled((m.brief_answers || {})[q.id])
            ).length;

            return (
              <Card key={m.id} className="border-border/80 hover:border-indigo-200 dark:hover:border-indigo-900/60 transition-colors">
                <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-sm text-foreground">{m.title}</h4>
                      <Badge variant="outline" className={`text-[10px] font-bold ${statusBadgeClass(m.status)}`}>
                        {t(`meetings.status.${m.status}`)}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {t(`meetings.type.${m.meeting_type}`)}
                      </Badge>
                      {m.brief_customized && (
                        <Badge className="text-[10px] bg-indigo-600 text-white">
                          {t('meetings.customizedQuestionsBadge')}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                        <Calendar className="size-3.5" />
                        {formatCairoDateTime(m.scheduled_at, locale, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                      {m.location_or_link && (
                        <span className="flex items-center gap-1">
                          <MapPin className="size-3.5" />
                          {m.location_or_link}
                        </span>
                      )}
                      {activeQs.length > 0 && (
                        <span className="flex items-center gap-1 font-mono text-[11px]">
                          <ClipboardList className="size-3.5 text-emerald-600" />
                          {answeredCount}/{activeQs.length} {t('meetings.answeredCount')}
                        </span>
                      )}
                    </div>

                    {m.notes && (
                      <p className="text-xs text-muted-foreground bg-muted/30 rounded-lg px-2.5 py-1.5 border border-border/50">
                        {m.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setActiveBriefMeetingId(m.id)}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold gap-1.5 rounded-full h-8 px-3.5"
                    >
                      {canEditQuestions ? (
                        <Pencil className="size-3.5" />
                      ) : (
                        <ClipboardList className="size-3.5" />
                      )}
                      {canEditQuestions
                        ? t('meetings.prepareEditBriefBtn')
                        : t('meetings.viewFillBriefBtn')}
                    </Button>

                    {canManageMeetings && m.status === 'scheduled' && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleStatusChange(m.id, 'completed')}
                          title={t('meetings.markCompleted')}
                          className="h-8 text-xs gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                        >
                          <CheckCircle2 className="size-3.5" />
                          <span className="hidden sm:inline">{t('meetings.markCompleted')}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleStatusChange(m.id, 'cancelled')}
                          title={t('meetings.cancelMeeting')}
                          className="size-8 text-amber-600"
                        >
                          <XCircle className="size-4" />
                        </Button>
                      </>
                    )}

                    {canManageMeetings && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(m.id)}
                        title={t('common.delete')}
                        className="size-8 text-rose-600"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pre-Meeting Brief Modal */}
      <PreMeetingBriefModal
        isOpen={Boolean(activeBriefMeetingId)}
        meetingId={activeBriefMeetingId}
        onClose={() => setActiveBriefMeetingId(null)}
        onSaved={() => refreshMeetings()}
      />

      {/* Schedule Meeting Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title={`📅 ${t('meetings.scheduleModalTitle')}`}
        maxWidth={canEditQuestions && showCustomQuestions ? 740 : 560}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-start max-h-[75vh] overflow-y-auto pr-1">
          {createError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900/50 p-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold">{t('meetings.meetingTitleLabel')}</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('meetings.meetingTitlePlaceholder')}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold">{t('meetings.meetingTypeLabel')}</Label>
              <Select
                value={meetingType}
                onValueChange={(v) => setMeetingType((v as ClientMeetingType) || 'monthly_review')}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="discovery">{t('meetings.type.discovery')}</SelectItem>
                  <SelectItem value="onboarding">{t('meetings.type.onboarding')}</SelectItem>
                  <SelectItem value="monthly_review">{t('meetings.type.monthly_review')}</SelectItem>
                  <SelectItem value="follow_up">{t('meetings.type.follow_up')}</SelectItem>
                  <SelectItem value="other">{t('meetings.type.other')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold">{t('meetings.dateTimeLabel')} *</Label>
              <Input
                type="datetime-local"
                min={`${getCairoTodayString()}T00:00`}
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                required
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold">{t('meetings.locationLabel')}</Label>
              <Input
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
                placeholder={t('meetings.locationPlaceholder')}
                className="h-9 text-xs"
              />
            </div>
          </div>

          {teamMembers.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-bold flex items-center gap-1">
                <Users className="size-3.5 text-indigo-500" />
                {t('meetings.attendeesLabel')}
              </Label>
              <div className="flex flex-wrap gap-1.5 p-2 rounded-lg border bg-background max-h-24 overflow-y-auto">
                {teamMembers.map((member) => {
                  const isSelected = attendeeIds.includes(member.id);
                  return (
                    <Badge
                      key={member.id}
                      variant={isSelected ? 'default' : 'outline'}
                      className={`cursor-pointer text-[11px] py-1 ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'hover:bg-muted text-muted-foreground'
                      }`}
                      onClick={() =>
                        setAttendeeIds((prev) =>
                          isSelected
                            ? prev.filter((id) => id !== member.id)
                            : [...prev, member.id]
                        )
                      }
                    >
                      {isSelected ? '✓ ' : '+ '}
                      {member.name}
                    </Badge>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs font-bold">{t('meetings.notesLabel')}</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('meetings.notesPlaceholder')}
              rows={2}
              className="text-xs resize-none"
            />
          </div>

          {canEditQuestions && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                  <ClipboardList className="size-4" />
                  {t('meetings.customizeBeforeCreateLabel')}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!showCustomQuestions) {
                      setCustomMeetingQuestions(clientQuestions);
                    }
                    setShowCustomQuestions((prev) => !prev);
                  }}
                  className="h-7 text-xs gap-1"
                >
                  <Pencil className="size-3" />
                  {showCustomQuestions
                    ? t('meetings.hideQuestionEditor')
                    : t('meetings.editQuestionsNow')}
                </Button>
              </div>

              {showCustomQuestions && (
                <BriefQuestionsEditor
                  questions={customMeetingQuestions}
                  onChange={setCustomMeetingQuestions}
                  compact
                />
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreateOpen(false)}
              disabled={submitting}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-1.5 px-4"
            >
              {submitting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              {t('meetings.saveScheduleBtn')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
