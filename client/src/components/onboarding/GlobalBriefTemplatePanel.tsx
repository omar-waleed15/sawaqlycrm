'use client';

import { useEffect, useState } from 'react';
import { BriefQuestionItem } from '@/types';
import { clientOnboardingApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import BriefQuestionsEditor from './BriefQuestionsEditor';
import { CheckCircle2, ClipboardList, Loader2, RotateCcw, Save } from 'lucide-react';

export default function GlobalBriefTemplatePanel() {
  const { t } = useLanguage();
  const [questions, setQuestions] = useState<BriefQuestionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    clientOnboardingApi
      .getBriefTemplate()
      .then((res) => {
        if (active) {
          setQuestions(res.questions || []);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load brief template');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    setSavedNotice(false);
    try {
      const res = await clientOnboardingApi.updateBriefTemplate(questions);
      setQuestions(res.questions || questions);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save default brief questions');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!confirm(t('briefEditor.resetGlobalConfirm'))) return;
    setResetting(true);
    setErrorMsg('');
    setSavedNotice(false);
    try {
      const res = await clientOnboardingApi.resetBriefTemplate();
      setQuestions(res.questions || []);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset template');
    } finally {
      setResetting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b flex flex-row items-center justify-between gap-3 flex-wrap">
        <div className="space-y-1 text-start">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="size-4 text-indigo-600 dark:text-indigo-400" />
            {t('briefEditor.globalTitle')}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {t('briefEditor.globalSubtitle')}
          </p>
        </div>
        <Badge variant="outline" className="text-[11px] font-semibold shrink-0">
          {questions.filter((q) => q.is_active !== false).length} / {questions.length}{' '}
          {t('briefEditor.activeCountLabel')}
        </Badge>
      </CardHeader>

      <CardContent className="pt-5 space-y-4">
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900/50 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {savedNotice && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900/50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-4 shrink-0" />
            {t('briefEditor.globalSaved')}
          </div>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t('common.loading')}
          </div>
        ) : (
          <>
            <BriefQuestionsEditor questions={questions} onChange={setQuestions} />

            <div className="flex items-center justify-between gap-2 pt-3 border-t flex-wrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={resetting || saving}
                className="text-xs gap-1.5"
              >
                {resetting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                {t('briefEditor.resetToDefaults')}
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={saving || resetting}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold gap-1.5 px-4"
              >
                {saving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                {t('briefEditor.saveGlobalTemplate')}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
