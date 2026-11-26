'use client';

import { useState } from 'react';
import { BriefQuestionItem, BriefQuestionType } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Plus,
  Check,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { generateCustomQuestionId, getLocalizedQuestionLabel } from './briefHelpers';

interface BriefQuestionsEditorProps {
  questions: BriefQuestionItem[];
  onChange: (updated: BriefQuestionItem[]) => void;
  compact?: boolean;
}

interface QuestionDraft {
  label_en: string;
  label_ar: string;
  placeholder_en: string;
  placeholder_ar: string;
  helper_text_en: string;
  helper_text_ar: string;
  type: BriefQuestionType;
  optionsText: string;
  required: boolean;
}

const EMPTY_DRAFT: QuestionDraft = {
  label_en: '',
  label_ar: '',
  placeholder_en: '',
  placeholder_ar: '',
  helper_text_en: '',
  helper_text_ar: '',
  type: 'textarea',
  optionsText: '',
  required: false,
};

function draftFromQuestion(q: BriefQuestionItem): QuestionDraft {
  return {
    label_en: q.label_en || '',
    label_ar: q.label_ar || '',
    placeholder_en: q.placeholder_en || '',
    placeholder_ar: q.placeholder_ar || '',
    helper_text_en: q.helper_text_en || '',
    helper_text_ar: q.helper_text_ar || '',
    type: q.type || 'textarea',
    optionsText: Array.isArray(q.options) ? q.options.join(', ') : '',
    required: Boolean(q.required),
  };
}

