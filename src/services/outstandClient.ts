import crypto from 'crypto';
import dns from 'dns';
import net from 'net';

dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

export const OUTSTAND_BASE_URL = 'https://api.outstand.so/v1';

export const INSTAGRAM_ALL_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
  'instagram_business_manage_insights',
  'instagram_business_manage_messages',
].join(',');

export const MAX_OUTSTAND_SCHEDULE_MS = 30 * 24 * 60 * 60 * 1000;
export const META_DM_WINDOW_MS = 24 * 60 * 60 * 1000;

export class OutstandApiError extends Error {
  status: number;
  details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'OutstandApiError';
    this.status = status;
    this.details = details;
  }
}

export interface OutstandContainer {
  content: string;
  media?: Array<{
    url: string;
    filename?: string;
    altText?: string;
  }>;
}

export interface CreatePostPayload {
  accounts: string[];
  content?: string;
  containers?: OutstandContainer[];
  scheduledAt?: string;
  isDraft?: boolean;
  processMedia?: boolean;
  instagram?: Record<string, any>;
  facebook?: Record<string, any>;
  tiktok?: Record<string, any>;
  youtube?: Record<string, any>;
  linkedin?: Record<string, any>;
  threads?: Record<string, any>;
  pinterest?: Record<string, any>;
  google_business?: Record<string, any>;
  x?: Record<string, any>;
  bluesky?: Record<string, any>;
  reddit?: Record<string, any>;
  vimeo?: Record<string, any>;
}

/** Outstand IDs are short opaque tokens. Accept only safe characters before using one in a PostgREST filter. */
export function sanitizeOutstandId(id: unknown): string | null {
  const s = String(id ?? '').trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : null;
}

function isRemoteAccountActive(acc: any): boolean {
  return !(acc?.isActive === 0 || acc?.isActive === false);
}

/**
 * Outstand can hold several account records for one platform page (e.g. after a reconnect).
 * Prefer an active record that is wired for webhooks/DMs, then the most recently created one.
 */
export function pickPreferredOutstandAccount(accounts: any[]): any | null {
  const list = (accounts || []).filter(Boolean);
  if (list.length === 0) return null;
  return [...list].sort((a, b) => {
    const activeDiff = Number(isRemoteAccountActive(b)) - Number(isRemoteAccountActive(a));
    if (activeDiff !== 0) return activeDiff;
    const hookDiff = Number(Boolean(b?.network_webhook_reference_id)) - Number(Boolean(a?.network_webhook_reference_id));
    if (hookDiff !== 0) return hookDiff;
    return String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''));
  })[0];
}

export interface RemoteAccountGroup {
  pageKey: string;
  network: string;
  pageId: string;
  accounts: any[];
  preferred: any;
}

/** Group Outstand account records that point at the same platform page (network + network_unique_id). */
export function groupRemoteAccountsByPage(remoteAccounts: any[]): RemoteAccountGroup[] {
  const groups = new Map<string, any[]>();
  for (const acc of remoteAccounts || []) {
    if (!acc?.id) continue;
    const network = String(acc.network || '').toLowerCase();
    const pageId = String(acc.network_unique_id || acc.id);
    const key = `${network}:${pageId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(acc);
  }
  return [...groups.entries()].map(([pageKey, accounts]) => {
    const [network, ...rest] = pageKey.split(':');
    return { pageKey, network, pageId: rest.join(':'), accounts, preferred: pickPreferredOutstandAccount(accounts) };
  });
}

/**
 * Decide which Outstand ID is the primary on the CRM row for a page and which become aliases.
 * An existing primary is kept while Outstand still has it, because posts and history are keyed by it.
 * If it is gone, the preferred record is promoted and `promotedFrom` names the old ID to re-key.
 */
export function resolveAccountIdentity(
  existingPrimaryId: string | null | undefined,
  accounts: any[]
): { primaryId: string; aliases: string[]; promotedFrom: string | null } {
  const ids = [...new Set((accounts || []).map((a) => String(a?.id || '')).filter(Boolean))];
  const keepExisting = Boolean(existingPrimaryId && ids.includes(String(existingPrimaryId)));
  const primaryId = keepExisting
    ? String(existingPrimaryId)
    : String(pickPreferredOutstandAccount(accounts)?.id || ids[0] || '');
  return {
    primaryId,
    aliases: ids.filter((id) => id !== primaryId),
    promotedFrom: !keepExisting && existingPrimaryId ? String(existingPrimaryId) : null,
  };
}

/**
 * Translate an Outstand API failure into the status/message the CRM returns to the browser.
 * Outstand 401/403 mean the CRM's Outstand API key is bad or lacks a scope — they must never
 * reach the browser as 401, which the frontend treats as an expired CRM login.
 */
export function mapOutstandErrorForClient(
  outstandStatus: number,
  outstandMessage: string
): { status: number; error: string } {
  const detail = outstandMessage || `Outstand request failed (${outstandStatus})`;
  if (outstandStatus === 401) {
    return {
      status: 502,
      error: `Outstand rejected the CRM's API key (401). Check OUTSTAND_API_KEY on the server. Details: ${detail}`,
    };
  }
  if (outstandStatus === 403) {
    return {
      status: 502,
      error: `Outstand refused this action (403) — the API key may lack a permission (e.g. conversations:send) or the feature is not enabled for your organization. Details: ${detail}`,
    };
  }
  if ([400, 404, 409, 422, 429].includes(outstandStatus)) {
    return { status: outstandStatus, error: detail };
  }
  return { status: 502, error: detail };
}

