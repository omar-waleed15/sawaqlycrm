'use client';

import { useEffect, useState } from 'react';
import { SocialAccount, OutstandPublishMode } from '@/types';
import { socialApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NETWORK_BADGE_CLASSES } from '@/components/social/SocialPlatformUi';
import { cn } from '@/lib/utils';
import { Share2, Upload, Loader2, AlertTriangle, Clock, Check, Info } from 'lucide-react';

export interface OutstandSchedulerState {
  target_account_ids: string[];
  publish_mode: OutstandPublishMode;
  first_comment: string;
  process_media: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  network_options: Record<string, any>;
}

interface OutstandSchedulerSectionProps {
  accounts: SocialAccount[];
  value: OutstandSchedulerState;
  onChange: (next: OutstandSchedulerState) => void;
  scheduledDateIso?: string;
  onAppendMediaUrl?: (url: string) => void;
  /** The form's content type (post, photo, reel, story); it sets the format on every platform. */
  contentType?: string;
  /** Media already uploaded for this post. */
  mediaUrls?: string[];
  /** Files picked but not uploaded yet. */
  mediaFiles?: File[];
}

type MediaKind = 'video' | 'image' | null;
type Lang = (en: string, ar: string) => string;

const PLATFORM_ORDER = [
  'instagram',
  'facebook',
  'tiktok-business',
  'tiktok',
  'youtube',
  'linkedin',
  'threads',
  'pinterest',
  'x',
  'bluesky',
  'google_business',
];

const PLATFORM_NAMES: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  threads: 'Threads',
  pinterest: 'Pinterest',
  x: 'X',
  bluesky: 'Bluesky',
  google_business: 'Google Business',
};

/** Settings tabs; both TikTok networks share the `tiktok` options block. */
const SETTINGS_TAB: Record<string, string> = {
  instagram: 'instagram',
  facebook: 'facebook',
  tiktok: 'tiktok',
  'tiktok-business': 'tiktok',
  youtube: 'youtube',
  linkedin: 'linkedin',
  pinterest: 'pinterest',
  threads: 'threads',
};

const FACEBOOK_BUTTONS: [string, string, string][] = [
  ['LEARN_MORE', 'Learn more', 'اعرف المزيد'],
  ['SIGN_UP', 'Sign up', 'سجّل الآن'],
  ['BOOK_TRAVEL', 'Book now', 'احجز الآن'],
  ['DOWNLOAD', 'Download', 'تنزيل'],
  ['WATCH_MORE', 'Watch more', 'شاهد المزيد'],
  ['WATCH_VIDEO', 'Watch video', 'شاهد الفيديو'],
  ['LISTEN_MUSIC', 'Listen', 'استمع'],
];

function kindFromUrl(url: string): MediaKind {
  if (/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(url)) return 'video';
  if (/\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i.test(url)) return 'image';
  return null;
}

function kindFromFile(file: File): MediaKind {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  return kindFromUrl(file.name);
}

function platformName(platform: string) {
  return PLATFORM_NAMES[platform] || platform;
}

/** One-click choice between a few options, all visible at once. */
function Choice<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
            value === v ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** A labelled on/off switch with an optional one-line explanation. */
function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start justify-between gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-muted/60 cursor-pointer"
    >
      <span className="space-y-0.5">
        <span className="block text-xs font-medium text-foreground">{label}</span>
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </span>
      <span
        className={cn(
          'mt-0.5 inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-[#1D61E7]' : 'bg-muted-foreground/30'
        )}
      >
        <span
          className={cn(
            'size-3 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-3.5 rtl:-translate-x-3.5' : 'translate-x-0.5 rtl:-translate-x-0.5'
          )}
        />
      </span>
    </button>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-foreground">{label}</div>
      {children}
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Note({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-start gap-1.5 rounded-md border p-2 text-[11px]',
        tone === 'warn'
          ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          : 'border-border bg-muted/40 text-muted-foreground'
      )}
    >
      {tone === 'warn' ? <AlertTriangle className="mt-px size-3.5 shrink-0" /> : <Info className="mt-px size-3.5 shrink-0" />}
      <span>{children}</span>
    </div>
  );
}

