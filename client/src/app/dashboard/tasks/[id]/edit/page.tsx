'use client';

import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { tasksApi, usersApi, closedClientsApi, attachmentsApi } from '@/lib/api';
import { User, Client, Attachment } from '@/types';
import { parseCairoDateTimeToISO, getCairoTodayString, getCairoDateString, getCairoDatetimeLocalString } from '@/lib/dateUtils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { ArrowLeft, Loader2, Save, Plus, X, Paperclip, FileImage, FileText, FileVideo, Trash2, Link2, Upload, ExternalLink } from 'lucide-react';

import { useFormDraft } from '@/lib/useFormDraft';

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function formatDatetimeLocal(isoStr?: string): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

const INITIAL_EDIT_FORM = {
  title: '',
  description: '',
  priority: 'medium',
  due_date: '',
  drive_link: '',
  content_type: '',
  content_description: '',
  client_id: '',
  is_deliverable: false,
  deliverable_type: 'post' as 'post' | 'reel' | 'story' | 'photo',
  deliverable_month: (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  })(),
};

export default function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [members, setMembers] = useState<User[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existingAttachments, setExistingAttachments] = useState<Attachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState('');

  const { formState: form, setFormState: setForm, clearDraft, resetForm, hasDraft } = useFormDraft(`task_edit_${id}`, INITIAL_EDIT_FORM);

  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [linkInputs, setLinkInputs] = useState<string[]>(['']);
  const [taskCreatedAt, setTaskCreatedAt] = useState<string>('');

  useEffect(() => {
    if (!user) return;

    Promise.all([
      tasksApi.get(id),
      usersApi.list(),
      closedClientsApi.list(),
    ]).then(([taskData, usersData, clientsData]) => {
      const tData = taskData.task;
      if (tData.created_at) setTaskCreatedAt(tData.created_at);
      const myA = tData.task_assignees?.find((a: any) => a.user_id === user?.id);

      const isOwnerRole = user?.role === 'owner';
      const isOtherAdminRole = user?.role === 'team_leader' || user?.role === 'moderation' || user?.role === 'account_manager';
      const isCreator = tData.creator_id === user?.id;
      const hasInternAssignee = tData.task_assignees?.some((a: any) => a.user?.role === 'content_creator_intern');
      const isAssigned = !!myA;
      const canManageByFeature = Boolean(user?.features?.['tasks.action.manage']);

      const canEditTask = isOwnerRole || isOtherAdminRole || canManageByFeature || ((isCreator || (user?.role === 'content_creator' && hasInternAssignee)) && !isAssigned);

      if (!canEditTask) {
        router.replace(`/dashboard/tasks/${id}`);
        return;
      }

      setForm({
        title: tData.title,
        description: tData.description || '',
        priority: tData.priority,
        due_date: tData.due_date ? formatDatetimeLocal(tData.due_date) : '',
        drive_link: tData.drive_link || '',
        content_type: tData.content_type || '',
        content_description: tData.content_description || '',
        client_id: tData.client_id || '',
        is_deliverable: tData.is_deliverable || false,
        deliverable_type: tData.deliverable_type || 'post',
        deliverable_month: tData.deliverable_month ? tData.deliverable_month.substring(0, 7) : (() => {
          const now = new Date();
          return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        })(),
      });

      const rawDriveLinks = tData.drive_link ? tData.drive_link.split(/[\n,\s]+/).map(l => l.trim()).filter(l => l.length > 0) : [];
      setLinkInputs(rawDriveLinks.length > 0 ? rawDriveLinks : ['']);

      // Load existing assignees from task_assignees
      const existingIds = (tData.task_assignees || []).map(a => a.user_id);
      setAssigneeIds(existingIds);

      let userList = (usersData.users || []).filter((u: any) => u.role !== 'client');
      if (user?.role === 'content_creator') {
        userList = userList.filter((u: any) => u.role === 'content_creator_intern');
      }
      setMembers(userList);
      setClients(clientsData.clients);
      setExistingAttachments(tData.attachments || []);
    }).catch(() => router.replace('/dashboard/tasks'))
      .finally(() => setLoading(false));
  }, [id, user, router]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const removeAssignee = (uid: string) => {
    setAssigneeIds(prev => prev.filter(i => i !== uid));
  };

  const unassignedMembers = members.filter(m => !assigneeIds.includes(m.id));

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const newFiles = Array.from(e.target.files).filter(f => {
      if (f.size > 20 * 1024 * 1024) {
        setError(`File "${f.name}" exceeds 20MB limit`);
        return false;
      }
      return true;
    });
    setPendingFiles(prev => [...prev, ...newFiles]);
    e.target.value = '';
  };

  const removeFile = (index: number) => {
    setPendingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!confirm(t('taskDetail.deleteAttachmentConfirm'))) return;
    try {
      await attachmentsApi.delete(id, attachmentId);
      setExistingAttachments(prev => prev.filter(a => a.id !== attachmentId));
    } catch (err) {
      console.error('Failed to delete attachment:', err);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (form.due_date) {
      const creationDateStr = taskCreatedAt ? getCairoDateString(taskCreatedAt) : getCairoTodayString();
      const dueDateStr = getCairoDateString(form.due_date);
      if (dueDateStr < creationDateStr) {
        setError(locale === 'ar' ? 'تاريخ التسليم لا يمكن أن يكون قبل تاريخ الإنشاء' : 'Due date cannot be earlier than task creation date');
        return;
      }
    }

    setSaving(true);

    try {
      const validLinks = linkInputs.map(l => l.trim()).filter(l => l.length > 0);

      await tasksApi.update(id, {
        title: form.title,
        description: form.description || undefined,
        priority: form.priority as 'low' | 'medium' | 'high' | 'urgent',
        due_date: form.due_date ? parseCairoDateTimeToISO(form.due_date) : undefined,
        drive_link: validLinks.length > 0 ? validLinks.join('\n') : undefined,
        client_id: form.client_id || undefined,
        is_deliverable: form.is_deliverable,
        deliverable_type: form.is_deliverable ? form.deliverable_type : undefined,
        deliverable_month: form.is_deliverable ? `${form.deliverable_month}-01` : undefined,
        assignee_ids: assigneeIds,
      });

      // Upload pending files
      if (pendingFiles.length > 0) {
        setUploadProgress(t('createTask.uploadingFiles'));
        for (const file of pendingFiles) {
          try {
            await attachmentsApi.upload(id, file);
          } catch (uploadErr) {
            console.error('Failed to upload file:', file.name, uploadErr);
          }
        }
      }

      clearDraft();
      router.push(`/dashboard/tasks/${id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('editTask.savingFailed') || 'Failed to save task');
    } finally {
      setSaving(false);
      setUploadProgress('');
    }
  };

  if (loading) return <div className="loading-spinner"><div className="spinner" /></div>;

  const priorityOptions = [
    { value: 'low', label: t('priority.low'), dot: 'bg-emerald-500', active: 'border-emerald-300 bg-emerald-50/70 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' },
    { value: 'medium', label: t('priority.medium'), dot: 'bg-amber-500', active: 'border-amber-300 bg-amber-50/70 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300' },
    { value: 'high', label: t('priority.high'), dot: 'bg-orange-500', active: 'border-orange-300 bg-orange-50/70 text-orange-700 dark:border-orange-700 dark:bg-orange-950/40 dark:text-orange-300' },
    { value: 'urgent', label: t('priority.urgent'), dot: 'bg-rose-500', active: 'border-rose-300 bg-rose-50/70 text-rose-700 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300' },
  ];

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-header-title">{t('editTask.title')}</h1>
          <p className="page-header-subtitle">{t('editTask.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => router.back()}>
          <ArrowLeft className="size-4 rtl:rotate-180" />
          {t('common.back')}
        </Button>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {error && (
          <div className="lg:col-span-12 bg-destructive/10 border border-destructive/30 text-destructive text-sm px-4 py-2.5 rounded-[10px]">
            {error}
          </div>
        )}

        {/* Left Column: Task Brief, Links & File Attachments */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col gap-5 text-start">
              <div>
                <h2 className="text-[15px] font-semibold text-foreground">
                  {locale === 'ar' ? 'ملخص المهمة' : 'Task Brief'}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('editTask.subtitle')}
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="title">{t('createTask.taskTitle')} <span className="text-rose-500">*</span></Label>
                <Input id="title" name="title" value={form.title} onChange={handleChange} required className="h-10 rounded-[10px]" />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="description">{t('createTask.description')}</Label>
                <Textarea id="description" name="description" value={form.description} onChange={handleChange} rows={5} className="rounded-[10px] leading-relaxed" />
              </div>

              {/* Resource & Drive Links */}
              <div className="border-t border-border pt-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                    <Link2 className="size-4 text-[#1D61E7]" />
                    {t('createTask.driveLink') || 'Resource & Drive Links'}
                  </Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1 text-[#1D61E7] border-[#1D61E7]/30 hover:bg-[#1D61E7]/5"
                    onClick={() => setLinkInputs(prev => [...prev, ''])}
                  >
                    <Plus className="size-3.5" /> {locale === 'ar' ? 'إضافة رابط آخر' : 'Add Another Link'}
                  </Button>
                </div>
                <div className="space-y-2">
                  {linkInputs.map((link, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Link2 className="size-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          type="url"
                          placeholder="https://drive.google.com/..."
                          value={link}
                          onChange={e => {
                            const val = e.target.value;
                            setLinkInputs(prev => prev.map((l, i) => i === idx ? val : l));
                          }}
                          className="text-xs h-9 ps-8 rounded-[10px]"
                        />
                      </div>
                      {linkInputs.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20 shrink-0"
                          onClick={() => setLinkInputs(prev => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* File Attachments */}
              <div className="border-t border-border pt-4 flex flex-col gap-3">
                <div>
                  <h4 className="text-sm font-semibold flex items-center gap-1.5">
                    <Paperclip className="size-4 text-[#1D61E7]" />
                    {t('createTask.attachFiles')}
                  </h4>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('createTask.attachFilesDesc')}</p>
                </div>

                {/* Existing Attachments */}
                {existingAttachments.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-semibold">{t('taskDetail.existingAttachments')}</span>
                      <span className="tabular-nums">{existingAttachments.length}</span>
                    </div>
                    {existingAttachments.map(att => (
                      <div key={att.id} className="flex items-center gap-3 bg-muted/40 rounded-[10px] px-3 py-2 border border-border">
                        <div className="size-8 rounded-lg bg-background border border-border flex items-center justify-center shrink-0">
                          {att.mimetype?.startsWith('image/') ? (
                            <FileImage className="size-4 text-[#1D61E7]" />
                          ) : (
                            <FileText className="size-4 text-rose-500" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold truncate">{att.filename}</div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">{formatFileSize(att.size)}</div>
                        </div>
                        {att.public_url && (
                          <a
                            href={att.public_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#1D61E7] hover:underline font-medium shrink-0"
                          >
                            {t('taskDetail.openFile')}
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteAttachment(att.id)}
                          className="text-muted-foreground hover:text-destructive transition-colors shrink-0 p-1"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* New File Upload Dropzone */}
                <label
                  htmlFor="file-upload-edit"
                  className="flex flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border hover:border-[#1D61E7] hover:bg-[#1D61E7]/[0.03] transition-all cursor-pointer px-4 py-6"
                >
                  <div className="size-9 rounded-[10px] bg-muted border border-border flex items-center justify-center">
                    <Upload className="size-4 text-muted-foreground" />
                  </div>
                  <span className="text-xs font-semibold text-foreground">{t('createTask.browseFiles')}</span>
                  <span className="text-[11px] text-muted-foreground">PNG, JPG, Videos (MP4, MOV...), PDF — max 250MB</span>
                  <input
                    id="file-upload-edit"
                    type="file"
                    accept="image/*,video/*,.pdf,.doc,.docx,.mp4,.mov,.webm,.mkv,.avi,.3gp"
                    multiple
                    className="hidden"
                    onChange={handleFileSelect}
                  />
                </label>

                {pendingFiles.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">{t('taskDetail.newFiles')} ({pendingFiles.length})</span>
                    {pendingFiles.map((file, i) => {
                      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|3gp)$/i.test(file.name);
                      return (
                        <div key={`${file.name}-${i}`} className="flex items-center gap-3 bg-[#1D61E7]/[0.03] rounded-[10px] px-3 py-2 border border-dashed border-[#1D61E7]/30">
                          {isVideo ? (
                            <FileVideo className="size-4 text-purple-600 shrink-0" />
                          ) : file.type.startsWith('image/') ? (
                            <FileImage className="size-4 text-[#1D61E7] shrink-0" />
                          ) : (
                            <FileText className="size-4 text-rose-500 shrink-0" />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium truncate">{file.name}</div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">{formatFileSize(file.size)}</div>
                          </div>
                          <Badge variant="outline" className="text-[10px] border-[#1D61E7]/30 text-[#1D61E7] bg-[#1D61E7]/10">
                            {locale === 'ar' ? 'معلق' : 'Pending'}
                          </Badge>
                          <button type="button" onClick={() => removeFile(i)} className="text-muted-foreground hover:text-destructive transition-colors shrink-0">
                            <X className="size-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Schedule, Client, Deliverables & Assignees */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col gap-4 text-start">
              <div className="flex flex-col gap-2">
                <Label>{t('createTask.priority')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  {priorityOptions.map(opt => {
                    const selected = form.priority === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectChange('priority', opt.value)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-[10px] border text-xs font-medium transition-all ${
                          selected
                            ? opt.active
                            : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                        }`}
                      >
                        <span className={`size-2 rounded-full shrink-0 ${opt.dot}`} />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="due_date">{t('createTask.dueDate')}</Label>
                <Input
                  id="due_date"
                  name="due_date"
                  type="datetime-local"
                  min={taskCreatedAt ? getCairoDatetimeLocalString(taskCreatedAt) : getCairoDatetimeLocalString()}
                  value={form.due_date}
                  onChange={handleChange}
                  className="w-full text-xs h-10 px-3 rounded-[10px]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="client_id">{t('tasks.client')} <span className="text-rose-500">*</span></Label>
                <Select value={form.client_id} onValueChange={v => handleSelectChange('client_id', v || '')}>
                  <SelectTrigger id="client_id" className="h-10 rounded-[10px]">
                    <SelectValue placeholder={t('tasks.selectClient')} />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} {c.company ? `(${c.company})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Monthly Deliverables Config */}
          {form.client_id && (
            <Card className="border-[#1D61E7]/20 bg-[#1D61E7]/[0.03] dark:bg-[#1D61E7]/10">
              <CardContent className="p-5 flex flex-col gap-4 text-start">
                <label htmlFor="is_deliverable" className="flex items-start gap-3 cursor-pointer">
                  <input
                    id="is_deliverable"
                    name="is_deliverable"
                    type="checkbox"
                    checked={form.is_deliverable}
                    onChange={e => setForm(prev => ({ ...prev, is_deliverable: e.target.checked }))}
                    className="size-4 mt-0.5 rounded border-border text-[#1D61E7] focus:ring-[#1D61E7]"
                  />
                  <div>
                    <div className="font-semibold text-sm text-foreground">{t('tasks.isDeliverable')}</div>
                    <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                      {t('tasks.isDeliverableDesc')}
                    </p>
                  </div>
                </label>

                {form.is_deliverable && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="deliverable_type" className="text-xs">{t('tasks.deliverableType')}</Label>
                      <Select
                        value={form.deliverable_type}
                        onValueChange={v => handleSelectChange('deliverable_type', v || 'post')}
                      >
                        <SelectTrigger id="deliverable_type" className="h-9 rounded-[10px] bg-card">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="post">{t('closedClients.plan.post')}</SelectItem>
                          <SelectItem value="reel">{t('closedClients.plan.reel')}</SelectItem>
                          <SelectItem value="story">{t('closedClients.plan.story')}</SelectItem>
                          <SelectItem value="photo">{t('closedClients.plan.photo')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="deliverable_month" className="text-xs">{t('tasks.deliverableMonth')}</Label>
                      <Input
                        id="deliverable_month"
                        name="deliverable_month"
                        type="month"
                        value={form.deliverable_month}
                        onChange={handleChange}
                        className="h-9 rounded-[10px] bg-card"
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Multi-Assignee Picker */}
          <Card>
            <CardContent className="p-5 sm:p-6 flex flex-col gap-3 text-start">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">{t('createTask.assignTo')}</Label>
                <span className="text-xs text-muted-foreground tabular-nums">{assigneeIds.length}</span>
              </div>

              {assigneeIds.length > 0 && (
                <div className="flex flex-col gap-2">
                  {assigneeIds.map(uid => {
                    const m = members.find(u => u.id === uid);
                    if (!m) return null;
                    return (
                      <div
                        key={uid}
                        className="flex items-center justify-between gap-2.5 rounded-[10px] border border-border bg-muted/40 px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="size-7 rounded-full bg-[#1D61E7] flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                            {getInitials(m.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate text-foreground">{m.name}</div>
                            <div className="text-[11px] text-muted-foreground truncate">{t('role.' + m.role) || m.role}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAssignee(uid)}
                          className="text-muted-foreground hover:text-destructive transition-colors p-1 shrink-0"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <Select
                value=""
                onValueChange={val => {
                  if (val && !assigneeIds.includes(val)) {
                    setAssigneeIds(prev => [...prev, val]);
                  }
                }}
              >
                <SelectTrigger className="h-10 rounded-[10px]">
                  <SelectValue placeholder={t('createTask.selectMember')} />
                </SelectTrigger>
                <SelectContent>
                  {unassignedMembers.map(m => (
                    <SelectItem key={m.id} value={m.id}>{m.name} ({t('role.' + m.role) || m.role})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>
        </div>

        {/* Bottom Action Bar */}
        <Card className="lg:col-span-12">
          <CardContent className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
            <Button type="button" variant="outline" onClick={() => router.back()}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <><Loader2 className="size-4 animate-spin" /> {uploadProgress || t('editTask.saving')}</>
              ) : (
                <><Save className="size-4" /> {t('editTask.saveChanges')}</>
              )}
            </Button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