/** What the CRM was doing when Outstand refused, so the same status can be explained correctly. */
export type OutstandActionContext = 'comment_reply' | 'private_reply' | 'dm_reply' | 'import' | 'comment_moderation';

/**
 * Turns an Outstand failure into a stable code the web app can explain, with a next step.
 * Never returns 401: the web app treats 401 as "signed out of the CRM".
 */
export function classifyOutstandError(
  outstandStatus: number,
  details: any,
  outstandMessage: string,
  context?: OutstandActionContext
): { status: number; code: string; error: string } {
  const code = typeof details?.code === 'string' ? details.code : '';
  const detail = outstandMessage || `Outstand request failed (${outstandStatus})`;

  if (code === 'token_expired') {
    return { status: 409, code: 'token_expired', error: `This page's connection has expired. Reconnect the account, then try again. (${detail})` };
  }
  if (code === 'rate_limited' || outstandStatus === 429) {
    return { status: 429, code: 'rate_limited', error: `The network is limiting this account right now. Wait a few minutes, then try again. (${detail})` };
  }
  if (code === 'platform_unavailable' || outstandStatus === 503) {
    return { status: 503, code: 'platform_unavailable', error: `The network did not respond. Try again in a minute. (${detail})` };
  }
  if (code === 'dm_messaging_disabled') {
    return { status: 409, code: 'dm_messaging_disabled', error: `DM messaging is turned off in Outstand. An Outstand owner can turn it on under Settings > Security. (${detail})` };
  }
  if (outstandStatus === 501) {
    return { status: 422, code: 'comments_not_supported', error: `This network does not allow replying to comments through Outstand. Reply in the app instead. (${detail})` };
  }
  if (code === 'post_not_found') {
    return { status: 404, code: 'post_not_found', error: `This post was deleted or is no longer visible on the network. (${detail})` };
  }
  if (outstandStatus === 404 && context === 'comment_reply') {
    return { status: 409, code: 'post_not_imported', error: `This post is not in the CRM yet. Import today's posts, then reply again. (${detail})` };
  }
  if (outstandStatus === 422 && context === 'dm_reply') {
    return { status: 422, code: 'reply_window_closed', error: `More than 24 hours have passed since the customer's last message, so this chat can't be answered until they write again. (${detail})` };
  }
  if ((outstandStatus === 422 || outstandStatus === 409) && context === 'private_reply') {
    return { status: 409, code: 'private_reply_used', error: `This comment already got its one private reply, or it is older than 7 days. (${detail})` };
  }
  const mapped = mapOutstandErrorForClient(outstandStatus, outstandMessage);
  return { ...mapped, code: outstandStatus === 401 ? 'outstand_auth' : outstandStatus === 403 ? 'permission_denied' : 'outstand_error' };
}

/** Verify X-Outstand-Signature header against raw webhook bytes in constant time. */
export function verifyOutstandSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string | undefined
): boolean {
  if (!secret || !signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }
  const digest = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  const expected = Buffer.from(`sha256=${digest}`, 'utf8');
  const received = Buffer.from(signatureHeader.trim(), 'utf8');
  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
}

/** Check whether scheduled timestamp falls inside Outstand's 30-day scheduling horizon. */
export function isWithinOutstandScheduleHorizon(
  scheduledAtIso: string,
  now: Date = new Date()
): { valid: boolean; isFuture: boolean; withinHorizon: boolean; diffMs: number } {
  const targetMs = Date.parse(scheduledAtIso);
  if (Number.isNaN(targetMs)) {
    return { valid: false, isFuture: false, withinHorizon: false, diffMs: 0 };
  }
  const diffMs = targetMs - now.getTime();
  // Keep a small 5-minute margin under 30 days to avoid clock skew 400 rejections.
  const maxSafeMs = MAX_OUTSTAND_SCHEDULE_MS - 5 * 60 * 1000;
  return {
    valid: true,
    isFuture: diffMs > 30 * 1000,
    withinHorizon: diffMs <= maxSafeMs,
    diffMs,
  };
}