function parseOptions(optionsText: string): string[] | undefined {
  const list = Array.from(
    new Set(
      optionsText
        .split(/[\n,،]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  return list.length > 0 ? list : undefined;
}

function normalizeSortOrder(list: BriefQuestionItem[]): BriefQuestionItem[] {
  return list.map((q, idx) => ({ ...q, sort_order: idx }));
}

export default function BriefQuestionsEditor({
  questions,
  onChange,
  compact = false,
}: BriefQuestionsEditorProps) {
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<QuestionDraft>(EMPTY_DRAFT);
  const [addingNew, setAddingNew] = useState(false);
  const [newDraft, setNewDraft] = useState<QuestionDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState('');

  const typeLabel = (type: BriefQuestionType) => {
    switch (type) {
      case 'text':
        return t('briefEditor.typeText');
      case 'textarea':
        return t('briefEditor.typeTextarea');
      case 'select':
        return t('briefEditor.typeSelect');
      case 'age_gender_pair':
        return t('briefEditor.typeAgeGender');
      default:
        return type;
    }
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= questions.length) return;
    const copy = [...questions];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    onChange(normalizeSortOrder(copy));
  };

  const handleToggleActive = (id: string) => {
    const updated = questions.map((q) =>
      q.id === id ? { ...q, is_active: q.is_active === false } : q
    );
    onChange(normalizeSortOrder(updated));
  };

  const handleDelete = (id: string) => {
    if (questions.length <= 1) {
      setFormError(t('briefEditor.atLeastOneError'));
      return;
    }
    setFormError('');
    const updated = questions.filter((q) => q.id !== id);
    onChange(normalizeSortOrder(updated));
    if (editingId === id) {
      setEditingId(null);
    }
  };

  const startEdit = (q: BriefQuestionItem) => {
    setFormError('');
    setAddingNew(false);
    setEditingId(q.id);
    setEditDraft(draftFromQuestion(q));
  };

  const saveEdit = (id: string) => {
    const labelEn = editDraft.label_en.trim();
    const labelAr = editDraft.label_ar.trim();
    if (!labelEn || !labelAr) {
      setFormError(t('briefEditor.bothLabelsRequired'));
      return;
    }
    const opts = editDraft.type === 'select' ? parseOptions(editDraft.optionsText) : undefined;
    if (editDraft.type === 'select' && (!opts || opts.length === 0)) {
      setFormError(t('briefEditor.optionsRequired'));
      return;
    }

    setFormError('');
    const updated = questions.map((q) => {
      if (q.id !== id) return q;
      const next: BriefQuestionItem = {
        ...q,
        label_en: labelEn,
        label_ar: labelAr,
        type: editDraft.type,
        required: editDraft.required,
      };
      if (editDraft.placeholder_en.trim()) {
        next.placeholder_en = editDraft.placeholder_en.trim();
      } else {
        delete next.placeholder_en;
      }
      if (editDraft.placeholder_ar.trim()) {
        next.placeholder_ar = editDraft.placeholder_ar.trim();
      } else {
        delete next.placeholder_ar;
      }
      if (editDraft.helper_text_en.trim()) {
        next.helper_text_en = editDraft.helper_text_en.trim();
      } else {
        delete next.helper_text_en;
      }
      if (editDraft.helper_text_ar.trim()) {
        next.helper_text_ar = editDraft.helper_text_ar.trim();
      } else {
        delete next.helper_text_ar;
      }
      if (opts) {
        next.options = opts;
      } else {
        delete next.options;
      }
      return next;
    });

    onChange(normalizeSortOrder(updated));
    setEditingId(null);
  };

  const saveNewQuestion = () => {
    const labelEn = newDraft.label_en.trim();
    const labelAr = newDraft.label_ar.trim();
    if (!labelEn || !labelAr) {
      setFormError(t('briefEditor.bothLabelsRequired'));
      return;
    }
    const opts = newDraft.type === 'select' ? parseOptions(newDraft.optionsText) : undefined;
    if (newDraft.type === 'select' && (!opts || opts.length === 0)) {
      setFormError(t('briefEditor.optionsRequired'));
      return;
    }

    setFormError('');
    const id = generateCustomQuestionId();
    const newItem: BriefQuestionItem = {
      id,
      label_en: labelEn,
      label_ar: labelAr,
      type: newDraft.type,
      required: newDraft.required,
      is_active: true,
      is_system: false,
      sort_order: questions.length,
      ...(newDraft.placeholder_en.trim() ? { placeholder_en: newDraft.placeholder_en.trim() } : {}),
      ...(newDraft.placeholder_ar.trim() ? { placeholder_ar: newDraft.placeholder_ar.trim() } : {}),
      ...(newDraft.helper_text_en.trim() ? { helper_text_en: newDraft.helper_text_en.trim() } : {}),
      ...(newDraft.helper_text_ar.trim() ? { helper_text_ar: newDraft.helper_text_ar.trim() } : {}),
      ...(opts ? { options: opts } : {}),
    };

    onChange(normalizeSortOrder([...questions, newItem]));
    setNewDraft(EMPTY_DRAFT);
    setAddingNew(false);
  };

  const renderDraftForm = (
    draft: QuestionDraft,
    setDraft: React.Dispatch<React.SetStateAction<QuestionDraft>>,
    onSave: () => void,
    onCancel: () => void,
    saveLabel: string
  ) => (
    <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3 text-start">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            {t('briefEditor.questionEn')} *
          </Label>
          <Input
            dir="ltr"
            value={draft.label_en}
            onChange={(e) => setDraft((prev) => ({ ...prev, label_en: e.target.value }))}
            placeholder="e.g. Monthly Ad Budget"
            className="h-8 text-xs bg-white dark:bg-slate-900"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            {t('briefEditor.questionAr')} *
          </Label>
          <Input
            dir="rtl"
            value={draft.label_ar}
            onChange={(e) => setDraft((prev) => ({ ...prev, label_ar: e.target.value }))}
            placeholder="مثال: ميزانية الإعلانات الشهرية"
            className="h-8 text-xs bg-white dark:bg-slate-900"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-muted-foreground">
            {t('briefEditor.placeholderEn')}
          </Label>
          <Input
            dir="ltr"
            value={draft.placeholder_en}
            onChange={(e) => setDraft((prev) => ({ ...prev, placeholder_en: e.target.value }))}
            placeholder="Optional hint in English..."
            className="h-8 text-xs bg-white dark:bg-slate-900"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-muted-foreground">
            {t('briefEditor.placeholderAr')}
          </Label>
          <Input
            dir="rtl"
            value={draft.placeholder_ar}
            onChange={(e) => setDraft((prev) => ({ ...prev, placeholder_ar: e.target.value }))}
            placeholder="تلميح اختياري بالعربية..."
            className="h-8 text-xs bg-white dark:bg-slate-900"
          />
        </div>
      </div>

      {!compact && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-[11px] font-medium text-muted-foreground">
              {t('briefEditor.helperEn')}
            </Label>
            <Input
              dir="ltr"
              value={draft.helper_text_en}
              onChange={(e) => setDraft((prev) => ({ ...prev, helper_text_en: e.target.value }))}
              placeholder="Interviewer guidance note (EN)..."
              className="h-8 text-xs bg-white dark:bg-slate-900"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-medium text-muted-foreground">
              {t('briefEditor.helperAr')}
            </Label>
            <Input
              dir="rtl"
              value={draft.helper_text_ar}
              onChange={(e) => setDraft((prev) => ({ ...prev, helper_text_ar: e.target.value }))}
              placeholder="ملاحظة إرشادية للسؤال (عربي)..."
              className="h-8 text-xs bg-white dark:bg-slate-900"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            {t('briefEditor.fieldType')}
          </Label>
          <Select
            value={draft.type}
            onValueChange={(val) =>
              setDraft((prev) => ({ ...prev, type: (val as BriefQuestionType) || 'textarea' }))
            }
          >
            <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-900">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="text">{t('briefEditor.typeText')}</SelectItem>
              <SelectItem value="textarea">{t('briefEditor.typeTextarea')}</SelectItem>
              <SelectItem value="select">{t('briefEditor.typeSelect')}</SelectItem>
              <SelectItem value="age_gender_pair">{t('briefEditor.typeAgeGender')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg border bg-white dark:bg-slate-900 cursor-pointer text-xs font-medium">
          <input
            type="checkbox"
            checked={draft.required}
            onChange={(e) => setDraft((prev) => ({ ...prev, required: e.target.checked }))}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span>{t('briefEditor.requiredField')}</span>
        </label>
      </div>

      {draft.type === 'select' && (
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            {t('briefEditor.optionsLabel')} *
          </Label>
          <Input
            value={draft.optionsText}
            onChange={(e) => setDraft((prev) => ({ ...prev, optionsText: e.target.value }))}
            placeholder={t('briefEditor.optionsPlaceholder')}
            className="h-8 text-xs bg-white dark:bg-slate-900"
          />
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} className="h-7 text-xs">
          <X className="size-3.5 mr-1 rtl:ml-1 rtl:mr-0" />
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onSave}
          className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <Check className="size-3.5 mr-1 rtl:ml-1 rtl:mr-0" />
          {saveLabel}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3 text-start">
      {formError && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
          {formError}
        </div>
      )}

      <div className="space-y-2">
        {questions.map((q, idx) => {
          const isEditing = editingId === q.id;
          const isHidden = q.is_active === false;

          return (
            <div
              key={q.id}
              className={`rounded-xl border p-3 transition-colors ${
                isHidden
                  ? 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 opacity-65'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              {isEditing ? (
                renderDraftForm(
                  editDraft,
                  setEditDraft,
                  () => saveEdit(q.id),
                  () => {
                    setEditingId(null);
                    setFormError('');
                  },
                  t('briefEditor.saveQuestion')
                )
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        #{idx + 1}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {getLocalizedQuestionLabel(q, isAr)}
                      </span>
                      {q.required && (
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-rose-600 border-rose-200">
                          * {t('briefEditor.requiredShort')}
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                        {typeLabel(q.type)}
                      </Badge>
                      {isHidden && (
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-amber-600 border-amber-300">
                          {t('briefEditor.hiddenBadge')}
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                      <span dir="ltr">EN: {q.label_en}</span>
                      <span dir="rtl">AR: {q.label_ar}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      title={t('briefEditor.moveUp')}
                      className="size-7 text-muted-foreground"
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={idx === questions.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      title={t('briefEditor.moveDown')}
                      className="size-7 text-muted-foreground"
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleToggleActive(q.id)}
                      title={isHidden ? t('briefEditor.showQuestion') : t('briefEditor.hideQuestion')}
                      className="size-7 text-muted-foreground"
                    >
                      {isHidden ? <EyeOff className="size-3.5 text-amber-500" /> : <Eye className="size-3.5" />}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => startEdit(q)}
                      title={t('common.edit')}
                      className="size-7 text-indigo-600 dark:text-indigo-400"
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(q.id)}
                      title={t('common.delete')}
                      className="size-7 text-rose-600"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {addingNew ? (
        renderDraftForm(
          newDraft,
          setNewDraft,
          saveNewQuestion,
          () => {
            setAddingNew(false);
            setNewDraft(EMPTY_DRAFT);
            setFormError('');
          },
          t('briefEditor.addQuestionConfirm')
        )
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setEditingId(null);
            setFormError('');
            setAddingNew(true);
          }}
          className="w-full border-dashed border-indigo-300 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 rounded-xl h-9 text-xs font-bold gap-1.5"
        >
          <Plus className="size-4" />
          {t('briefEditor.addQuestionBtn')}
        </Button>
      )}
    </div>
  );
}
