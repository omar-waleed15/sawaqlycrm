'use client';

import { Check, FileText, Layers } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';

export interface StepInfo {
  number: number;
  titleKey: string;
  shortTitleKey: string;
  icon: React.ElementType;
}

export const ONBOARDING_STEPS: StepInfo[] = [
  { number: 1, titleKey: 'onboarding.step1.briefTitle', shortTitleKey: 'onboarding.step1.briefTitle', icon: FileText },
  { number: 2, titleKey: 'onboarding.step2.advancedTitle', shortTitleKey: 'onboarding.step2.advancedTitle', icon: Layers },
];

interface OnboardingProgressProps {
  currentStep: number;
  completedSteps: number[];
  onStepClick: (stepNumber: number) => void;
  saving?: boolean;
  lastSavedAt?: Date | null;
}

export default function OnboardingProgress({
  currentStep,
  completedSteps = [],
  onStepClick,
  saving = false,
  lastSavedAt = null,
}: OnboardingProgressProps) {
  const { t } = useLanguage();
  const percentComplete = Math.round((completedSteps.length / ONBOARDING_STEPS.length) * 100);

  return (
    <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-md border-b border-border shadow-2xs py-3 px-4 md:px-8">
      <div className="max-w-7xl mx-auto space-y-3">
        {/* Header & Status Indicator */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-foreground uppercase tracking-wider">
              {t('onboarding.title')}
            </h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#1D61E7]/10 text-[#1D61E7] dark:text-[#60a5fa] font-semibold border border-[#1D61E7]/20 tabular-nums">
              {percentComplete}% {t('common.done') || 'Complete'}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {saving ? (
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold animate-pulse">
                <span className="size-2 rounded-full bg-amber-500 animate-ping" />
                {t('onboarding.saving')}
              </span>
            ) : lastSavedAt ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <Check className="size-3.5" />
                {t('onboarding.saved')}
              </span>
            ) : null}
          </div>
        </div>

        {/* Global Progress Bar */}
        <div className="w-full bg-muted h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-[#1D61E7] h-full transition-all duration-500 ease-out"
            style={{ width: `${percentComplete}%` }}
          />
        </div>

        {/* Steps Navigation Bar */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          {ONBOARDING_STEPS.map((step) => {
            const Icon = step.icon;
            const isCompleted = completedSteps.includes(step.number);
            const isCurrent = currentStep === step.number;

            return (
              <button
                key={step.number}
                type="button"
                onClick={() => onStepClick(step.number)}
                className={`shrink-0 flex items-center gap-2.5 px-3.5 py-2 rounded-[12px] transition-all border whitespace-nowrap ${
                  isCurrent
                    ? 'bg-[#0F172A] dark:bg-[#1D61E7] text-white border-[#0F172A] dark:border-[#1D61E7]'
                    : isCompleted
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/50 hover:bg-emerald-100/60'
                    : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                <div
                  className={`size-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 transition-transform ${
                    isCurrent
                      ? 'bg-[#FFD200] text-[#0F172A] dark:bg-white/20 dark:text-white'
                      : isCompleted
                      ? 'bg-emerald-500 text-white'
                      : 'bg-background border border-border text-muted-foreground'
                  }`}
                >
                  {isCompleted ? <Check className="size-3.5" /> : <Icon className="size-3.5" />}
                </div>

                <div className="text-start">
                  <div className="text-[10px] uppercase tracking-wider font-mono opacity-80 leading-none">
                    {t('common.tasks') || 'Step'} {step.number}
                  </div>
                  <div className="text-xs font-semibold leading-tight mt-0.5 whitespace-nowrap">{t(step.titleKey)}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