/** Compute whether a Meta conversation is within the 24-hour customer reply window. */
export function computeReplyWindowStatus(
  network: string,
  lastInboundAt?: string | null,
  now: Date = new Date()
): {
  requiresWindow: boolean;
  isWindowOpen: boolean;
  windowExpiresAt: string | null;
  hoursRemaining: number | null;
} {
  const net = (network || '').toLowerCase();
  const requiresWindow = net === 'instagram' || net === 'facebook';
  if (!requiresWindow) {
    return {
      requiresWindow: false,
      isWindowOpen: true,
      windowExpiresAt: null,
      hoursRemaining: null,
    };
  }
  if (!lastInboundAt) {
    return {
      requiresWindow: true,
      isWindowOpen: false,
      windowExpiresAt: null,
      hoursRemaining: 0,
    };
  }
  const lastMs = Date.parse(lastInboundAt);
  if (Number.isNaN(lastMs)) {
    return {
      requiresWindow: true,
      isWindowOpen: false,
      windowExpiresAt: null,
      hoursRemaining: 0,
    };
  }
  const expiresMs = lastMs + META_DM_WINDOW_MS;
  const remainingMs = expiresMs - now.getTime();
  return {
    requiresWindow: true,
    isWindowOpen: remainingMs > 0,
    windowExpiresAt: new Date(expiresMs).toISOString(),
    hoursRemaining: Math.max(0, Math.round((remainingMs / (1000 * 60 * 60)) * 10) / 10),
  };
}

/** Normalize an Outstand /v1/conversations record into the CRM social_conversations column shape. */
export function normalizeRemoteConversation(
  remote: Record<string, any>,
  localAcc?: { id?: string | null; client_id?: string | null; outstand_account_id?: string | null; platform?: string | null } | null
) {
  const outstandAccountId = String(
    remote?.socialAccountId ||
      remote?.social_account_id ||
      remote?.accountId ||
      localAcc?.outstand_account_id ||
      ''
  );
  const outstandConversationId = String(remote?.id || remote?.conversationId || '');
  const participant = remote?.participant || {};
  const rawStatus = String(remote?.status || '').toLowerCase();
  const normalizedStatus = !rawStatus || rawStatus === 'active' ? 'open' : rawStatus;

  const participantUsername =
    remote?.participantUsername ||
    remote?.participant_username ||
    participant?.username ||
    null;

  const participantName =
    remote?.participantDisplayName ||
    remote?.participant_display_name ||
    remote?.participantName ||
    remote?.participant_name ||
    participant?.displayName ||
    participant?.name ||
    participantUsername ||
    null;

  const participantAvatarUrl =
    remote?.participantProfilePicture ||
    remote?.participant_profile_picture ||
    remote?.participantAvatarUrl ||
    participant?.profilePicture ||
    participant?.profilePictureUrl ||
    participant?.avatarUrl ||
    null;

  return {
    outstand_conversation_id: outstandConversationId,
    social_account_uuid: localAcc?.id || null,
    outstand_account_id: outstandAccountId,
    client_id: localAcc?.client_id || null,
    network: String(remote?.network || localAcc?.platform || 'instagram').toLowerCase(),
    participant_id:
      remote?.participantId ||
      remote?.participant_id ||
      participant?.id ||
      null,
    participant_username: participantUsername,
    participant_name: participantName,
    participant_avatar_url: participantAvatarUrl,
    status: normalizedStatus,
    // No unread_count: Outstand reports 0 even for unread threads. The CRM counts unread
    // inbound messages itself after each message sync (see syncMessagesForConversation).
    last_message_preview:
      remote?.lastMessagePreview ||
      remote?.last_message_preview ||
      remote?.lastMessage?.content ||
      null,
    last_message_at:
      remote?.lastMessageAt ||
      remote?.last_message_at ||
      remote?.updatedAt ||
      remote?.updated_at ||
      new Date().toISOString(),
    last_inbound_at:
      remote?.lastInboundAt ||
      remote?.last_inbound_at ||
      remote?.lastInboundMessageAt ||
      null,
    updated_at: new Date().toISOString(),
  };
}

