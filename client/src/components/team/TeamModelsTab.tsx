'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { modelsApi } from '@/lib/api';
import type { TeamModel } from '@/types';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Camera,
  Check,
  Copy,
  Edit,
  Images,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface TeamModelsTabProps {
  canManage: boolean;
  createSignal: number;
}

interface QueuedPhoto {
  file: File;
  previewUrl: string;
}

function getInitials(nameStr: string): string {
  return nameStr
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';
}

function buildWhatsAppHref(rawPhone: string): string | null {
  const cleaned = rawPhone.replace(/[^\d+]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    return digits ? `https://wa.me/${digits}` : null;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('01') && digits.length === 11) {
    return `https://wa.me/20${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}`;
}

export default function TeamModelsTab({ canManage, createSignal }: TeamModelsTabProps) {
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';

  const [models, setModels] = useState<TeamModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add / Edit Modal State
  const [formOpen, setFormOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<TeamModel | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [photoBusyId, setPhotoBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Gallery Detail Modal State
  const [viewModel, setViewModel] = useState<TeamModel | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  useEffect(() => {
    let active = true;
    modelsApi
      .list()
      .then((res) => {
        if (!active) return;
        setModels(res.models || []);
        setWarning(res.warning || null);
      })
      .catch((err) => {
        if (active) console.error('Failed to load models:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const clearQueuedPhotos = useCallback((items: QueuedPhoto[]) => {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }, []);

  const queuedRef = useRef<QueuedPhoto[]>([]);
  useEffect(() => {
    queuedRef.current = queuedPhotos;
  }, [queuedPhotos]);
  useEffect(() => {
    return () => {
      clearQueuedPhotos(queuedRef.current);
    };
  }, [clearQueuedPhotos]);

  const openCreateModal = useCallback(() => {
    setEditingModel(null);
    setName('');
    setPhone('');
    setNotes('');
    clearQueuedPhotos(queuedRef.current);
    setQueuedPhotos([]);
    setFormError('');
    setFormOpen(true);
  }, [clearQueuedPhotos]);

  const prevSignalRef = useRef(createSignal);
  useEffect(() => {
    if (createSignal > prevSignalRef.current) {
      prevSignalRef.current = createSignal;
      openCreateModal();
    }
  }, [createSignal, openCreateModal]);

  const openEditModal = (model: TeamModel) => {
    setEditingModel(model);
    setName(model.name);
    setPhone(model.phone);
    setNotes(model.notes || '');
    clearQueuedPhotos(queuedRef.current);
    setQueuedPhotos([]);
    setFormError('');
    setFormOpen(true);
  };

  const closeFormModal = () => {
    clearQueuedPhotos(queuedRef.current);
    setQueuedPhotos([]);
    setFormOpen(false);
    setEditingModel(null);
    setFormError('');
  };

  const handleQueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: QueuedPhoto[] = [];
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      added.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    if (added.length > 0) {
      setQueuedPhotos((prev) => [...prev, ...added].slice(0, 10));
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeQueuedPhoto = (idx: number) => {
    setQueuedPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const syncUpdatedModel = (updated: TeamModel) => {
    setModels((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    if (editingModel?.id === updated.id) setEditingModel(updated);
    if (viewModel?.id === updated.id) setViewModel(updated);
  };

  const handleSaveModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName || !cleanPhone) {
      setFormError(t('team.modelMissingFields'));
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      let savedModel: TeamModel;
      if (editingModel) {
        const res = await modelsApi.update(editingModel.id, {
          name: cleanName,
          phone: cleanPhone,
          notes: notes.trim() || null,
        });
        savedModel = res.model;
      } else {
        const res = await modelsApi.create({
          name: cleanName,
          phone: cleanPhone,
          notes: notes.trim() || null,
        });
        savedModel = res.model;
      }

      if (queuedPhotos.length > 0) {
        const upRes = await modelsApi.uploadPhotos(
          savedModel.id,
          queuedPhotos.map((q) => q.file)
        );
        savedModel = upRes.model;
      }

      if (editingModel) {
        syncUpdatedModel(savedModel);
      } else {
        setModels((prev) => [savedModel, ...prev]);
      }
      closeFormModal();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save model');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteModel = async (model: TeamModel) => {
    if (!confirm(t('team.deleteModelConfirm', { name: model.name }))) return;
    try {
      await modelsApi.delete(model.id);
      setModels((prev) => prev.filter((m) => m.id !== model.id));
      if (viewModel?.id === model.id) setViewModel(null);
      if (editingModel?.id === model.id) closeFormModal();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete model');
    }
  };

  const handleSetPrimaryPhoto = async (modelId: string, photoId: string) => {
    setPhotoBusyId(photoId);
    try {
      const res = await modelsApi.setPrimaryPhoto(modelId, photoId);
      syncUpdatedModel(res.model);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to set cover photo');
    } finally {
      setPhotoBusyId(null);
    }
  };

  const handleDeleteSavedPhoto = async (modelId: string, photoId: string) => {
    setPhotoBusyId(photoId);
    try {
      const res = await modelsApi.deletePhoto(modelId, photoId);
      syncUpdatedModel(res.model);
      setActivePhotoIndex(0);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to delete photo');
    } finally {
      setPhotoBusyId(null);
    }
  };

  const handleCopyPhone = async (modelId: string, phoneVal: string) => {
    try {
      await navigator.clipboard.writeText(phoneVal);
      setCopiedId(modelId);
      setTimeout(() => {
        setCopiedId((cur) => (cur === modelId ? null : cur));
      }, 1500);
    } catch {
      /* ignore clipboard refusal */
    }
  };

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        (m.notes || '').toLowerCase().includes(q)
    );
  }, [models, searchQuery]);

  const openGalleryModal = (model: TeamModel) => {
    setViewModel(model);
    setActivePhotoIndex(0);
  };

  return (
    <div className="space-y-6">
      {warning && (
        <div className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          {warning}
        </div>
      )}

      {/* Search & Count Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-4 border border-border rounded-[14px] bg-card">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={t('team.searchModelsPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ps-9 w-full max-w-md rounded-[10px]"
          />
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-3">
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('team.showingModelsOf', {
              shown: filteredModels.length,
              total: models.length,
            })}
          </span>
          {canManage && (
            <Button type="button" size="sm" onClick={openCreateModal} className="gap-1.5 sm:hidden">
              <Plus className="size-4" />
              {t('team.addModel')}
            </Button>
          )}
        </div>
      </div>

      {/* Models Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[...Array(3)].map((_, i) => (
            <Card key={i} className="overflow-hidden animate-pulse">
              <div className="h-52 bg-muted" />
              <CardContent className="p-4 space-y-3">
                <div className="h-4 bg-muted rounded w-1/2" />
                <div className="h-3 bg-muted rounded w-1/3" />
                <div className="h-3 bg-muted rounded w-2/3" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredModels.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredModels.map((model) => {
            const cover = model.cover_photo_url || model.photos[0]?.public_url || null;
            const photoCount = model.photos.length;
            const waHref = buildWhatsAppHref(model.phone);
            const telDigits = model.phone.replace(/[^\d+]/g, '');

            return (
              <Card
                key={model.id}
                className="overflow-hidden flex flex-col hover:shadow-md transition-all duration-200 p-0 gap-0"
              >
                {/* Photo Cover */}
                <button
                  type="button"
                  onClick={() => openGalleryModal(model)}
                  className="relative h-56 w-full bg-muted/60 overflow-hidden group text-start cursor-pointer border-b border-border"
                >
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cover}
                      alt={model.name}
                      className="size-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  ) : (
                    <div className="size-full flex flex-col items-center justify-center gap-2 bg-muted/40 text-muted-foreground">
                      <div className="size-16 rounded-full bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center font-bold text-xl">
                        {getInitials(model.name)}
                      </div>
                      <span className="text-[11px] font-medium">
                        {isAr ? 'لا توجد صور مضافة' : 'No photos uploaded'}
                      </span>
                    </div>
                  )}

                  <div className="absolute bottom-2.5 end-2.5 inline-flex items-center gap-1 rounded-full bg-[#0F172A]/80 text-white px-2.5 py-1 text-[11px] font-semibold backdrop-blur-xs">
                    <Camera className="size-3 text-[#FFD200]" />
                    <span className="tabular-nums">{photoCount}</span>
                  </div>
                </button>

                <CardContent className="p-4 flex-1 flex flex-col gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => openGalleryModal(model)}
                      className="font-semibold text-base text-foreground hover:text-[#1D61E7] transition-colors text-start cursor-pointer line-clamp-1"
                    >
                      {model.name}
                    </button>

                    {/* Phone & Quick Contact */}
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground min-w-0">
                        <Phone className="size-3.5 text-[#1D61E7] shrink-0" />
                        <bdi dir="ltr" className="truncate tabular-nums">
                          {model.phone}
                        </bdi>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyPhone(model.id, model.phone)}
                          title={copiedId === model.id ? t('team.copiedPhone') : t('team.copyPhone')}
                          className="size-7 rounded-md border border-border bg-background hover:bg-muted inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        >
                          {copiedId === model.id ? (
                            <Check className="size-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </button>
                        {telDigits && (
                          <a
                            href={`tel:${telDigits}`}
                            title={t('team.callModel')}
                            className="size-7 rounded-md border border-border bg-background hover:bg-muted inline-flex items-center justify-center text-muted-foreground hover:text-[#1D61E7] transition-colors"
                          >
                            <Phone className="size-3.5" />
                          </a>
                        )}
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t('team.whatsappModel')}
                            className="size-7 rounded-md border border-border bg-background hover:bg-emerald-500/10 inline-flex items-center justify-center text-muted-foreground hover:text-emerald-600 transition-colors"
                          >
                            <MessageCircle className="size-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {model.notes && (
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {model.notes}
                    </p>
                  )}

                  <div className="mt-auto pt-3 border-t border-border flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openGalleryModal(model)}
                      className="h-8 text-xs gap-1.5 font-semibold"
                    >
                      <Images className="size-3.5" />
                      {t('team.viewPhotos')}
                    </Button>

                    {canManage && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditModal(model)}
                          className="h-8 text-xs gap-1"
                        >
                          <Edit className="size-3" />
                          {t('common.edit')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => void handleDeleteModel(model)}
                          className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title={t('common.delete')}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-state-icon">📸</div>
          <div className="empty-state-title">{t('team.noModels')}</div>
          <div className="empty-state-desc">{t('team.noModelsDesc')}</div>
          {canManage && (
            <Button type="button" onClick={openCreateModal} className="mt-4 gap-1.5">
              <Plus className="size-4" />
              {t('team.addModel')}
            </Button>
          )}
        </div>
      )}

      {/* ADD / EDIT MODEL MODAL */}
      <Modal
        isOpen={formOpen}
        onClose={closeFormModal}
        title={editingModel ? t('team.editModel') : t('team.addModel')}
        maxWidth={600}
      >
        <form onSubmit={handleSaveModel} className="flex flex-col gap-4">
          {formError && (
            <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs px-3 py-2 rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="model-name">{t('team.modelName')}</Label>
              <Input
                id="model-name"
                type="text"
                placeholder={t('team.modelNamePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5 font-sans">
              <Label htmlFor="model-phone">{t('team.modelPhone')}</Label>
              <Input
                id="model-phone"
                type="tel"
                dir="ltr"
                placeholder={t('team.modelPhonePlaceholder')}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="model-notes">{t('team.optionalNotes')}</Label>
            <Textarea
              id="model-notes"
              rows={3}
              placeholder={t('team.modelNotesPlaceholder')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {/* Existing Saved Photos (Edit Mode) */}
          {editingModel && editingModel.photos.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                {t('team.savedPhotos')} ({editingModel.photos.length})
              </Label>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {editingModel.photos.map((photo) => {
                  const busy = photoBusyId === photo.id;
                  return (
                    <div
                      key={photo.id}
                      className="relative aspect-square rounded-lg overflow-hidden border border-border bg-muted group"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.public_url} alt={editingModel.name} className="size-full object-cover" />

                      {photo.is_primary && (
                        <span className="absolute top-1.5 start-1.5 rounded bg-[#FFD200] text-[#0F172A] px-1.5 py-0.5 text-[9px] font-bold uppercase">
                          {t('team.coverBadge')}
                        </span>
                      )}

                      <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                        {!photo.is_primary ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSetPrimaryPhoto(editingModel.id, photo.id)}
                            title={t('team.setCover')}
                            className="size-6 rounded bg-[#0F172A]/80 text-white hover:text-[#FFD200] inline-flex items-center justify-center cursor-pointer"
                          >
                            {busy ? <Loader2 className="size-3 animate-spin" /> : <Star className="size-3" />}
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteSavedPhoto(editingModel.id, photo.id)}
                          title={t('common.delete')}
                          className="size-6 rounded bg-rose-600/90 text-white hover:bg-rose-700 inline-flex items-center justify-center cursor-pointer"
                        >
                          {busy ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upload New Photos */}
          <div className="space-y-2">
            <Label>{t('team.modelPhotos')}</Label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => handleQueueFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleQueueFiles(e.dataTransfer.files);
              }}
              className="w-full rounded-xl border border-dashed border-border hover:border-[#1D61E7] bg-muted/25 hover:bg-[#1D61E7]/5 py-5 px-4 flex flex-col items-center justify-center gap-1.5 text-center transition-colors cursor-pointer"
            >
              <Upload className="size-5 text-[#1D61E7]" />
              <span className="text-xs font-medium text-foreground">{t('team.uploadPhotos')}</span>
              <span className="text-[11px] text-muted-foreground">PNG, JPG, WEBP (max 15MB each)</span>
            </button>

            {queuedPhotos.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-[#1D61E7]">
                  {t('team.photosSelected')}: {queuedPhotos.length}
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                  {queuedPhotos.map((item, idx) => (
                    <div
                      key={`${item.file.name}-${idx}`}
                      className="relative aspect-square rounded-lg overflow-hidden border border-border bg-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.previewUrl} alt={item.file.name} className="size-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeQueuedPhoto(idx)}
                        className="absolute top-1 end-1 size-5 rounded-full bg-[#0F172A]/80 text-white hover:bg-rose-600 inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-3 justify-end pt-3 border-t border-border mt-1">
            <Button type="button" variant="outline" onClick={closeFormModal}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={submitting} className="gap-1.5">
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {editingModel ? t('common.saveChanges') : t('team.addModel')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODEL GALLERY & CONTACT DETAILS MODAL */}
      <Modal
        isOpen={Boolean(viewModel)}
        onClose={() => setViewModel(null)}
        title={viewModel?.name || ''}
        maxWidth={760}
      >
        {viewModel && (
          <div className="space-y-5">
            {/* Active Photo & Thumbnail Strip */}
            {viewModel.photos.length > 0 ? (
              <div className="space-y-3">
                <div className="relative rounded-xl overflow-hidden border border-border bg-muted/40 flex items-center justify-center max-h-[420px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      viewModel.photos[Math.min(activePhotoIndex, viewModel.photos.length - 1)]?.public_url
                    }
                    alt={viewModel.name}
                    className="w-full max-h-[420px] object-contain"
                  />
                  <Badge className="absolute top-2.5 end-2.5 bg-[#0F172A]/80 text-white border-0 text-[11px] tabular-nums">
                    {Math.min(activePhotoIndex + 1, viewModel.photos.length)} / {viewModel.photos.length}
                  </Badge>
                </div>

                {viewModel.photos.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {viewModel.photos.map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => setActivePhotoIndex(idx)}
                        className={`size-16 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                          idx === activePhotoIndex
                            ? 'border-[#1D61E7] ring-2 ring-[#1D61E7]/25'
                            : 'border-border opacity-75 hover:opacity-100'
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.public_url} alt="" className="size-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-10 rounded-xl border border-dashed border-border bg-muted/20 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Camera className="size-8 opacity-40" />
                <span className="text-xs">{isAr ? 'لا توجد صور مضافة لهذا الموديل' : 'No photos uploaded for this model yet'}</span>
              </div>
            )}

            {/* Contact Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-border">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-lg bg-[#1D61E7]/10 text-[#1D61E7] flex items-center justify-center shrink-0">
                  <Phone className="size-4" />
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">{t('team.modelPhone')}</span>
                  <bdi dir="ltr" className="text-sm font-bold text-foreground tabular-nums">
                    {viewModel.phone}
                  </bdi>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyPhone(viewModel.id, viewModel.phone)}
                  className="h-8 text-xs gap-1.5"
                >
                  {copiedId === viewModel.id ? (
                    <Check className="size-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copiedId === viewModel.id ? t('team.copiedPhone') : t('team.copyPhone')}
                </Button>
                {viewModel.phone.replace(/[^\d+]/g, '') && (
                  <a
                    href={`tel:${viewModel.phone.replace(/[^\d+]/g, '')}`}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#1D61E7] text-white text-xs font-semibold hover:bg-[#1545B3] transition-colors"
                  >
                    <Phone className="size-3.5" />
                    {t('team.callModel')}
                  </a>
                )}
                {buildWhatsAppHref(viewModel.phone) && (
                  <a
                    href={buildWhatsAppHref(viewModel.phone)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                  >
                    <MessageCircle className="size-3.5" />
                    {t('team.whatsappModel')}
                  </a>
                )}
              </div>
            </div>

            {/* Optional Notes */}
            {viewModel.notes && (
              <div className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('team.optionalNotes')}
                </span>
                <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                  {viewModel.notes}
                </p>
              </div>
            )}

            {canManage && (
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const target = viewModel;
                    setViewModel(null);
                    openEditModal(target);
                  }}
                  className="gap-1.5"
                >
                  <Edit className="size-3.5" />
                  {t('team.editModel')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
