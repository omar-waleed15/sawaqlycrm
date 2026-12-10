'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BriefAnswerValue,
  BriefQuestionItem,
  ClientMeeting,
  ClientOnboarding,
  SocialCredentialPlatform,
  SocialCredentialsAccessPolicy,
} from '@/types';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useFeatureAccess } from '@/lib/featureAccess';
import { useLanguage } from '@/lib/i18n';
import { clientOnboardingApi } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCairoDateTime } from '@/lib/dateUtils';
import { SocialCredentialsAccessModal } from './SocialCredentialsAccessControl';
import BriefQuestionsEditor from './BriefQuestionsEditor';
import DynamicBriefForm from './DynamicBriefForm';
import PreMeetingBriefModal from './PreMeetingBriefModal';
import {
  FALLBACK_DEFAULT_BRIEF_QUESTIONS,
  applyAnswerUpdateToOnboarding,
  getQuestionAnswerFromOnboarding,
} from './briefHelpers';
import {
  Calendar,
  Check,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

interface Step1ClientBriefProps {
  onboarding: ClientOnboarding;
  onChange: (updated: ClientOnboarding) => void;
  canViewSocialCredentials: boolean;
  canEditBriefQuestions?: boolean;
  meetings?: ClientMeeting[];
  onRefreshOnboarding?: () => Promise<void> | void;
}

export default function Step1ClientBrief({
  onboarding,
  onChange,
  canViewSocialCredentials,
  canEditBriefQuestions = false,
  meetings = [],
  onRefreshOnboarding,
}: Step1ClientBriefProps) {
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const isOwner = user?.role === 'owner';
  // Editing here changes this client's questions only; the standard questions are edited in Settings.
  const isEditorRole = canEditBriefQuestions;
  const { hasFeature } = useFeatureAccess();
  const canOpenStandardQuestions = hasFeature('settings.tab.agency');

  const [revealedPasswords, setRevealedPasswords] = useState<
    Record<SocialCredentialPlatform, boolean>
  >({
    facebook: false,
    instagram: false,
    tiktok: false,
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [accessPolicy, setAccessPolicy] =
    useState<SocialCredentialsAccessPolicy | null>(null);

  const [editingQuestionsMode, setEditingQuestionsMode] = useState(false);
  const [syncingDefaults, setSyncingDefaults] = useState(false);
  const [resettingQuestions, setResettingQuestions] = useState(false);
  const [questionActionMsg, setQuestionActionMsg] = useState('');
  const [activeMeetingBriefId, setActiveMeetingBriefId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    clientOnboardingApi
      .getCredentialsAccess()
      .then((res) => {
        if (active && res.policy) {
          setAccessPolicy(res.policy);
        }
      })
      .catch(() => {
        /* ignore badge load failure */
      });
    return () => {
      active = false;
    };
  }, [isOwner]);

  const activeQuestions = useMemo(
    () =>
      onboarding.brief_questions && onboarding.brief_questions.length > 0
        ? onboarding.brief_questions
        : FALLBACK_DEFAULT_BRIEF_QUESTIONS,
    [onboarding.brief_questions]
  );

  const mergedAnswers = useMemo(() => {
    const map: Record<string, BriefAnswerValue> = {};
    for (const q of activeQuestions) {
      map[q.id] = getQuestionAnswerFromOnboarding(onboarding, q);
    }
    return map;
  }, [onboarding, activeQuestions]);

  const handleAnswerChange = (q: BriefQuestionItem, value: BriefAnswerValue) => {
    onChange(applyAnswerUpdateToOnboarding(onboarding, q, value));
  };

  const handleQuestionsChange = (updatedQuestions: BriefQuestionItem[]) => {
    onChange({
      ...onboarding,
      brief_questions: updatedQuestions,
    });
  };

  const handleSyncDefaults = async () => {
    if (!onboarding.client_id || onboarding.client_id === 'new') return;
    setSyncingDefaults(true);
    setQuestionActionMsg('');
    try {
      const res = await clientOnboardingApi.syncClientDefaults(onboarding.client_id);
      if (res.onboarding) {
        onChange(res.onboarding);
      }
      setQuestionActionMsg(
        res.added_count > 0
          ? t('briefEditor.syncedCount').replace('{count}', String(res.added_count))
          : t('briefEditor.alreadyUpToDate')
      );
      setTimeout(() => setQuestionActionMsg(''), 3500);
    } catch (err: unknown) {
      setQuestionActionMsg(err instanceof Error ? err.message : 'Failed to sync default questions');
    } finally {
      setSyncingDefaults(false);
    }
  };

  const handleResetClientQuestions = async () => {
    if (!onboarding.client_id || onboarding.client_id === 'new') return;
    if (!confirm(t('briefEditor.resetClientConfirm'))) return;
    setResettingQuestions(true);
    setQuestionActionMsg('');
    try {
      const res = await clientOnboardingApi.resetClientBriefQuestions(onboarding.client_id);
      if (res.onboarding) {
        onChange(res.onboarding);
      }
      setQuestionActionMsg(t('briefEditor.resetClientDone'));
      setTimeout(() => setQuestionActionMsg(''), 3500);
    } catch (err: unknown) {
      setQuestionActionMsg(err instanceof Error ? err.message : 'Failed to reset questions');
    } finally {
      setResettingQuestions(false);
    }
  };

  const socialCredentials = onboarding.social_credentials || {};

  const updateSocialCredential = (
    platform: SocialCredentialPlatform,
    field: 'email' | 'password',
    value: string
  ) => {
    onChange({
      ...onboarding,
      social_credentials: {
        ...socialCredentials,
        [platform]: {
          ...socialCredentials[platform],
          [field]: value,
        },
      },
    });
  };

  const toggleRevealPassword = (platform: SocialCredentialPlatform) => {
    setRevealedPasswords((prev) => ({
      ...prev,
      [platform]: !prev[platform],
    }));
  };

  const handleCopy = async (key: string, text?: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      /* ignore clipboard denial */
    }
  };

  const credentialPlatforms: {
    key: SocialCredentialPlatform;
    label: string;
    badgeClass: string;
    emailPlaceholder: string;
  }[] = [
    {
      key: 'facebook',
      label: t('onboarding.s1.facebook'),
      badgeClass:
        'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900/50',
      emailPlaceholder: 'page-admin@example.com / phone / username',
    },
    {
      key: 'instagram',
      label: t('onboarding.s1.instagram'),
      badgeClass:
        'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:border-pink-900/50',
      emailPlaceholder: 'brand@example.com / @username / phone',
    },
    {
      key: 'tiktok',
      label: t('onboarding.s1.tiktok'),
      badgeClass:
        'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
      emailPlaceholder: 'tiktok@example.com / @username / phone',
    },
  ];

  const accessSummaryLabel = (() => {
    if (!accessPolicy) return null;
    const roleCount = accessPolicy.allowed_roles.length;
    const userCount = accessPolicy.allowed_user_ids.length;
    if (roleCount === 0 && userCount === 0) {
      return t('onboarding.credentialsAccess.ownerOnlyBadge');
    }
    return t('onboarding.credentialsAccess.summaryBadge')
      .replace('{roles}', String(roleCount))
      .replace('{members}', String(userCount));
  })();

  const upcomingMeetings = useMemo(
    () => meetings.filter((m) => m.status === 'scheduled').slice(0, 3),
    [meetings]
  );

  return (
    <div className="max-w-4xl mx-auto space-y-4 animate-in fade-in duration-300">
      {/* Toolbar for Brief Questions Customization + Upcoming Pre-Meeting Prep */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2 flex-wrap text-start">
          <Badge variant="outline" className="text-[11px] font-semibold">
            <ClipboardList className="size-3.5 mr-1 rtl:ml-1 rtl:mr-0 text-indigo-500" />
            {activeQuestions.filter((q) => q.is_active !== false).length}{' '}
            {t('briefEditor.questionsCountLabel')}
          </Badge>
          {questionActionMsg && (
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {questionActionMsg}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isEditorRole && onboarding.client_id !== 'new' && editingQuestionsMode && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncingDefaults}
                onClick={handleSyncDefaults}
                className="rounded-full text-xs h-8 gap-1.5"
              >
                {syncingDefaults ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                {t('briefEditor.syncNewDefaultsBtn')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resettingQuestions}
                onClick={handleResetClientQuestions}
                className="rounded-full text-xs h-8 gap-1.5"
              >
                {resettingQuestions ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                {t('briefEditor.resetToDefaults')}
              </Button>
            </>
          )}

          {isEditorRole && (
            <Button
              type="button"
              variant={editingQuestionsMode ? 'default' : 'outline'}
              size="sm"
              onClick={() => setEditingQuestionsMode((prev) => !prev)}
              className={`rounded-full text-xs font-semibold h-8 gap-1.5 ${
                editingQuestionsMode
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  : ''
              }`}
            >
              {editingQuestionsMode ? (
                <>
                  <Check className="size-3.5" />
                  {t('briefEditor.doneEditingBtn')}
                </>
              ) : (
                <>
                  <Pencil className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                  {t('briefEditor.customizeClientBtn')}
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Upcoming Meetings Pre-Meeting Brief Bar */}
      {upcomingMeetings.length > 0 && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 px-4 py-3 space-y-2 text-start">
          <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
            <Calendar className="size-3.5" />
            {t('meetings.upcomingPreMeetingBanner')}
          </div>
          <div className="flex flex-wrap gap-2">
            {upcomingMeetings.map((m) => (
              <Button
                key={m.id}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveMeetingBriefId(m.id)}
                className="h-8 text-xs bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800 gap-1.5 rounded-full"
              >
                <ClipboardList className="size-3.5 text-indigo-600" />
                <span className="font-semibold">{m.title}</span>
                <span className="text-[10px] text-muted-foreground">
                  ({formatCairoDateTime(m.scheduled_at, locale, { dateStyle: 'short', timeStyle: 'short' })})
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Main Brief Card */}
      <Card className="p-6 md:p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-md divide-y divide-slate-100 dark:divide-slate-800/80 space-y-6">
        {editingQuestionsMode && isEditorRole ? (
          <div className="space-y-4">
            <div className="text-start space-y-1">
              <h3 className="text-sm font-bold text-foreground">
                {t('briefEditor.clientCustomModeTitle')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('briefEditor.clientCustomModeSub')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('briefEditor.standardInSettingsHint')}{' '}
                {canOpenStandardQuestions && (
                  <Link
                    href="/dashboard/settings?tab=agency"
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {t('briefEditor.openStandardSettings')}
                  </Link>
                )}
              </p>
            </div>
            <BriefQuestionsEditor
              questions={activeQuestions}
              onChange={handleQuestionsChange}
            />
          </div>
        ) : (
          <DynamicBriefForm
            questions={activeQuestions}
            answers={mergedAnswers}
            onChangeAnswer={handleAnswerChange}
          />
        )}

        {/* Encrypted Social Media Login Credentials (FB / IG / TT) */}
        {canViewSocialCredentials && (
          <div className="pt-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
                  <KeyRound className="size-4" />
                  <Label className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeQuestions.filter((q) => q.is_active !== false).length + 1}.{' '}
                    {t('onboarding.brief.socialCredentialsTitle')}
                  </Label>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t('onboarding.brief.socialCredentialsSub')}
                </p>
              </div>

              {isOwner && (
                <div className="flex items-center gap-2 shrink-0">
                  {accessSummaryLabel && (
                    <Badge
                      variant="outline"
                      className="text-[11px] font-semibold bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-300"
                    >
                      {accessSummaryLabel}
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAccessModalOpen(true)}
                    className="rounded-full text-xs font-semibold gap-1.5 h-8"
                  >
                    <ShieldCheck className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                    {t('onboarding.credentialsAccess.manageBtn')}
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4">
              {credentialPlatforms.map((platform) => {
                const creds = socialCredentials[platform.key] || {};
                const isRevealed = revealedPasswords[platform.key];
                const emailCopyKey = `${platform.key}_email`;
                const passwordCopyKey = `${platform.key}_password`;

                return (
                  <div
                    key={platform.key}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className={`text-xs font-bold ${platform.badgeClass}`}>
                        {platform.label}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          {t('onboarding.brief.accountEmail')}
                        </Label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="text"
                            name={`client_${platform.key}_login`}
                            autoComplete="off"
                            dir="ltr"
                            value={creds.email || ''}
                            onChange={(e) =>
                              updateSocialCredential(platform.key, 'email', e.target.value)
                            }
                            placeholder={platform.emailPlaceholder}
                            className="rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-indigo-500 h-9"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={!creds.email}
                            onClick={() => handleCopy(emailCopyKey, creds.email)}
                            title={t('onboarding.brief.copy')}
                            className="size-9 shrink-0 rounded-xl"
                          >
                            {copiedKey === emailCopyKey ? (
                              <Check className="size-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="size-3.5 text-slate-500" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          {t('onboarding.brief.accountPassword')}
                        </Label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type={isRevealed ? 'text' : 'password'}
                            name={`client_${platform.key}_secret`}
                            autoComplete="new-password"
                            dir="ltr"
                            value={creds.password || ''}
                            onChange={(e) =>
                              updateSocialCredential(platform.key, 'password', e.target.value)
                            }
                            placeholder="••••••••"
                            className="rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-indigo-500 h-9"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => toggleRevealPassword(platform.key)}
                            title={
                              isRevealed
                                ? t('onboarding.brief.hidePassword')
                                : t('onboarding.brief.showPassword')
                            }
                            className="size-9 shrink-0 rounded-xl"
                          >
                            {isRevealed ? (
                              <EyeOff className="size-3.5 text-slate-500" />
                            ) : (
                              <Eye className="size-3.5 text-slate-500" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={!creds.password}
                            onClick={() => handleCopy(passwordCopyKey, creds.password)}
                            title={t('onboarding.brief.copy')}
                            className="size-9 shrink-0 rounded-xl"
                          >
                            {copiedKey === passwordCopyKey ? (
                              <Check className="size-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="size-3.5 text-slate-500" />
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {isOwner && (
        <SocialCredentialsAccessModal
          isOpen={isAccessModalOpen}
          onClose={() => setIsAccessModalOpen(false)}
          onSaved={(updatedPolicy) => {
            setAccessPolicy(updatedPolicy);
          }}
        />
      )}

      <PreMeetingBriefModal
        isOpen={Boolean(activeMeetingBriefId)}
        meetingId={activeMeetingBriefId}
        onClose={() => setActiveMeetingBriefId(null)}
        onSaved={() => {
          if (onRefreshOnboarding) onRefreshOnboarding();
        }}
      />
    </div>
  );
}