/** Normalize an Outstand message API record or webhook payload into CRM social_messages columns. */
export function normalizeRemoteMessage(
  remote: Record<string, any>,
  conversationUuid: string,
  outstandConversationId: string
) {
  const attachments =
    Array.isArray(remote?.attachments) && remote.attachments.length > 0
      ? remote.attachments
      : Array.isArray(remote?.mediaUrls)
        ? remote.mediaUrls
            .filter((u: unknown) => typeof u === 'string' && u.length > 0)
            .map((url: string) => ({ type: 'media', url }))
        : [];

  const direction = remote?.direction || (remote?.source === 'contact' ? 'inbound' : 'outbound');
  const outstandMsgId = remote?.id
    ? String(remote.id)
    : remote?.messageId
      ? String(remote.messageId)
      : null;

  return {
    conversation_uuid: conversationUuid,
    outstand_conversation_id: outstandConversationId,
    outstand_message_id: outstandMsgId,
    platform_message_id: remote?.platformMessageId || remote?.platform_message_id || null,
    direction,
    source: remote?.source || (direction === 'inbound' ? 'contact' : 'api'),
    status: remote?.status || (direction === 'inbound' ? 'received' : 'sent'),
    content: remote?.content ?? null,
    attachments,
    story_ref: remote?.story || null,
    reaction: remote?.reaction || null,
    error_message: remote?.error || null,
    created_at:
      remote?.platformSentAt ||
      remote?.sentAt ||
      remote?.createdAt ||
      remote?.created_at ||
      new Date().toISOString(),
  };
}

/** Classify a post into post | reel | story | carousel | video cleanly. */
export function classifyPostType(input: {
  contentType?: string | null;
  networkOptions?: Record<string, any> | null;
  mediaUrls?: string[] | null;
  rawPost?: Record<string, any> | null;
}): 'post' | 'reel' | 'story' | 'carousel' | 'video' | 'photo' {
  const raw = input.rawPost || {};
  const opts = input.networkOptions || raw.networkOptions || {};
  const ig = opts.instagram || raw.instagram || {};
  const fb = opts.facebook || raw.facebook || {};

  if (ig.publishAsStory || fb.publishAsStory || input.contentType === 'story') {
    return 'story';
  }
  if (
    fb.publishAsReel ||
    ig.trialReel ||
    ig.reelCoverUrl ||
    ig.shareToFeed !== undefined ||
    raw.mediaProductType === 'REELS' ||
    raw.postType === 'reel' ||
    input.contentType === 'reel'
  ) {
    return 'reel';
  }

  const mediaCount = Array.isArray(input.mediaUrls)
    ? input.mediaUrls.length
    : Array.isArray(raw.containers?.[0]?.media)
      ? raw.containers[0].media.length
      : 0;

  if (mediaCount > 1 || (Array.isArray(fb.childAttachments) && fb.childAttachments.length >= 2)) {
    return 'carousel';
  }
  if (input.contentType === 'photo') return 'photo';

  const firstUrl = input.mediaUrls?.[0] || raw.containers?.[0]?.media?.[0]?.url || '';
  if (/\.(mp4|mov|webm|m4v)(\?|$)/i.test(firstUrl) || raw.mediaType === 'VIDEO') {
    return 'video';
  }
  return 'post';
}

export interface BuildPostInput {
  accounts: string[];
  targetNetworks: string[];
  content?: string;
  firstComment?: string;
  mediaUrls?: string[];
  mediaAltTexts?: Record<string, string>;
  scheduledAt?: string;
  isDraft?: boolean;
  processMedia?: boolean;
  networkOptions?: Record<string, any>;
  /** CRM content type: post, photo, reel or story. Sets the Instagram/Facebook format. */
  contentType?: string;
}