export default function OutstandSchedulerSection({
  accounts,
  value,
  onChange,
  scheduledDateIso,
  onAppendMediaUrl,
  contentType,
  mediaUrls = [],
  mediaFiles = [],
}: OutstandSchedulerSectionProps) {
  const { t, locale } = useLanguage();
  const L: Lang = (en, ar) => (locale === 'ar' ? ar : en);
  const [uploadingOutstand, setUploadingOutstand] = useState(false);
  const [beyond30Days, setBeyond30Days] = useState(false);
  const [activeTab, setActiveTab] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (value.publish_mode !== 'schedule' || !scheduledDateIso) {
        setBeyond30Days(false);
      } else {
        setBeyond30Days(Date.parse(scheduledDateIso) - Date.now() > 29.9 * 24 * 60 * 60 * 1000);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [value.publish_mode, scheduledDateIso]);

  const publishable = accounts.filter((a) => a.outstand_account_id);
  const selectedAccounts = publishable.filter((a) => value.target_account_ids.includes(a.outstand_account_id!));
  const selectedPlatforms = Array.from(new Set(selectedAccounts.map((a) => a.platform)));
  const hasTikTok = selectedPlatforms.some((p) => p.startsWith('tiktok'));
  const tiktokBusinessOnly = hasTikTok && !selectedPlatforms.includes('tiktok');

  const byPlatform = new Map<string, SocialAccount[]>();
  for (const acc of publishable) {
    byPlatform.set(acc.platform, [...(byPlatform.get(acc.platform) || []), acc]);
  }
  const groups = [...byPlatform.entries()].sort(
    ([a], [b]) => (PLATFORM_ORDER.indexOf(a) + 1 || 99) - (PLATFORM_ORDER.indexOf(b) + 1 || 99)
  );

  // What the post's media looks like, from uploaded URLs and not-yet-uploaded files.
  const kinds: MediaKind[] = [...mediaUrls.map(kindFromUrl), ...mediaFiles.map(kindFromFile)];
  const mediaCount = kinds.length;
  const videoCount = kinds.filter((k) => k === 'video').length;
  const kindsKnown = kinds.every((k) => k !== null);
  const isSingleVideo = mediaCount === 1 && kinds[0] === 'video';
  const type = (contentType || 'post').toLowerCase();
  const isStory = type === 'story';
  const isReel = !isStory && (type === 'reel' || (kindsKnown && isSingleVideo));

  const formatFor = (platform: string): { label: string; problem?: string } => {
    if (platform.startsWith('tiktok')) {
      if (isStory) return { label: L('Not available', 'غير متاح'), problem: L("Stories aren't available.", 'الستوري غير متاح.') };
      if (mediaCount === 0) return { label: L('Video or photos', 'فيديو أو صور'), problem: L('Needs a video or photos.', 'يحتاج فيديو أو صور.') };
      if (videoCount > 1 || (videoCount === 1 && mediaCount > 1))
        return { label: L('Mixed media', 'وسائط مختلطة'), problem: L('Takes one video, or 1–35 photos, not both.', 'يقبل فيديو واحد أو من 1 إلى 35 صورة، وليس الاثنين.') };
      return { label: videoCount === 1 ? L('Video', 'فيديو') : L('Photo post', 'منشور صور') };
    }
    if (platform === 'instagram' || platform === 'facebook') {
      if (isStory) {
        return mediaCount === 1
          ? { label: L('Story', 'ستوري') }
          : { label: L('Story', 'ستوري'), problem: L('Stories need exactly 1 image or video.', 'الستوري يحتاج صورة أو فيديو واحد فقط.') };
      }
      if (type === 'reel') {
        return kindsKnown && mediaCount > 0 && !isSingleVideo
          ? { label: L('Reel', 'ريلز'), problem: L('Reels need exactly one video.', 'الريلز يحتاج فيديو واحد فقط.') }
          : { label: L('Reel', 'ريلز') };
      }
      if (platform === 'instagram' && isSingleVideo) return { label: L('Reel', 'ريلز') };
      if (mediaCount > 1) return { label: L('Carousel', 'منشور متعدد الصور') };
      return { label: L('Post', 'منشور') };
    }
    return { label: L('Post', 'منشور') };
  };

  const settingsTabs = Array.from(
    new Set(selectedPlatforms.map((p) => SETTINGS_TAB[p]).filter(Boolean))
  ).sort((a, b) => PLATFORM_ORDER.indexOf(a) - PLATFORM_ORDER.indexOf(b));
  const currentTab = activeTab && settingsTabs.includes(activeTab) ? activeTab : settingsTabs[0] || null;

  const setAccounts = (ids: string[]) => onChange({ ...value, target_account_ids: ids });
  const toggleAccount = (outstandId: string) => {
    const exists = value.target_account_ids.includes(outstandId);
    setAccounts(
      exists ? value.target_account_ids.filter((id) => id !== outstandId) : [...value.target_account_ids, outstandId]
    );
  };
  const toggleGroup = (list: SocialAccount[]) => {
    const ids = list.map((a) => a.outstand_account_id!);
    const allOn = ids.every((id) => value.target_account_ids.includes(id));
    setAccounts(
      allOn
        ? value.target_account_ids.filter((id) => !ids.includes(id))
        : Array.from(new Set([...value.target_account_ids, ...ids]))
    );
  };

  /** Set one option for a network; undefined, '' or false-by-default removes it. */
  const setNetOpt = (network: string, key: string, val: unknown) => {
    const nextNet = { ...(value.network_options?.[network] || {}), [key]: val };
    if (val === '' || val === undefined) delete nextNet[key];
    onChange({ ...value, network_options: { ...(value.network_options || {}), [network]: nextNet } });
  };
  const setNetOpts = (network: string, patch: Record<string, unknown>) => {
    const nextNet = { ...(value.network_options?.[network] || {}), ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === '' || v === undefined) delete nextNet[k];
    onChange({ ...value, network_options: { ...(value.network_options || {}), [network]: nextNet } });
  };

  const handleDirectOutstandUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAppendMediaUrl) return;
    setUploadingOutstand(true);
    try {
      const uploaded = await socialApi.uploadMediaToOutstand(file);
      if (uploaded.url) onAppendMediaUrl(uploaded.url);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Outstand media upload failed');
    } finally {
      setUploadingOutstand(false);
    }
  };

  const ig = value.network_options?.instagram || {};
  const fb = value.network_options?.facebook || {};
  const tt = value.network_options?.tiktok || value.network_options?.['tiktok-business'] || {};
  const yt = value.network_options?.youtube || {};
  const li = value.network_options?.linkedin || {};
  const pi = value.network_options?.pinterest || {};
  const th = value.network_options?.threads || {};

  const modes: [OutstandPublishMode, string, string][] = [
    ['crm_only', L('CRM only', 'داخل النظام فقط'), L('Saved here. Nothing goes to social media.', 'يُحفظ هنا فقط ولا يُنشر على السوشيال.')],
    ['draft', L('Draft', 'مسودة'), L('Saved as a draft in Outstand to finish later.', 'يُحفظ كمسودة في Outstand لإكماله لاحقاً.')],
    ['schedule', L('Schedule', 'جدولة'), L('Publishes at the scheduled date and time above.', 'يُنشر تلقائياً في التاريخ والوقت المحددين بالأعلى.')],
    ['publish_now', L('Publish now', 'نشر الآن'), L('Publishes as soon as you save.', 'يُنشر فور الحفظ.')],
  ];

  const problems = selectedPlatforms
    .map((p) => ({ p, f: formatFor(p) }))
    .filter(({ f }) => f.problem)
    .map(({ p, f }) => `${platformName(p)}: ${f.problem}`);

  return (
    <div className="rounded-xl border border-[#1D61E7]/20 bg-[#1D61E7]/[0.03] p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#1D61E7] dark:text-primary">
          <Share2 className="size-4" />
          <span>{t('social.publishMode')}</span>
        </div>
        {onAppendMediaUrl && value.publish_mode !== 'crm_only' && (
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-medium cursor-pointer hover:bg-muted transition-colors">
            {uploadingOutstand ? <Loader2 className="size-3 animate-spin text-[#1D61E7]" /> : <Upload className="size-3" />}
            <span>{L('Upload to Outstand CDN', 'رفع مباشر إلى Outstand')}</span>
            <input type="file" className="hidden" onChange={handleDirectOutstandUpload} disabled={uploadingOutstand} />
          </label>
        )}
      </div>

      {/* 1. How to publish */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {modes.map(([mode, label, desc]) => {
          const active = value.publish_mode === mode;
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => onChange({ ...value, publish_mode: mode })}
              className={cn(
                'rounded-lg border px-2.5 py-2 text-start transition-colors cursor-pointer',
                active ? 'border-[#1D61E7] bg-[#1D61E7] text-white' : 'border-border bg-background hover:bg-muted'
              )}
            >
              <div className="text-xs font-semibold">{label}</div>
              <div className={cn('mt-0.5 text-[10px] leading-snug', active ? 'text-white/80' : 'text-muted-foreground')}>{desc}</div>
            </button>
          );
        })}
      </div>

      {value.publish_mode === 'schedule' && !scheduledDateIso && (
        <Note tone="warn">{L('Pick a date and time above to schedule this post.', 'اختر التاريخ والوقت بالأعلى لجدولة المنشور.')}</Note>
      )}
      {beyond30Days && (
        <div className="text-xs bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 rounded-md p-2 flex items-center gap-1.5">
          <Clock className="size-3.5 shrink-0" />
          <span>{t('social.queuedBeyond30d')}</span>
        </div>
      )}

      {value.publish_mode !== 'crm_only' && (
        <>
          {/* 2. Where to post */}
          <div className="space-y-2">
            <div className="text-xs font-semibold">{L('Post to', 'النشر على')}</div>
            {publishable.length === 0 ? (
              <Note tone="warn">
                {L(
                  'No social accounts are assigned to this client yet. Connect or assign one in Social Hub first.',
                  'لا توجد حسابات سوشيال مرتبطة بهذا العميل بعد. اربط حساباً من مركز السوشيال أولاً.'
                )}
              </Note>
            ) : (
              <div className="space-y-2">
                {groups.map(([platform, list]) => {
                  const allOn = list.every((a) => value.target_account_ids.includes(a.outstand_account_id!));
                  return (
                    <div key={platform} className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          'inline-flex min-w-[78px] items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                          NETWORK_BADGE_CLASSES[platform] || 'bg-muted text-muted-foreground border-border'
                        )}
                      >
                        {platformName(platform)}
                      </span>
                      {list.map((acc) => {
                        const active = value.target_account_ids.includes(acc.outstand_account_id!);
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleAccount(acc.outstand_account_id!)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer',
                              active ? 'border-[#1D61E7] bg-[#1D61E7] text-white' : 'border-border bg-background hover:bg-muted'
                            )}
                          >
                            {active && <Check className="size-3" />}
                            {acc.account_name || acc.username}
                          </button>
                        );
                      })}
                      {list.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleGroup(list)}
                          className="text-[11px] font-medium text-[#1D61E7] hover:underline cursor-pointer"
                        >
                          {allOn ? L('Clear', 'إلغاء الكل') : L('Select all', 'تحديد الكل')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. What each platform will publish */}
          {selectedPlatforms.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <div className="text-xs font-semibold">{L('Format', 'الشكل')}</div>
                <div className="text-[11px] text-muted-foreground">
                  {L('Set by Content Type above', 'يتحدد من نوع المحتوى بالأعلى')}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedPlatforms.map((p) => {
                  const f = formatFor(p);
                  return (
                    <span
                      key={p}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]',
                        f.problem ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-border bg-background'
                      )}
                    >
                      <span className="font-semibold">{platformName(p)}</span>
                      <span>→ {f.label}</span>
                    </span>
                  );
                })}
              </div>
              {problems.length > 0 && <Note tone="warn">{problems.join(' ')}</Note>}
            </div>
          )}

          {/* First comment and media processing */}
          {(() => {
            const blockedBy = isStory
              ? L("Stories can't have a first comment.", 'الستوري لا يدعم أول تعليق.')
              : hasTikTok
                ? L("TikTok can't take a first comment. Remove TikTok to add one.", 'تيك توك لا يدعم أول تعليق. أزل تيك توك لإضافته.')
                : null;
            return (
              <>
                <Field
                  label={L('First comment', 'أول تعليق')}
                  hint={blockedBy || L('Optional. Posted as the first comment, e.g. hashtags.', 'اختياري. يُنشر كأول تعليق، مثل الهاشتاجات.')}
                >
                  <Input
                    value={value.first_comment}
                    disabled={Boolean(blockedBy)}
                    onChange={(e) => onChange({ ...value, first_comment: e.target.value })}
                    placeholder="#hashtags"
                    className="h-8 text-xs"
                  />
                </Field>
                {blockedBy && value.first_comment.trim() && (
                  <Note tone="warn">
                    {L('Clear the first comment, or this post will be rejected.', 'امسح أول تعليق، وإلا سيتم رفض المنشور.')}{' '}
                    <button type="button" className="font-semibold underline cursor-pointer" onClick={() => onChange({ ...value, first_comment: '' })}>
                      {L('Clear it', 'امسحه')}
                    </button>
                  </Note>
                )}
              </>
            );
          })()}
          <Toggle
            checked={value.process_media}
            onChange={(v) => onChange({ ...value, process_media: v })}
            label={t('social.processMedia')}
            hint={L('Outstand converts images and videos to fit each platform.', 'يقوم Outstand بتحويل الصور والفيديو لتناسب كل منصة.')}
          />

          {/* 4. Platform settings, one tab per selected platform */}
          {settingsTabs.length > 0 && currentTab && (
            <div className="space-y-2 rounded-lg border border-border bg-background p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">{L('Platform settings', 'إعدادات المنصات')}</div>
                <div className="text-[11px] text-muted-foreground">{L('All optional', 'كلها اختيارية')}</div>
              </div>
              {settingsTabs.length > 1 && (
                <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
                  {settingsTabs.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={currentTab === tab}
                      onClick={() => setActiveTab(tab)}
                      className={cn(
                        '-mb-px border-b-2 px-2.5 py-1.5 text-xs font-medium cursor-pointer',
                        currentTab === tab ? 'border-[#1D61E7] text-[#1D61E7]' : 'border-transparent text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {platformName(tab)}
                    </button>
                  ))}
                </div>
              )}

              {currentTab === 'instagram' && (
                <div className="space-y-2">
                  {isStory ? (
                    <Note>{L('Stories show the image or video only, with no caption, and disappear after 24 hours.', 'الستوري يعرض الصورة أو الفيديو فقط بدون نص، ويختفي بعد 24 ساعة.')}</Note>
                  ) : (
                    <>
                      <Field label={L('Instagram caption', 'نص إنستجرام')} hint={L('Leave empty to use the main caption.', 'اتركه فارغاً لاستخدام النص الأساسي.')}>
                        <Textarea rows={2} value={ig.caption || ''} onChange={(e) => setNetOpt('instagram', 'caption', e.target.value)} className="text-xs" />
                      </Field>
                      <Field label={L('Collaborators', 'شركاء النشر')} hint={L('Up to 3 Instagram usernames, separated by commas.', 'حتى 3 أسماء مستخدمين، مفصولة بفواصل.')}>
                        <Input
                          value={Array.isArray(ig.collaborators) ? ig.collaborators.join(', ') : ''}
                          onChange={(e) =>
                            setNetOpt(
                              'instagram',
                              'collaborators',
                              e.target.value.split(',').map((s) => s.trim().replace(/^@/, '')).filter(Boolean).slice(0, 3)
                            )
                          }
                          placeholder="brand, partner"
                          className="h-8 text-xs"
                        />
                      </Field>
                    </>
                  )}
                  {isReel && !isStory && (
                    <>
                      <Toggle
                        checked={ig.shareToFeed !== false}
                        onChange={(v) => setNetOpt('instagram', 'shareToFeed', v ? undefined : false)}
                        label={L('Also show in the profile grid', 'إظهاره أيضاً في صفحة الحساب')}
                        hint={L('Off: the Reel appears in the Reels tab only.', 'عند الإيقاف يظهر في تبويب الريلز فقط.')}
                      />
                      <Field label={L('Reel cover image', 'غلاف الريلز')} hint={L('Link to a JPEG, 9:16, up to 8 MB. Empty: Instagram picks a frame.', 'رابط صورة JPEG بمقاس 9:16 وحتى 8 ميجا. فارغ: إنستجرام يختار لقطة.')}>
                        <Input value={ig.reelCoverUrl || ''} onChange={(e) => setNetOpt('instagram', 'reelCoverUrl', e.target.value)} placeholder="https://" className="h-8 text-xs" />
                      </Field>
                      <Field label={L('Trial Reel', 'ريلز تجريبي')} hint={L('Shown to non-followers first.', 'يُعرض لغير المتابعين أولاً.')}>
                        <Choice
                          value={(ig.trialReel?.graduationStrategy as string) || 'off'}
                          options={[
                            ['off', L('Off', 'إيقاف')],
                            ['MANUAL', L('I share it with followers', 'أنشره للمتابعين يدوياً')],
                            ['SS_PERFORMANCE', L('Instagram decides', 'إنستجرام يقرر')],
                          ]}
                          onChange={(v) => setNetOpt('instagram', 'trialReel', v === 'off' ? undefined : { graduationStrategy: v })}
                        />
                      </Field>
                    </>
                  )}
                  <Toggle
                    checked={Boolean(ig.isAiGenerated)}
                    onChange={(v) => setNetOpt('instagram', 'isAiGenerated', v || undefined)}
                    label={L('Label as AI-generated', 'تمييزه كمحتوى بالذكاء الاصطناعي')}
                  />
                </div>
              )}

              {currentTab === 'facebook' && (
                <div className="space-y-2">
                  {isStory ? (
                    <Note>{L('Stories show the image or video only, with no caption, and disappear after 24 hours.', 'الستوري يعرض الصورة أو الفيديو فقط بدون نص، ويختفي بعد 24 ساعة.')}</Note>
                  ) : isReel || videoCount > 0 ? (
                    <Field label={L('Video cover image', 'غلاف الفيديو')} hint={L('Link to a JPEG. Empty: Facebook picks a frame.', 'رابط صورة JPEG. فارغ: فيسبوك يختار لقطة.')}>
                      <Input value={fb.videoCoverUrl || ''} onChange={(e) => setNetOpt('facebook', 'videoCoverUrl', e.target.value)} placeholder="https://" className="h-8 text-xs" />
                    </Field>
                  ) : (
                    <>
                      <Field label={L('Link', 'رابط')} hint={L('Shows a link preview under the post.', 'يظهر معاينة للرابط أسفل المنشور.')}>
                        <Input
                          value={fb.link || ''}
                          onChange={(e) => {
                            const link = e.target.value;
                            setNetOpts('facebook', {
                              link,
                              callToAction: fb.callToAction?.type && link ? { type: fb.callToAction.type, value: { link } } : undefined,
                            });
                          }}
                          placeholder="https://"
                          className="h-8 text-xs"
                        />
                      </Field>
                      <Field
                        label={L('Button', 'زر')}
                        hint={
                          mediaCount > 0
                            ? L('Buttons only work on link posts without photos or videos.', 'الأزرار تعمل فقط مع منشورات الروابط بدون صور أو فيديو.')
                            : !fb.link
                              ? L('Add a link first.', 'أضف رابطاً أولاً.')
                              : undefined
                        }
                      >
                        <select
                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60"
                          disabled={!fb.link || mediaCount > 0}
                          value={fb.callToAction?.type || ''}
                          onChange={(e) =>
                            setNetOpt('facebook', 'callToAction', e.target.value ? { type: e.target.value, value: { link: fb.link } } : undefined)
                          }
                        >
                          <option value="">{L('No button', 'بدون زر')}</option>
                          {FACEBOOK_BUTTONS.map(([v, en, ar]) => (
                            <option key={v} value={v}>
                              {L(en, ar)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </>
                  )}
                </div>
              )}

              {currentTab === 'tiktok' && (
                <div className="space-y-2">
                  <Field label={L('Who can watch', 'من يمكنه المشاهدة')}>
                    {tiktokBusinessOnly ? (
                      <div className="text-xs text-muted-foreground">
                        {L('Everyone. Posts through TikTok Business are always public.', 'الجميع. منشورات TikTok Business دائماً عامة.')}
                      </div>
                    ) : (
                      <Choice
                        value={(tt.privacyLevel as string) || 'PUBLIC_TO_EVERYONE'}
                        options={[
                          ['PUBLIC_TO_EVERYONE', L('Everyone', 'الجميع')],
                          ['FOLLOWER_OF_CREATOR', L('Followers', 'المتابعون')],
                          ['MUTUAL_FOLLOW_FRIENDS', L('Friends', 'الأصدقاء')],
                          ['SELF_ONLY', L('Only me', 'أنا فقط')],
                        ]}
                        onChange={(v) => setNetOpt('tiktok', 'privacyLevel', v)}
                      />
                    )}
                  </Field>
                  {!tiktokBusinessOnly && (
                    <Field label={L('How to post', 'طريقة النشر')}>
                      <Choice
                        value={(tt.postMode as string) || 'MEDIA_UPLOAD'}
                        options={[
                          ['DIRECT_POST', L('Post to profile', 'نشر على الحساب')],
                          ['MEDIA_UPLOAD', L('Send to TikTok inbox as draft', 'إرسال لصندوق تيك توك كمسودة')],
                        ]}
                        onChange={(v) => setNetOpts('tiktok', { postMode: v, privacyLevel: tt.privacyLevel || 'PUBLIC_TO_EVERYONE' })}
                      />
                    </Field>
                  )}

                  <div className="grid gap-0.5 sm:grid-cols-2">
                    <Toggle
                      checked={!tt.disableComment}
                      onChange={(v) => setNetOpt('tiktok', 'disableComment', v ? undefined : true)}
                      label={L('Allow comments', 'السماح بالتعليقات')}
                    />
                    {videoCount === 1 ? (
                      <>
                        <Toggle checked={!tt.disableDuet} onChange={(v) => setNetOpt('tiktok', 'disableDuet', v ? undefined : true)} label={L('Allow Duet', 'السماح بالديو')} />
                        <Toggle checked={!tt.disableStitch} onChange={(v) => setNetOpt('tiktok', 'disableStitch', v ? undefined : true)} label={L('Allow Stitch', 'السماح بالستيتش')} />
                      </>
                    ) : (
                      <Toggle
                        checked={Boolean(tt.autoAddMusic)}
                        onChange={(v) => setNetOpt('tiktok', 'autoAddMusic', v || undefined)}
                        label={L('Add music automatically', 'إضافة موسيقى تلقائياً')}
                      />
                    )}
                  </div>

                  <div className="space-y-0.5 rounded-md border border-border p-1.5">
                    <div className="px-2 pt-1 text-[11px] font-semibold text-muted-foreground">
                      {L('Content disclosure (TikTok asks for these on every post)', 'الإفصاح عن المحتوى (يطلبه تيك توك لكل منشور)')}
                    </div>
                    <Toggle checked={Boolean(tt.brandOrganicToggle)} onChange={(v) => setNetOpt('tiktok', 'brandOrganicToggle', v || undefined)} label={L('Promotes the account’s own brand', 'يروّج لعلامة الحساب نفسه')} />
                    <Toggle checked={Boolean(tt.brandContentToggle)} onChange={(v) => setNetOpt('tiktok', 'brandContentToggle', v || undefined)} label={L('Paid partnership with another brand', 'شراكة مدفوعة مع علامة أخرى')} />
                    <Toggle checked={Boolean(tt.isAigc)} onChange={(v) => setNetOpt('tiktok', 'isAigc', v || undefined)} label={L('AI-generated content', 'محتوى بالذكاء الاصطناعي')} />
                  </div>

                  {videoCount === 1 ? (
                    <Field label={L('Cover frame', 'لقطة الغلاف')} hint={L('Second of the video to use as the cover. Empty: the first frame.', 'الثانية المستخدمة كغلاف. فارغ: أول لقطة.')}>
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        value={tt.videoCoverTimestampMs !== undefined ? tt.videoCoverTimestampMs / 1000 : ''}
                        onChange={(e) =>
                          setNetOpt('tiktok', 'videoCoverTimestampMs', e.target.value === '' ? undefined : Math.round(Number(e.target.value) * 1000))
                        }
                        placeholder={L('e.g. 2.5', 'مثال 2.5')}
                        className="h-8 w-32 text-xs"
                      />
                    </Field>
                  ) : (
                    <>
                      <Field label={L('Title', 'العنوان')} hint={`${(tt.title || '').length}/90 · ${L('Empty: the caption is used.', 'فارغ: يُستخدم النص.')}`}>
                        <Input maxLength={90} value={tt.title || ''} onChange={(e) => setNetOpt('tiktok', 'title', e.target.value)} className="h-8 text-xs" />
                      </Field>
                      {mediaCount > 1 && (
                        <Field label={L('Cover photo', 'صورة الغلاف')}>
                          <Choice
                            value={String(tt.photoCoverIndex ?? 0)}
                            options={Array.from({ length: Math.min(mediaCount, 10) }, (_, i) => [String(i), String(i + 1)] as [string, string])}
                            onChange={(v) => setNetOpt('tiktok', 'photoCoverIndex', v === '0' ? undefined : Number(v))}
                          />
                        </Field>
                      )}
                    </>
                  )}
                </div>
              )}

              {currentTab === 'youtube' && (
                <div className="space-y-2">
                  <Field label={L('Video title', 'عنوان الفيديو')}>
                    <Input value={yt.title || ''} onChange={(e) => setNetOpt('youtube', 'title', e.target.value)} className="h-8 text-xs" />
                  </Field>
                  <Field label={L('Visibility', 'الظهور')}>
                    <Choice
                      value={(yt.privacyStatus as string) || 'public'}
                      options={[
                        ['public', L('Public', 'عام')],
                        ['unlisted', L('Unlisted', 'غير مدرج')],
                        ['private', L('Private', 'خاص')],
                      ]}
                      onChange={(v) => setNetOpt('youtube', 'privacyStatus', v === 'public' ? undefined : v)}
                    />
                  </Field>
                  <Toggle checked={Boolean(yt.isShort)} onChange={(v) => setNetOpt('youtube', 'isShort', v || undefined)} label={L('Publish as a Short', 'نشر كـ Short')} />
                  <Field label={L('Thumbnail image', 'الصورة المصغرة')}>
                    <Input value={yt.thumbnailUrl || ''} onChange={(e) => setNetOpt('youtube', 'thumbnailUrl', e.target.value)} placeholder="https://" className="h-8 text-xs" />
                  </Field>
                </div>
              )}

              {currentTab === 'linkedin' && (
                <Field label={L('Document title', 'عنوان المستند')} hint={L('Only used when the post has a PDF.', 'يُستخدم فقط عند إرفاق ملف PDF.')}>
                  <Input value={li.documentTitle || ''} onChange={(e) => setNetOpt('linkedin', 'documentTitle', e.target.value)} className="h-8 text-xs" />
                </Field>
              )}

              {currentTab === 'pinterest' && (
                <div className="space-y-2">
                  <Field label={L('Board ID', 'معرّف اللوحة')} hint={L('Required. The Pinterest board to pin to.', 'مطلوب. لوحة بنترست التي سيُثبّت عليها.')}>
                    <Input value={pi.board_id || ''} onChange={(e) => setNetOpt('pinterest', 'board_id', e.target.value)} className="h-8 text-xs" />
                  </Field>
                  <Field label={L('Destination link', 'رابط الوجهة')}>
                    <Input value={pi.link || ''} onChange={(e) => setNetOpt('pinterest', 'link', e.target.value)} placeholder="https://" className="h-8 text-xs" />
                  </Field>
                </div>
              )}

              {currentTab === 'threads' && (
                <Field label={L('Long text', 'نص طويل')} hint={L('Up to 10,000 characters, for text-only posts.', 'حتى 10,000 حرف، للمنشورات النصية فقط.')}>
                  <Textarea
                    rows={3}
                    value={th.text_attachment?.plaintext || ''}
                    onChange={(e) => setNetOpt('threads', 'text_attachment', e.target.value ? { plaintext: e.target.value } : undefined)}
                    className="text-xs"
                  />
                </Field>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
