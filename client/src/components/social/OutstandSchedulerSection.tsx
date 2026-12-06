'use client';

import { useState, useEffect } from 'react';
import { SocialAccount, OutstandPublishMode } from '@/types';
import { socialApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Share2,
  ChevronDown,
  ChevronUp,
  Upload,
  Loader2,
  AlertTriangle,
  Clock,
  Check,
} from 'lucide-react';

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
}

export default function OutstandSchedulerSection({
  accounts,
  value,
  onChange,
  scheduledDateIso,
  onAppendMediaUrl,
}: OutstandSchedulerSectionProps) {
  const { t, locale } = useLanguage();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [uploadingOutstand, setUploadingOutstand] = useState(false);
  const [beyond30Days, setBeyond30Days] = useState(false);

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

  const selectedAccounts = accounts.filter(
    (a) => a.outstand_account_id && value.target_account_ids.includes(a.outstand_account_id)
  );
  const selectedNetworks = Array.from(new Set(selectedAccounts.map((a) => a.platform)));

  const toggleAccount = (outstandId: string) => {
    const exists = value.target_account_ids.includes(outstandId);
    const nextIds = exists
      ? value.target_account_ids.filter((id) => id !== outstandId)
      : [...value.target_account_ids, outstandId];
    onChange({ ...value, target_account_ids: nextIds });
  };

  const setNetOpt = (network: string, key: string, val: unknown) => {
    const currentNet = value.network_options?.[network] || {};
    const nextNet = { ...currentNet, [key]: val };
    if (val === '' || val === undefined) {
      delete nextNet[key];
    }
    onChange({
      ...value,
      network_options: {
        ...(value.network_options || {}),
        [network]: nextNet,
      },
    });
  };

  const handleDirectOutstandUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAppendMediaUrl) return;
    setUploadingOutstand(true);
    try {
      const uploaded = await socialApi.uploadMediaToOutstand(file);
      if (uploaded.url) {
        onAppendMediaUrl(uploaded.url);
      }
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

  return (
    <div className="rounded-xl border border-[#1D61E7]/20 bg-[#1D61E7]/[0.03] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#1D61E7] dark:text-primary">
          <Share2 className="size-4" />
          <span>{t('social.publishMode')}</span>
        </div>
        {onAppendMediaUrl && (
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-medium cursor-pointer hover:bg-muted transition-colors">
            {uploadingOutstand ? <Loader2 className="size-3 animate-spin text-[#1D61E7]" /> : <Upload className="size-3" />}
            <span>{locale === 'ar' ? 'رفع مباشر إلى Outstand' : 'Upload to Outstand CDN'}</span>
            <input type="file" className="hidden" onChange={handleDirectOutstandUpload} disabled={uploadingOutstand} />
          </label>
        )}
      </div>

      {/* Publish Mode Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {(
          [
            ['crm_only', locale === 'ar' ? 'داخل النظام فقط' : 'CRM Only'],
            ['draft', locale === 'ar' ? 'مسودة Outstand' : 'Outstand Draft'],
            ['schedule', locale === 'ar' ? 'جدولة النشر' : 'Schedule'],
            ['publish_now', locale === 'ar' ? 'نشر الآن' : 'Publish Now'],
          ] as [OutstandPublishMode, string][]
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => onChange({ ...value, publish_mode: mode })}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              value.publish_mode === mode
                ? 'bg-[#1D61E7] text-white border-[#1D61E7]'
                : 'bg-background border-border hover:bg-muted'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Connected Target Account Chips */}
      {value.publish_mode !== 'crm_only' && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t('social.targetAccounts')}</Label>
          {accounts.length === 0 ? (
            <div className="text-xs text-amber-600 bg-amber-500/10 border border-amber-500/20 rounded-md p-2 flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>No Outstand accounts assigned to this client yet. Map one in Social Hub first.</span>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((acc) => {
                if (!acc.outstand_account_id) return null;
                const active = value.target_account_ids.includes(acc.outstand_account_id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccount(acc.outstand_account_id!)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D61E7] text-white border-[#1D61E7]'
                        : 'bg-background border-border hover:bg-muted'
                    }`}
                  >
                    {active && <Check className="size-3" />}
                    <span>{acc.account_name || acc.username}</span>
                    <span
                      className={`text-[9px] px-1.5 py-0 rounded-full capitalize font-semibold ${
                        active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {acc.platform}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {beyond30Days && (
        <div className="text-xs bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 rounded-md p-2 flex items-center gap-1.5">
          <Clock className="size-3.5 shrink-0" />
          <span>{t('social.queuedBeyond30d')}</span>
        </div>
      )}

      {/* First Comment & Process Media */}
      {value.publish_mode !== 'crm_only' && (
        <div className="space-y-2">
          <div>
            <Label className="text-xs">{t('social.firstComment')}</Label>
            <Input
              value={value.first_comment}
              onChange={(e) => onChange({ ...value, first_comment: e.target.value })}
              placeholder="Optional first comment / hashtags (containers[1])..."
              className="h-8 text-xs mt-1"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={value.process_media}
                onChange={(e) => onChange({ ...value, process_media: e.target.checked })}
              />
              <span>{t('social.processMedia')}</span>
            </label>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs gap-1"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {locale === 'ar' ? 'خصائص المنصات المتقدمة' : 'Platform Attributes'}
            </Button>
          </div>
        </div>
      )}

      {/* Per-Network Advanced Outstand Attributes */}
      {value.publish_mode !== 'crm_only' && showAdvanced && (
        <div className="space-y-3 pt-2 border-t border-border text-xs">
          {(selectedNetworks.includes('instagram') || selectedNetworks.length === 0) && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold text-pink-600">Instagram Options</div>
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(ig.publishAsStory)}
                    onChange={(e) => setNetOpt('instagram', 'publishAsStory', e.target.checked)}
                  />
                  Publish as Story (1 media, no caption)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={ig.shareToFeed ?? true}
                    onChange={(e) => setNetOpt('instagram', 'shareToFeed', e.target.checked)}
                  />
                  Share Reel to Feed
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(ig.isAiGenerated)}
                    onChange={(e) => setNetOpt('instagram', 'isAiGenerated', e.target.checked)}
                  />
                  AI Generated Label
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="IG Caption override (optional)"
                  value={ig.caption || ''}
                  onChange={(e) => setNetOpt('instagram', 'caption', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Reel Cover JPEG URL (9:16, <=8MB)"
                  value={ig.reelCoverUrl || ''}
                  onChange={(e) => setNetOpt('instagram', 'reelCoverUrl', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Collaborators usernames (comma sep, max 3)"
                  value={Array.isArray(ig.collaborators) ? ig.collaborators.join(', ') : ''}
                  onChange={(e) =>
                    setNetOpt(
                      'instagram',
                      'collaborators',
                      e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 3)
                    )
                  }
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Trial Reel strategy (MANUAL or SS_PERFORMANCE)"
                  value={ig.trialReel?.graduationStrategy || ''}
                  onChange={(e) =>
                    setNetOpt(
                      'instagram',
                      'trialReel',
                      e.target.value ? { graduationStrategy: e.target.value } : undefined
                    )
                  }
                  className="h-7 text-xs"
                />
              </div>
            </div>
          )}

          {(selectedNetworks.includes('facebook') || selectedNetworks.length === 0) && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold text-blue-600">Facebook Page Options</div>
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(fb.publishAsReel)}
                    onChange={(e) => setNetOpt('facebook', 'publishAsReel', e.target.checked)}
                  />
                  Publish Video as Reel
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(fb.publishAsStory)}
                    onChange={(e) => setNetOpt('facebook', 'publishAsStory', e.target.checked)}
                  />
                  Publish as Story (1 media, no caption)
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="FB Video Cover JPEG URL"
                  value={fb.videoCoverUrl || ''}
                  onChange={(e) => setNetOpt('facebook', 'videoCoverUrl', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Link URL (for Link Post / CTA)"
                  value={fb.link || ''}
                  onChange={(e) => setNetOpt('facebook', 'link', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="CTA Type (LEARN_MORE, SIGN_UP, DOWNLOAD, WATCH_MORE)"
                  value={fb.callToAction?.type || ''}
                  onChange={(e) =>
                    setNetOpt(
                      'facebook',
                      'callToAction',
                      e.target.value && fb.link
                        ? { type: e.target.value.toUpperCase(), value: { link: fb.link } }
                        : undefined
                    )
                  }
                  className="h-7 text-xs sm:col-span-2"
                />
              </div>
            </div>
          )}

          {selectedNetworks.some((n) => n.startsWith('tiktok')) && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold">TikTok Options</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  className="h-7 rounded border border-border bg-background px-2 text-xs"
                  value={tt.postMode || 'MEDIA_UPLOAD'}
                  onChange={(e) => setNetOpt('tiktok', 'postMode', e.target.value)}
                >
                  <option value="MEDIA_UPLOAD">MEDIA_UPLOAD (Creator Inbox Draft)</option>
                  <option value="DIRECT_POST">DIRECT_POST (Direct to Profile)</option>
                </select>
                <select
                  className="h-7 rounded border border-border bg-background px-2 text-xs"
                  value={tt.privacyLevel || 'PUBLIC_TO_EVERYONE'}
                  onChange={(e) => setNetOpt('tiktok', 'privacyLevel', e.target.value)}
                >
                  <option value="PUBLIC_TO_EVERYONE">PUBLIC_TO_EVERYONE</option>
                  <option value="MUTUAL_FOLLOW_FRIENDS">MUTUAL_FOLLOW_FRIENDS</option>
                  <option value="FOLLOWER_OF_CREATOR">FOLLOWER_OF_CREATOR</option>
                  <option value="SELF_ONLY">SELF_ONLY</option>
                </select>
                <Input
                  placeholder="Photo Post Bold Title (<=90 chars)"
                  value={tt.title || ''}
                  onChange={(e) => setNetOpt('tiktok', 'title', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Video Cover Timestamp (ms)"
                  type="number"
                  value={tt.videoCoverTimestampMs ?? ''}
                  onChange={(e) =>
                    setNetOpt('tiktok', 'videoCoverTimestampMs', e.target.value ? Number(e.target.value) : undefined)
                  }
                  className="h-7 text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-3">
                {[
                  ['disableComment', 'Disable Comments'],
                  ['disableDuet', 'Disable Duet'],
                  ['disableStitch', 'Disable Stitch'],
                  ['autoAddMusic', 'Auto-Add Music (Photo)'],
                  ['brandOrganicToggle', 'Own Brand'],
                  ['brandContentToggle', 'Paid Partnership'],
                  ['isAigc', 'AI Content'],
                ].map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={Boolean(tt[k])}
                      onChange={(e) => setNetOpt('tiktok', k, e.target.checked)}
                    />
                    {lbl}
                  </label>
                ))}
              </div>
            </div>
          )}

          {selectedNetworks.includes('youtube') && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold text-rose-600">YouTube Options</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="YouTube Video Title"
                  value={yt.title || ''}
                  onChange={(e) => setNetOpt('youtube', 'title', e.target.value)}
                  className="h-7 text-xs"
                />
                <select
                  className="h-7 rounded border border-border bg-background px-2 text-xs"
                  value={yt.privacyStatus || 'public'}
                  onChange={(e) => setNetOpt('youtube', 'privacyStatus', e.target.value)}
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
                <Input
                  placeholder="Custom Thumbnail URL"
                  value={yt.thumbnailUrl || ''}
                  onChange={(e) => setNetOpt('youtube', 'thumbnailUrl', e.target.value)}
                  className="h-7 text-xs"
                />
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(yt.isShort)}
                    onChange={(e) => setNetOpt('youtube', 'isShort', e.target.checked)}
                  />
                  YouTube Short
                </label>
              </div>
            </div>
          )}

          {selectedNetworks.includes('linkedin') && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold text-[#1D61E7]">LinkedIn Options</div>
              <Input
                placeholder="PDF Document Title (optional)"
                value={li.documentTitle || ''}
                onChange={(e) => setNetOpt('linkedin', 'documentTitle', e.target.value)}
                className="h-7 text-xs"
              />
            </div>
          )}

          {selectedNetworks.includes('pinterest') && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold text-red-600">Pinterest Options</div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  placeholder="Board ID (required)"
                  value={pi.board_id || ''}
                  onChange={(e) => setNetOpt('pinterest', 'board_id', e.target.value)}
                  className="h-7 text-xs"
                />
                <Input
                  placeholder="Destination Link"
                  value={pi.link || ''}
                  onChange={(e) => setNetOpt('pinterest', 'link', e.target.value)}
                  className="h-7 text-xs"
                />
              </div>
            </div>
          )}

          {selectedNetworks.includes('threads') && (
            <div className="p-2.5 rounded-lg bg-background border border-border space-y-2">
              <div className="font-semibold">Threads Options</div>
              <Textarea
                placeholder="Long text attachment (1–10,000 chars, text-only root posts)"
                value={value.network_options?.threads?.text_attachment?.plaintext || ''}
                onChange={(e) =>
                  setNetOpt(
                    'threads',
                    'text_attachment',
                    e.target.value ? { plaintext: e.target.value } : undefined
                  )
                }
                rows={2}
                className="text-xs"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