const VIDEO_URL = /\.(mp4|mov|webm|m4v)(\?|#|$)/i;
const IMAGE_URL = /\.(jpe?g|png|webp|gif|heic)(\?|#|$)/i;

/** 'video' or 'image' from a media URL's file extension, or null when it can't be told. */
export function mediaKindFromUrl(url: string): 'video' | 'image' | null {
  if (VIDEO_URL.test(url)) return 'video';
  if (IMAGE_URL.test(url)) return 'image';
  return null;
}

/** Validate and normalize an Outstand createPost payload from CRM Content Hub input. */
export function validateAndBuildOutstandPostPayload(input: BuildPostInput): CreatePostPayload {
  if (!input.accounts || input.accounts.length === 0) {
    throw new OutstandApiError('At least one Outstand social account must be selected', 400);
  }

  const opts = input.networkOptions || {};
  const targets = new Set((input.targetNetworks || []).map((n) => String(n).toLowerCase()));
  const ig: Record<string, any> = { ...(opts.instagram || {}) };
  const fb: Record<string, any> = { ...(opts.facebook || {}) };
  let tt: Record<string, any> | undefined = opts.tiktok ? { ...opts.tiktok } : undefined;

  // The CRM content type picks the format once for every platform; explicit flags still apply.
  const contentType = String(input.contentType || '').toLowerCase();
  if (contentType === 'story') {
    if (targets.has('instagram')) ig.publishAsStory = true;
    if (targets.has('facebook')) fb.publishAsStory = true;
  } else if (contentType === 'reel' && targets.has('facebook') && !fb.publishAsStory) {
    fb.publishAsReel = true;
  }
  const isStory = Boolean(ig.publishAsStory || fb.publishAsStory);

  const mediaItems = (input.mediaUrls || [])
    .filter((u) => typeof u === 'string' && u.trim().length > 0)
    .map((url) => ({
      url: url.trim(),
      altText: !isStory ? input.mediaAltTexts?.[url] || undefined : undefined,
    }));

  const kinds = mediaItems.map((m) => mediaKindFromUrl(m.url));
  const kindsKnown = kinds.every((k) => k !== null);
  const videoCount = kinds.filter((k) => k === 'video').length;
  const isSingleVideo = mediaItems.length === 1 && kinds[0] === 'video';

  if (isStory) {
    if (mediaItems.length !== 1) {
      throw new OutstandApiError(
        'Instagram and Facebook Stories require exactly 1 image or video',
        400
      );
    }
    if (input.firstComment && input.firstComment.trim()) {
      throw new OutstandApiError('First comments are not allowed on Stories', 400);
    }
  }

  // Instagram Reel-only options make Outstand reject photos, carousels and Stories.
  if (ig.shareToFeed === true) delete ig.shareToFeed; // Instagram's default; sending it can only fail.
  if (kindsKnown && (isStory || !isSingleVideo)) {
    for (const key of ['shareToFeed', 'reelCoverUrl', 'reelThumbOffset', 'trialReel']) delete ig[key];
  }
  if (kindsKnown && !isSingleVideo) delete fb.videoCoverUrl;
  if (fb.publishAsReel && !fb.publishAsStory && kindsKnown && !isSingleVideo) {
    throw new OutstandApiError('A Facebook Reel needs exactly one video', 400);
  }

  if (fb.callToAction) {
    const ctaLink = fb.callToAction?.value?.link;
    if (!fb.link || ctaLink !== fb.link) {
      throw new OutstandApiError(
        'Facebook Call-To-Action requires facebook.link matching callToAction.value.link',
        400
      );
    }
    if (mediaItems.length > 0 && !fb.childAttachments) {
      throw new OutstandApiError(
        'Facebook link posts with CTA cannot also carry root media attachments',
        400
      );
    }
  }

  const hasTikTokTarget = [...targets].some((n) => n.startsWith('tiktok'));
  if (hasTikTokTarget) {
    if (isStory || contentType === 'story') {
      throw new OutstandApiError(
        "TikTok doesn't support Stories. Remove the TikTok account or change the content type.",
        400
      );
    }
    if (mediaItems.length === 0) {
      throw new OutstandApiError('TikTok posts require at least 1 video or image (no text-only)', 400);
    }
    if (videoCount > 1 || (videoCount === 1 && mediaItems.length > 1)) {
      throw new OutstandApiError('TikTok posts take one video, or 1 to 35 photos, not a mix', 400);
    }
    if (videoCount === 0 && mediaItems.length > 35) {
      throw new OutstandApiError('TikTok photo posts take at most 35 photos', 400);
    }
    if (input.firstComment && input.firstComment.trim()) {
      throw new OutstandApiError(
        "TikTok posts can't have a first comment. Clear it or remove the TikTok account.",
        400
      );
    }
    if (targets.has('tiktok-business')) {
      // TikTok Business requires these three disclosures and only publishes public posts directly.
      tt = {
        postMode: 'DIRECT_POST',
        privacyLevel: 'PUBLIC_TO_EVERYONE',
        brandOrganicToggle: false,
        brandContentToggle: false,
        isAigc: false,
        ...(tt || {}),
      };
      if (tt.postMode !== 'DIRECT_POST') {
        throw new OutstandApiError(
          'TikTok Business posts publish directly to the profile; saving to the TikTok inbox as a draft is not available',
          400
        );
      }
      if (tt.privacyLevel !== 'PUBLIC_TO_EVERYONE') {
        throw new OutstandApiError('TikTok Business posts are always public', 400);
      }
    }
  }

  if (tt?.postMode === 'DIRECT_POST' && !tt?.privacyLevel) {
    throw new OutstandApiError(
      'TikTok DIRECT_POST requires selecting a privacyLevel',
      400
    );
  }

  const baseCaption = isStory ? '' : (input.content || '').trim();
  const containers: OutstandContainer[] = [
    {
      content: baseCaption,
      ...(mediaItems.length > 0 ? { media: mediaItems } : {}),
    },
  ];

  if (!isStory && input.firstComment && input.firstComment.trim()) {
    containers.push({
      content: input.firstComment.trim(),
    });
  }

  const payload: CreatePostPayload = {
    accounts: input.accounts,
    containers,
    ...(input.isDraft ? { isDraft: true } : {}),
    ...(input.scheduledAt && !input.isDraft ? { scheduledAt: input.scheduledAt } : {}),
    ...(input.processMedia ? { processMedia: true } : {}),
  };

  if (Object.keys(ig).length > 0) payload.instagram = ig;
  if (Object.keys(fb).length > 0) payload.facebook = fb;
  if (tt && Object.keys(tt).length > 0) payload.tiktok = tt;
  for (const key of ['youtube', 'linkedin', 'threads', 'pinterest', 'google_business', 'x', 'bluesky', 'reddit', 'vimeo'] as const) {
    if (opts[key] && Object.keys(opts[key]).length > 0) {
      payload[key] = opts[key];
    }
  }

  return payload;
}

function getApiKey(): string {
  const key = process.env.OUTSTAND_API_KEY?.trim();
  if (!key) {
    throw new OutstandApiError(
      'OUTSTAND_API_KEY is not configured in the backend environment',
      500
    );
  }
  return key;
}

function formatQuery(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      sp.append(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function outstandFetch<T = any>(
  method: string,
  path: string,
  options?: {
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined | null>;
    retries?: number;
  }
): Promise<T> {
  const url = `${OUTSTAND_BASE_URL}${path}${formatQuery(options?.query)}`;
  const retries = options?.retries ?? (method === 'GET' ? 2 : 0);

  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      res = await fetch(url, {
        method,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${getApiKey()}`,
          ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (networkErr) {
      clearTimeout(timer);
      if (attempt < retries) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
      throw networkErr;
    }
    clearTimeout(timer);

    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = rawText;
    }

    if (res.ok) {
      return parsed as T;
    }

    const shouldRetry =
      attempt < retries && (res.status === 429 || (res.status >= 500 && res.status < 600));
    if (shouldRetry) {
      const retryAfterSec = Number(res.headers.get('retry-after') || '0');
      const delayMs = retryAfterSec > 0 ? retryAfterSec * 1000 : 500 * Math.pow(2, attempt);
      await sleep(Math.min(delayMs, 4000));
      continue;
    }

    const errorDetail =
      parsed?.error && typeof parsed.error === 'string'
        ? parsed.error
        : parsed?.message ||
          (Array.isArray(parsed?.error) ? JSON.stringify(parsed.error) : rawText) ||
          `Outstand API request failed (${res.status})`;
    throw new OutstandApiError(errorDetail, res.status, parsed);
  }

  throw new OutstandApiError('Outstand API request exhausted retries', 502);
}

/** Extract OAuth authorization URL across camelCase and snake_case Outstand responses. */
export function extractOutstandAuthUrl(resp: any): string | null {
  const candidate =
    resp?.authUrl ||
    resp?.auth_url ||
    resp?.url ||
    resp?.data?.authUrl ||
    resp?.data?.auth_url ||
    resp?.data?.url;
  return typeof candidate === 'string' && candidate.startsWith('http') ? candidate : null;
}

const NETWORK_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
  threads: 'Threads',
  pinterest: 'Pinterest',
  google_business: 'Google Business Profile',
  bluesky: 'Bluesky',
};

/** Human name for an Outstand network key, for error messages. */
export function networkLabel(network: string): string {
  const key = String(network || '').toLowerCase();
  return NETWORK_LABELS[key] || key || 'This network';
}

/**
 * Networks that can stand in when the requested one is not configured in Outstand.
 * TikTok Business (Outstand Managed Keys) connects personal and business TikTok accounts alike.
 */
const NETWORK_FALLBACKS: Record<string, string[]> = {
  tiktok: ['tiktok-business'],
};

/** Network keys configured for the organization, from GET /v1/social-networks. */
export function configuredNetworkNames(resp: any): string[] {
  const list: any[] = Array.isArray(resp) ? resp : resp?.data || resp?.networks || [];
  return [
    ...new Set(list.map((n) => String(n?.network || '').toLowerCase()).filter(Boolean)),
  ];
}

/** The configured network to use for a connection request, or null when none can serve it. */
export function resolveConfiguredNetwork(requested: string, configured: string[]): string | null {
  const want = String(requested || '').toLowerCase();
  if (!want) return null;
  if (configured.includes(want)) return want;
  for (const alt of NETWORK_FALLBACKS[want] || []) {
    if (configured.includes(alt)) return alt;
  }
  return null;
}

/**
 * Outstand posts carry no "imported" flag. An imported post was published on the platform well before
 * Outstand created its record; posts created through Outstand are created before (or as) they publish.
 */
export function isImportedOutstandPost(post: any, accountDest?: any): boolean {
  if (post?.source === 'imported' || post?.isImported) return true;
  const publishedMs = Date.parse(accountDest?.publishedAt || post?.publishedAt || '');
  const createdMs = Date.parse(post?.createdAt || '');
  if (!Number.isFinite(publishedMs) || !Number.isFinite(createdMs)) return false;
  return createdMs - publishedMs > 10 * 60 * 1000;
}

function sameStoredValue(key: string, stored: any, next: any): boolean {
  if (key.endsWith('_at')) {
    const a = stored ? Date.parse(String(stored)) : NaN;
    const b = next ? Date.parse(String(next)) : NaN;
    if (Number.isFinite(a) || Number.isFinite(b)) return a === b;
  }
  return String(stored ?? '') === String(next ?? '');
}

/** True when saving `row` would change any column of the stored conversation. */
export function conversationRowChanged(existing: Record<string, any>, row: Record<string, any>): boolean {
  return Object.keys(row).some((key) => !sameStoredValue(key, existing[key], row[key]));
}

/** True when Outstand reports a newer message than the stored conversation. */
export function conversationActivityChanged(existing: Record<string, any>, row: Record<string, any>): boolean {
  return ['last_message_at', 'last_message_preview'].some(
    (key) => !sameStoredValue(key, existing[key], row[key])
  );
}

export const outstandClient = {
  getUsage: () => outstandFetch('GET', '/account/usage'),

  listNetworks: () => outstandFetch('GET', '/social-networks'),

  getAuthUrl: (
    network: string,
    body: {
      redirect_uri?: string;
      scopes?: string;
      tenant_id?: string;
      force_account_selection?: boolean;
    }
  ) =>
    outstandFetch('POST', `/social-networks/${encodeURIComponent(network)}/auth-url`, {
      retries: 1,
      body: {
        force_account_selection: true,
        ...body,
        ...(network === 'instagram' && !body.scopes ? { scopes: INSTAGRAM_ALL_SCOPES } : {}),
      },
    }),

  getPendingAccounts: (sessionToken: string) =>
    outstandFetch('GET', `/social-accounts/pending/${encodeURIComponent(sessionToken)}`),

  finalizePendingAccounts: (sessionToken: string, accountIds: string[]) =>
    outstandFetch('POST', `/social-accounts/pending/${encodeURIComponent(sessionToken)}/finalize`, {
      body: { selectedPageIds: accountIds },
    }),

  listSocialAccounts: (query?: { tenantId?: string; network?: string }) =>
    outstandFetch('GET', '/social-accounts', { query }),

  deleteSocialAccount: (id: string) =>
    outstandFetch('DELETE', `/social-accounts/${encodeURIComponent(id)}`),

  importAccountPosts: (
    id: string,
    body: { since?: string; until?: string; limit?: number }
  ) =>
    outstandFetch('POST', `/social-accounts/${encodeURIComponent(id)}/imports`, { body }),

  listImportJobs: (id: string) =>
    outstandFetch('GET', `/social-accounts/${encodeURIComponent(id)}/imports`),

  getAccountMetrics: (id: string, query?: { since?: number; until?: number }) =>
    outstandFetch('GET', `/social-accounts/${encodeURIComponent(id)}/metrics`, { query }),

  getAudienceDemographics: (
    id: string,
    query: { audience?: 'followers' | 'engaged'; breakdown?: string; timeframe?: string }
  ) =>
    outstandFetch('GET', `/social-accounts/${encodeURIComponent(id)}/audience-demographics`, {
      query,
    }),

  createPost: (payload: CreatePostPayload) =>
    outstandFetch('POST', '/posts', { body: payload }),

  listPosts: (query?: {
    tenant_id?: string;
    social_account_id?: string;
    created_after?: string;
    created_before?: string;
    scheduled_after?: string;
    scheduled_before?: string;
    limit?: number;
    offset?: number;
  }) => outstandFetch('GET', '/posts', { query }),

  getPost: (id: string) =>
    outstandFetch('GET', `/posts/${encodeURIComponent(id)}`),

  updatePost: (id: string, payload: Partial<CreatePostPayload>) =>
    outstandFetch('PATCH', `/posts/${encodeURIComponent(id)}`, { body: payload }),

  cancelOrDeletePost: (id: string) =>
    outstandFetch('DELETE', `/posts/${encodeURIComponent(id)}`),

  deleteRemotePost: (id: string, body?: Record<string, any>) =>
    outstandFetch('DELETE', `/posts/${encodeURIComponent(id)}/remote`, { body }),

  getPostAnalytics: (id: string, includeRetention = false) =>
    outstandFetch('GET', `/posts/${encodeURIComponent(id)}/analytics`, {
      query: includeRetention ? { include: 'retention' } : undefined,
    }),

  async uploadMediaBuffer(
    buffer: Buffer,
    filename: string,
    contentType: string
  ): Promise<{ id: string; url: string }> {
    const uploadInit: any = await outstandFetch('POST', '/media/upload', {
      body: {
        filename,
        contentType,
        fileSize: buffer.byteLength,
      },
    });
    const mediaData = uploadInit?.data || uploadInit;
    const uploadUrl = mediaData?.upload_url || mediaData?.uploadUrl;
    const mediaId = mediaData?.id;
    if (!uploadUrl || !mediaId) {
      throw new OutstandApiError('Invalid media upload initialization response from Outstand', 502, uploadInit);
    }

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(buffer),
    });
    if (!putRes.ok) {
      throw new OutstandApiError(`Presigned media upload failed (${putRes.status})`, 502);
    }

    const confirmed: any = await outstandFetch(
      'POST',
      `/media/${encodeURIComponent(mediaId)}/confirm`
    );
    const confirmedData = confirmed?.data || confirmed;
    const publicUrl = confirmedData?.url || mediaData?.url;
    if (!publicUrl) {
      throw new OutstandApiError('Outstand confirm media upload did not return a URL', 502, confirmed);
    }
    return { id: String(mediaId), url: String(publicUrl) };
  },

  listConversations: (query?: {
    social_account_id?: string;
    network?: string;
    status?: string;
    cursor?: string;
    limit?: number;
  }) => outstandFetch('GET', '/conversations', { query }),

  startConversation: (body: {
    social_account_id: string;
    content: string;
    instagram?: {
      comment_id: string;
      author_id: string;
      quick_replies?: Array<{ title: string; id: string }>;
      buttons?: Array<Record<string, any>>;
    };
    facebook?: { comment_id: string };
    x?: { user_id?: string; username?: string; comment_id?: string };
    bluesky?: { handle?: string; did?: string };
  }) => outstandFetch('POST', '/conversations', { body }),

  listConversationMessages: (
    conversationId: string,
    query?: { direction?: string; cursor?: string; limit?: number }
  ) =>
    outstandFetch('GET', `/conversations/${encodeURIComponent(conversationId)}/messages`, {
      query,
    }),

  sendConversationMessage: (
    conversationId: string,
    body: {
      content?: string;
      media_urls?: string[];
      scheduled_at?: string;
      instagram?: {
        quick_replies?: Array<{ title: string; id: string }>;
        buttons?: Array<Record<string, any>>;
        reply_to?: string;
        tag?: 'HUMAN_AGENT';
      };
    }
  ) =>
    outstandFetch('POST', `/conversations/${encodeURIComponent(conversationId)}/messages`, {
      body,
    }),

  markConversationRead: (conversationId: string) =>
    outstandFetch('POST', `/conversations/${encodeURIComponent(conversationId)}/read`),

  reactToMessage: (conversationId: string, messageId: string, emoji: string) =>
    outstandFetch(
      'POST',
      `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
      { body: { emoji } }
    ),

  removeMessageReaction: (conversationId: string, messageId: string) =>
    outstandFetch(
      'DELETE',
      `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`
    ),

  getPostReplies: (
    postId: string,
    query: {
      network: string;
      username?: string;
      include_replies?: boolean;
      resolve_author_names?: boolean;
    }
  ) => outstandFetch('GET', `/posts/${encodeURIComponent(postId)}/replies`, { query }),

  createPostReply: (
    postId: string,
    body: {
      content: string;
      platform_post_id?: string;
      account_username?: string;
      parent_comment_id?: string;
    }
  ) => outstandFetch('POST', `/posts/${encodeURIComponent(postId)}/replies`, { body }),

  hideInstagramComment: (
    postId: string,
    commentId: string,
    body: { hidden: boolean; platform_post_id?: string; account_username?: string }
  ) =>
    outstandFetch(
      'PATCH',
      `/instagram/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { body }
    ),

  hideThreadsReply: (
    postId: string,
    replyId: string,
    body: { hidden: boolean; platform_post_id?: string; account_username?: string }
  ) =>
    outstandFetch(
      'PATCH',
      `/threads/posts/${encodeURIComponent(postId)}/replies/${encodeURIComponent(replyId)}`,
      { body }
    ),

  deleteComment: (postId: string, replyId: string) =>
    outstandFetch(
      'DELETE',
      `/posts/${encodeURIComponent(postId)}/replies/${encodeURIComponent(replyId)}`
    ),
};
