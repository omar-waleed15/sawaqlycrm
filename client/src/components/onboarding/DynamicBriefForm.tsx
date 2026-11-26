'use client';

import {
  BriefAnswersMap,
  BriefAnswerValue,
  BriefQuestionItem,
} from '@/types';
import { useLanguage } from '@/lib/i18n';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Building2,
  FileText,
  Target,
  Users2,
  Sparkles,
  HelpCircle,
  AlertTriangle,
  Flame,
  Volume2,
  ShieldAlert,
  Swords,
  Paintbrush,
} from 'lucide-react';
import {
  getLocalizedQuestionHelper,
  getLocalizedQuestionLabel,
  getLocalizedQuestionPlaceholder,
} from './briefHelpers';

interface DynamicBriefFormProps {
  questions: BriefQuestionItem[];
  answers: BriefAnswersMap;
  onChangeAnswer: (question: BriefQuestionItem, value: BriefAnswerValue) => void;
  masterReferenceAnswers?: BriefAnswersMap;
  compact?: boolean;
}

function getQuestionIcon(id: string, isDanger?: boolean) {
  switch (id) {
    case 'q_business_name':
      return <Building2 className="size-4" />;
    case 'q_business_description':
      return <FileText className="size-4" />;
    case 'q_what_business_does':
      return <Sparkles className="size-4" />;
    case 'q_products_services':
      return <Flame className="size-4 text-amber-500" />;
    case 'q_usp':
      return <Target className="size-4 text-emerald-500" />;
    case 'q_why_hired':
      return <HelpCircle className="size-4 text-blue-500" />;
    case 'q_main_objective':
      return <Target className="size-4 text-violet-500" />;
    case 'q_pain_points':
      return <AlertTriangle className="size-4 text-rose-500" />;
    case 'q_brand_voice':
      return <Volume2 className="size-4 text-cyan-500" />;
    case 'q_target_audience':
      return <Users2 className="size-4 text-teal-500" />;
    case 'q_competitors':
      return <Swords className="size-4 text-amber-600" />;
    case 'q_content_style':
      return <Paintbrush className="size-4 text-purple-500" />;
    case 'q_what_to_avoid':
      return <ShieldAlert className="size-4 text-rose-500" />;
    default:
      return (
        <FileText
          className={`size-4 ${isDanger ? 'text-rose-500' : 'text-indigo-500'}`}
        />
      );
  }
}

export default function DynamicBriefForm({
  questions,
  answers,
  onChangeAnswer,
  masterReferenceAnswers,
  compact = false,
}: DynamicBriefFormProps) {
  const { locale, t } = useLanguage();
  const isAr = locale === 'ar';

  const activeQuestions = questions.filter((q) => q.is_active !== false);

  if (activeQuestions.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-muted-foreground italic">
        {t('briefEditor.noActiveQuestions')}
      </div>
    );
  }

  return (
    <div className={compact ? 'divide-y divide-slate-100 dark:divide-slate-800/80 space-y-4' : 'divide-y divide-slate-100 dark:divide-slate-800/80 space-y-6'}>
      {activeQuestions.map((q, index) => {
        const label = getLocalizedQuestionLabel(q, isAr);
        const placeholder = getLocalizedQuestionPlaceholder(q, isAr);
        const helper = getLocalizedQuestionHelper(q, isAr);
        const currentValue = answers[q.id];
        const isDanger = q.id === 'q_pain_points' || q.id === 'q_what_to_avoid';

        const masterVal = masterReferenceAnswers?.[q.id];
        const masterDisplay = (() => {
          if (!masterVal) return '';
          if (typeof masterVal === 'string') return masterVal.trim();
          const parts = [masterVal.age_range, masterVal.gender].filter(Boolean);
          return parts.join(' / ');
        })();

        return (
          <div key={q.id} className={`${index === 0 ? 'pt-0' : compact ? 'pt-4' : 'pt-6'} space-y-2 text-start`}>
            <div className={`flex items-center gap-2 font-bold text-sm ${isDanger ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
              {getQuestionIcon(q.id, isDanger)}
              <Label className="text-sm font-bold text-slate-900 dark:text-white">
                {index + 1}. {label}
                {q.required ? ' *' : ''}
              </Label>
            </div>

            {helper && (
              <p className="text-xs text-muted-foreground leading-relaxed">{helper}</p>
            )}

            {q.type === 'text' && (
              <Input
                value={typeof currentValue === 'string' ? currentValue : ''}
                onChange={(e) => onChangeAnswer(q, e.target.value)}
                placeholder={placeholder}
                className="rounded-xl border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-indigo-500"
              />
            )}

            {q.type === 'textarea' && (
              <Textarea
                value={typeof currentValue === 'string' ? currentValue : ''}
                onChange={(e) => onChangeAnswer(q, e.target.value)}
                placeholder={placeholder}
                className={`rounded-xl ${compact ? 'min-h-[72px]' : 'min-h-[90px]'} ${
                  isDanger
                    ? 'border-rose-200 dark:border-rose-900/40 focus:ring-2 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-indigo-500'
                }`}
              />
            )}

            {q.type === 'select' && (
              <Select
                value={typeof currentValue === 'string' ? currentValue : ''}
                onValueChange={(val) => onChangeAnswer(q, val || '')}
              >
                <SelectTrigger className="rounded-xl border-slate-200 dark:border-slate-800 bg-background">
                  <SelectValue placeholder={placeholder || t('common.select')} />
                </SelectTrigger>
                <SelectContent>
                  {(q.options || []).map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {q.type === 'age_gender_pair' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs text-slate-500 mb-1.5 block">
                    {isAr ? 'الفئة العمرية (Age Range)' : 'Age Range'}
                  </Label>
                  <Input
                    value={
                      currentValue && typeof currentValue === 'object'
                        ? currentValue.age_range || ''
                        : ''
                    }
                    onChange={(e) => {
                      const prev =
                        currentValue && typeof currentValue === 'object' ? currentValue : {};
                      onChangeAnswer(q, { ...prev, age_range: e.target.value });
                    }}
                    placeholder={isAr ? 'مثال: 25 - 45' : 'e.g. 25-45 years'}
                    className="rounded-xl border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-500 mb-1.5 block">
                    {isAr ? 'الجنس (Gender)' : 'Gender'}
                  </Label>
                  <Input
                    value={
                      currentValue && typeof currentValue === 'object'
                        ? currentValue.gender || ''
                        : ''
                    }
                    onChange={(e) => {
                      const prev =
                        currentValue && typeof currentValue === 'object' ? currentValue : {};
                      onChangeAnswer(q, { ...prev, gender: e.target.value });
                    }}
                    placeholder={isAr ? 'الكل / ذكور / إناث' : 'All / Both / Female / Male'}
                    className="rounded-xl border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            )}

            {masterReferenceAnswers && masterDisplay && (
              <p className="text-[11px] text-muted-foreground bg-muted/30 rounded-lg px-2.5 py-1.5 border border-border/50">
                <span className="font-semibold text-foreground/80">
                  {t('meetings.currentClientBriefAnswer')}:{' '}
                </span>
                {masterDisplay}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
