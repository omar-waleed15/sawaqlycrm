'use client';

import { useEffect, useState } from 'react';
import {
  BriefAnswersMap,
  BriefAnswerValue,
  BriefQuestionItem,
  Client,
  ClientMeeting,
} from '@/types';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { clientMeetingsApi } from '@/lib/api';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCairoDateTime } from '@/lib/dateUtils';
import BriefQuestionsEditor from './BriefQuestionsEditor';
import DynamicBriefForm from './DynamicBriefForm';
import { isBriefAnswerFilled } from './briefHelpers';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MapPin,
  Pencil,
  Save,
} from 'lucide-react';

interface PreMeetingBriefModalProps {
  isOpen: boolean;
  meetingId: string | null;
  onClose: () => void;
  onSaved?: (updatedMeeting: ClientMeeting) => void;
}

function PreMeetingBriefBody({
  meetingId,
  onClose,
  onSaved,
}: {
  meetingId: string;
  onClose: () => void;
  onSaved?: (updatedMeeting: ClientMeeting) => void;
}) {
  const { user } = useAuth();
  const { t, locale } = useLanguage();

  // Anyone preparing the meeting can adjust its questions; the standard questions live in Settings.
  const canEditQuestions = Boolean(user);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const [meeting, setMeeting] = useState<ClientMeeting | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [questions, setQuestions] = useState<BriefQuestionItem[]>([]);
  const [answers, setAnswers] = useState<BriefAnswersMap>({});
  const [masterAnswers, setMasterAnswers] = useState<BriefAnswersMap>({});
  const [questionsEditedThisSession, setQuestionsEditedThisSession] = useState(false);

  const [mode, setMode] = useState<'answers' | 'questions'>('answers');
  const [syncAnswersToClient, setSyncAnswersToClient] = useState(true);
  const [promoteQuestionsToClient, setPromoteQuestionsToClient] = useState(false);

  useEffect(() => {
    let active = true;
    clientMeetingsApi
      .get(meetingId)
      .then((res) => {
        if (!active) return;
        const m = res.meeting;
        setMeeting(m);
        setClient(res.client || m.client || null);
        setQuestions(m.brief_questions || []);
        setAnswers(m.brief_answers || {});
        setMasterAnswers(res.client_master_answers || {});
        setSyncAnswersToClient(!m.brief_customized);
        setPromoteQuestionsToClient(false);
        setErrorMsg('');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load meeting brief');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [meetingId]);

  const activeQuestions = questions.filter((q) => q.is_active !== false);
  const answeredCount = activeQuestions.filter((q) =>
    isBriefAnswerFilled(answers[q.id])
  ).length;

  const handleQuestionsChange = (updated: BriefQuestionItem[]) => {
    setQuestions(updated);
    if (!questionsEditedThisSession) {
      setQuestionsEditedThisSession(true);
      setSyncAnswersToClient(false);
    }
  };

  const handleAnswerChange = (q: BriefQuestionItem, value: BriefAnswerValue) => {
    setAnswers((prev) => ({
      ...prev,
      [q.id]: value,
    }));
  };

  const handleSave = async () => {
    if (!meeting) return;
    setSaving(true);
    setErrorMsg('');
    setSavedNotice(false);

    try {
      const payload: Parameters<typeof clientMeetingsApi.update>[1] = {
        brief_answers: answers,
        sync_answers_to_client_brief: syncAnswersToClient,
        ...(canEditQuestions ? { brief_questions: questions } : {}),
        ...(canEditQuestions
          ? { sync_questions_to_client_brief: promoteQuestionsToClient }
          : {}),
      };

      const res = await clientMeetingsApi.update(meeting.id, payload);
      setMeeting(res.meeting);
      setSavedNotice(true);
      if (onSaved) onSaved(res.meeting);
      setTimeout(() => {
        onClose();
      }, 600);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save meeting brief');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 text-start max-h-[75vh] overflow-y-auto pr-1">
      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-6 animate-spin text-indigo-600" />
          <span>{t('common.loading')}</span>
        </div>
      ) : errorMsg ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900/50 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : meeting ? (
        <>
          {/* Meeting Header Summary */}
          <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 space-y-2">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  {meeting.title}
                </h4>
                {(client?.company || client?.name) && (
                  <p className="text-xs text-muted-foreground">
                    {client.company || client.name}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge variant="outline" className="text-[10px] font-bold">
                  {t(`meetings.type.${meeting.meeting_type}`)}
                </Badge>
                {(meeting.brief_customized || questionsEditedThisSession) && (
                  <Badge className="text-[10px] bg-indigo-600 text-white">
                    {t('meetings.customizedQuestionsBadge')}
                  </Badge>
                )}
                <Badge variant="outline" className="text-[10px] font-mono">
                  {answeredCount}/{activeQuestions.length} {t('meetings.answeredCount')}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-300">
                <Calendar className="size-3.5" />
                {formatCairoDateTime(meeting.scheduled_at, locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
              {meeting.location_or_link && (
                <span className="flex items-center gap-1">
                  <MapPin className="size-3.5" />
                  {meeting.location_or_link}
                </span>
              )}
            </div>
          </div>

          {/* Mode Switcher (Fill Brief vs Customize Questions for Owner & TL) */}
          <div className="flex items-center justify-between gap-2 flex-wrap border-b pb-3">
            <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl border">
              <button
                type="button"
                onClick={() => setMode('answers')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  mode === 'answers'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <ClipboardList className="size-3.5 text-indigo-500" />
                {t('meetings.fillBriefTab')}
              </button>
              {canEditQuestions && (
                <button
                  type="button"
                  onClick={() => setMode('questions')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                    mode === 'questions'
                      ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Pencil className="size-3.5" />
                  {t('meetings.customizeQuestionsTab')}
                </button>
              )}
            </div>

            {!canEditQuestions && (
              <span className="text-[11px] text-muted-foreground">
                {t('briefEditor.onlyOwnerTlCanEditNotice')}
              </span>
            )}
          </div>

          {/* Body */}
          {mode === 'questions' && canEditQuestions ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {t('meetings.customizeQuestionsHint')}
              </p>
              <BriefQuestionsEditor
                questions={questions}
                onChange={handleQuestionsChange}
                compact
              />
            </div>
          ) : (
            <DynamicBriefForm
              questions={questions}
              answers={answers}
              onChangeAnswer={handleAnswerChange}
              masterReferenceAnswers={masterAnswers}
              compact
            />
          )}

          {/* Sync Options */}
          <div className="rounded-xl border bg-muted/20 p-3 space-y-2 text-xs">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={syncAnswersToClient}
                onChange={(e) => setSyncAnswersToClient(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>
                <strong className="block text-foreground">
                  {t('meetings.syncAnswersToBriefLabel')}
                </strong>
                <span className="text-[11px] text-muted-foreground">
                  {t('meetings.syncAnswersToBriefHint')}
                </span>
              </span>
            </label>

            {canEditQuestions && (
              <label className="flex items-start gap-2 cursor-pointer pt-1 border-t border-border/60">
                <input
                  type="checkbox"
                  checked={promoteQuestionsToClient}
                  onChange={(e) => setPromoteQuestionsToClient(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  <strong className="block text-foreground">
                    {t('meetings.promoteQuestionsToClientLabel')}
                  </strong>
                  <span className="text-[11px] text-muted-foreground">
                    {t('meetings.promoteQuestionsToClientHint')}
                  </span>
                </span>
              </label>
            )}
          </div>

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900/50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-4 shrink-0" />
              {t('meetings.briefSaved')}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saving}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-1.5 px-4"
            >
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {t('meetings.saveMeetingBrief')}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function PreMeetingBriefModal({
  isOpen,
  meetingId,
  onClose,
  onSaved,
}: PreMeetingBriefModalProps) {
  const { t } = useLanguage();

  if (!isOpen || !meetingId) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`📋 ${t('meetings.preMeetingBriefTitle')}`}
      maxWidth={780}
    >
      <PreMeetingBriefBody
        key={meetingId}
        meetingId={meetingId}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Modal>
  );
}
