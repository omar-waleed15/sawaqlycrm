'use client';

import { useEffect, useState, useRef, useCallback, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { clientsApi, clientOnboardingApi } from '@/lib/api';
import { Client, ClientMeeting, ClientOnboarding } from '@/types';
import { FALLBACK_DEFAULT_BRIEF_QUESTIONS } from '@/components/onboarding/briefHelpers';
import OnboardingProgress, { ONBOARDING_STEPS } from '@/components/onboarding/OnboardingProgress';
import Step1ClientBrief from '@/components/onboarding/Step1ClientBrief';
import Step2AdvancedData from '@/components/onboarding/Step2AdvancedData';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Save,
  CheckCircle2,
  Building2,
  Loader2,
} from 'lucide-react';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default function ClosedClientOnboardingPage({ params }: PageProps) {
  const resolvedParams = use(params);
  const initialParamId = resolvedParams.id;

  const { user } = useAuth();
  const router = useRouter();

  const { t, locale } = useLanguage();

  // Navigation Guard
  useEffect(() => {
    if (user && !['owner', 'team_leader', 'sales', 'account_manager', 'moderation', 'content_creator'].includes(user.role)) {
      router.replace('/dashboard/closed-clients');
    }
  }, [user, router]);

  const [activeClientId, setActiveClientId] = useState<string>(initialParamId);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [client, setClient] = useState<Client | null>(null);
  const [onboarding, setOnboarding] = useState<ClientOnboarding | null>(null);
  const [canViewSocialCredentials, setCanViewSocialCredentials] = useState(false);
  const [canEditBriefQuestions, setCanEditBriefQuestions] = useState(false);
  const [clientMeetings, setClientMeetings] = useState<ClientMeeting[]>([]);
  const [saveError, setSaveError] = useState('');

  const [currentStep, setCurrentStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isInitialMount = useRef(true);
  const hasLoadedOnce = useRef(false);
  const editVersionRef = useRef(0);

  const userRole = user?.role;

  // Refresh callback (used when pre-meeting modal syncs back to client brief)
  const loadData = useCallback(async () => {
    if (activeClientId === 'new') return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    try {
      const res = await clientOnboardingApi.get(activeClientId);
      const bName = res.onboarding?.client_overview?.business_name?.trim();
      if (res.client) {
        if (bName && (res.client.name === 'New Client' || res.client.name === 'عميل جديد' || !res.client.name)) {
          res.client.name = bName;
          res.client.company = bName;
        }
        setClient(res.client);
      }
      setOnboarding(res.onboarding);
      setCanViewSocialCredentials(Boolean(res.can_view_social_credentials));
      setCanEditBriefQuestions(
        Boolean(res.can_edit_brief_questions) ||
          userRole === 'owner' ||
          userRole === 'team_leader'
      );
      setClientMeetings(res.meetings || []);
      setCompletedSteps(res.onboarding?.completed_steps || []);
    } catch (err: unknown) {
      console.error('Failed to reload onboarding:', err);
    }
  }, [activeClientId, userRole]);

  const effectiveCanViewSocialCredentials =
    user?.role === 'owner' || canViewSocialCredentials;
  const effectiveCanEditBriefQuestions =
    canEditBriefQuestions || user?.role === 'owner' || user?.role === 'team_leader';

  useEffect(() => {
    let active = true;

    if (activeClientId === 'new') {
      Promise.all([
        clientOnboardingApi.getBriefTemplate().catch(() => null),
        clientOnboardingApi.getCredentialsAccess().catch(() => null),
      ])
        .then(([templateRes, accessRes]) => {
          if (!active) return;
          const defaultQuestions =
            templateRes?.questions && templateRes.questions.length > 0
              ? templateRes.questions
              : FALLBACK_DEFAULT_BRIEF_QUESTIONS;
          setClient({
            id: 'new',
            name: '',
            company: '',
            status: 'active',
            pipeline_stage: 'won',
            created_at: new Date().toISOString(),
          });
          setOnboarding({
            client_id: 'new',
            current_step: 1,
            completed_steps: [],
            client_overview: {
              business_name: '',
              company_status: 'Active Client',
            },
            social_credentials: {},
            brief_questions: defaultQuestions,
            brief_answers: {},
          });
          setCanViewSocialCredentials(Boolean(accessRes?.can_view));
          setCanEditBriefQuestions(
            Boolean(templateRes?.can_edit) ||
              userRole === 'owner' ||
              userRole === 'team_leader'
          );
          setClientMeetings([]);
          hasLoadedOnce.current = true;
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      clientOnboardingApi
        .get(activeClientId)
        .then((res) => {
          if (!active) return;
          const bName = res.onboarding?.client_overview?.business_name?.trim();
          if (res.client) {
            if (bName && (res.client.name === 'New Client' || res.client.name === 'عميل جديد' || !res.client.name)) {
              res.client.name = bName;
              res.client.company = bName;
            }
            setClient(res.client);
          }
          setOnboarding(res.onboarding);
          setCanViewSocialCredentials(Boolean(res.can_view_social_credentials));
          setCanEditBriefQuestions(
            Boolean(res.can_edit_brief_questions) ||
              userRole === 'owner' ||
              userRole === 'team_leader'
          );
          setClientMeetings(res.meetings || []);
          if (!hasLoadedOnce.current) {
            setCurrentStep(res.onboarding?.current_step || 1);
            hasLoadedOnce.current = true;
          }
          setCompletedSteps(res.onboarding?.completed_steps || []);
        })
        .catch((err: unknown) => {
          if (!active) return;
          console.error('Failed to load onboarding:', err);
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load client directory');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [activeClientId, userRole]);

  // Execute Save
  const saveOnboarding = async (dataToSave = onboarding, stepToMark = currentStep, targetStep = currentStep) => {
    if (!dataToSave) return;
    const saveStartVersion = editVersionRef.current;
    setSaving(true);
    setSaveError('');

    try {
      let targetId = activeClientId;
      const overview = dataToSave.client_overview || {};
      const businessName = overview.business_name?.trim();

      // Handle NEW client creation first if client ID is 'new'
      if (targetId === 'new') {
        const defaultName = businessName || (locale === 'ar' ? 'عميل جديد' : 'New Client');

        const createdRes = await clientsApi.create({
          name: defaultName,
          company: defaultName,
          email: overview.owner_email || overview.primary_contact_email || overview.email || '',
          phone: overview.owner_phone || overview.primary_contact_phone || overview.phone || '',
          address: overview.address || '',
          status: 'active',
          pipeline_stage: 'won',
        });

        if (createdRes?.client?.id) {
          targetId = createdRes.client.id;
          setActiveClientId(targetId);
          setClient(createdRes.client);
          // Replace URL cleanly without full page re-render
          window.history.replaceState({}, '', `/dashboard/closed-clients/${targetId}/onboarding`);
        } else {
          throw new Error('Failed to create new client record');
        }
      } else if (businessName && client && (client.name !== businessName || client.company !== businessName)) {
        // Sync name & company to the main `clients` database table
        try {
          const updatedClientRes = await clientsApi.update(targetId, {
            name: businessName,
            company: businessName,
          });
          if (updatedClientRes?.client) {
            setClient(updatedClientRes.client);
          }
        } catch (updateErr) {
          console.error('Failed to update client name in clients table:', updateErr);
        }
      }

      const updatedCompleted = Array.from(new Set([...completedSteps, stepToMark]));
      setCompletedSteps(updatedCompleted);

      const { social_credentials: rawSocialCredentials, brief_questions: rawBriefQuestions, ...restData } = dataToSave;
      const payload: Partial<ClientOnboarding> = {
        ...restData,
        ...(effectiveCanViewSocialCredentials && rawSocialCredentials !== undefined
          ? { social_credentials: rawSocialCredentials }
          : {}),
        ...(effectiveCanEditBriefQuestions && rawBriefQuestions !== undefined
          ? { brief_questions: rawBriefQuestions }
          : {}),
        client_id: targetId,
        current_step: targetStep,
        completed_steps: updatedCompleted,
      };

      const res = await clientOnboardingApi.update(targetId, payload);
      if (res.can_view_social_credentials !== undefined) {
        setCanViewSocialCredentials(Boolean(res.can_view_social_credentials));
      }
      if (res.onboarding) {
        if (editVersionRef.current === saveStartVersion) {
          setOnboarding(res.onboarding);
        }
        setLastSavedAt(new Date());
      }
    } catch (err: unknown) {
      console.error('Failed to save onboarding:', err);
      setSaveError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  // Debounced Auto-save when onboarding object changes
  const triggerAutoSave = (updatedData: ClientOnboarding) => {
    editVersionRef.current += 1;
    setOnboarding(updatedData);

    // Keep header name synced with overview business name
    if (updatedData.client_overview?.business_name && client) {
      setClient({
        ...client,
        name: updatedData.client_overview.business_name,
        company: updatedData.client_overview.business_name,
      });
    }

    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(() => {
      saveOnboarding(updatedData, currentStep, currentStep);
    }, 1200);
  };

  // Navigation handlers
  const handleNext = async () => {
    if (currentStep < ONBOARDING_STEPS.length) {
      const nextStep = currentStep + 1;
      setCurrentStep(nextStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      await saveOnboarding(onboarding, currentStep, nextStep);
    }
  };

  const handlePrev = async () => {
    if (currentStep > 1) {
      const prevStep = currentStep - 1;
      setCurrentStep(prevStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      await saveOnboarding(onboarding, currentStep, prevStep);
    }
  };

  const handleStepClick = async (stepNum: number) => {
    setCurrentStep(stepNum);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await saveOnboarding(onboarding, currentStep, stepNum);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <Loader2 className="size-8 animate-spin text-indigo-600 mb-3" />
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
          {t('common.loading')}
        </p>
      </div>
    );
  }

  if (errorMsg || !client || !onboarding) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center max-w-md">
          <Building2 className="size-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('common.noData')}</h2>
          <p className="text-xs text-slate-500 mt-1 mb-4">{errorMsg || 'Unable to locate client record.'}</p>
          <Link href="/dashboard/closed-clients">
            <Button variant="outline" className="rounded-full text-xs">
              <ArrowLeft className="size-3.5 mr-1.5 rtl:ml-1.5 rtl:mr-0 rtl:rotate-180" /> {t('onboarding.backToClosedClients')}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/70 dark:bg-slate-950 pb-20">
      {/* Header Top Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 md:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href={
                activeClientId === 'new'
                  ? '/dashboard/closed-clients'
                  : client.pipeline_stage !== 'won'
                    ? user?.role === 'sales'
                      ? '/dashboard/sales-calendar'
                      : '/dashboard/clients'
                    : `/dashboard/closed-clients/${activeClientId}`
              }
            >
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <ArrowLeft className="size-4 mr-1 rtl:ml-1 rtl:mr-0 rtl:rotate-180" />{' '}
                {activeClientId === 'new' || client.pipeline_stage !== 'won'
                  ? t('common.back') || t('onboarding.backToClosedClients')
                  : t('onboarding.backToPortal')}
              </Button>
            </Link>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {onboarding.client_overview?.business_name?.trim() || client.company || client.name || (locale === 'ar' ? 'إعداد عميل جديد' : 'New Client Setup')}
                </h1>
                <Badge variant="outline" className="text-xs font-semibold capitalize">
                  {onboarding.client_overview?.company_status || client.status || 'Active Client'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500">
                {t('onboarding.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              onClick={() => saveOnboarding(onboarding, currentStep)}
              disabled={saving}
              className="rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-4 shadow-sm"
            >
              {saving ? (
                <>
                  <Loader2 className="size-3.5 mr-1.5 rtl:ml-1.5 rtl:mr-0 animate-spin" /> {t('onboarding.saving')}
                </>
              ) : (
                <>
                  <Save className="size-3.5 mr-1.5 rtl:ml-1.5 rtl:mr-0" /> {t('onboarding.saveChanges')}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Sticky Progress Indicator */}
      <OnboardingProgress
        currentStep={currentStep}
        completedSteps={completedSteps}
        onStepClick={handleStepClick}
        saving={saving}
        lastSavedAt={lastSavedAt}
      />

      {/* Main Form Content Container */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 pt-8">
        {saveError && (
          <div className="mb-4 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {saveError}
          </div>
        )}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold font-mono uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
              {t('onboarding.stepOf').replace('{current}', String(currentStep)).replace('{total}', String(ONBOARDING_STEPS.length))}
            </span>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
              {t(ONBOARDING_STEPS[currentStep - 1]?.titleKey)}
            </h2>
          </div>
        </div>

        {/* Dynamic Step View */}
        <div className="transition-all duration-300">
          {currentStep === 1 && (
            <Step1ClientBrief
              onboarding={onboarding}
              canViewSocialCredentials={effectiveCanViewSocialCredentials}
              canEditBriefQuestions={effectiveCanEditBriefQuestions}
              meetings={clientMeetings}
              onRefreshOnboarding={loadData}
              onChange={(updated) => triggerAutoSave(updated)}
            />
          )}

          {currentStep === 2 && (
            <Step2AdvancedData
              onboarding={onboarding}
              onChange={(updated) => triggerAutoSave(updated)}
            />
          )}
        </div>

        {/* Bottom Wizard Controls */}
        <div className="mt-10 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between gap-4">
          <Button
            type="button"
            variant="outline"
            onClick={handlePrev}
            disabled={currentStep === 1}
            className="rounded-full text-xs font-semibold px-5"
          >
            <ChevronLeft className="size-4 mr-1 rtl:ml-1 rtl:mr-0 rtl:rotate-180" /> {t('onboarding.prevStep')}
          </Button>

          <div className="text-xs text-slate-400 font-mono hidden sm:block">
            {t('onboarding.stepOf').replace('{current}', String(currentStep)).replace('{total}', String(ONBOARDING_STEPS.length))}
          </div>

          {currentStep < ONBOARDING_STEPS.length ? (
            <Button
              type="button"
              onClick={handleNext}
              className="rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-6 shadow-sm"
            >
              {t('onboarding.nextStep')} <ChevronRight className="size-4 ml-1 rtl:mr-1 rtl:ml-0 rtl:rotate-180" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={async () => {
                await saveOnboarding(onboarding, 2);
                router.push(activeClientId === 'new' ? '/dashboard/closed-clients' : `/dashboard/closed-clients/${activeClientId}`);
              }}
              className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-6 shadow-sm"
            >
              {t('onboarding.complete')} <CheckCircle2 className="size-4 ml-1.5 rtl:mr-1.5 rtl:ml-0" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
