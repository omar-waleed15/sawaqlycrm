import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  verifyOutstandSignature,
  isWithinOutstandScheduleHorizon,
  computeReplyWindowStatus,
  classifyPostType,
  validateAndBuildOutstandPostPayload,
  normalizeRemoteConversation,
  normalizeRemoteMessage,
  extractOutstandAuthUrl,
  mapOutstandErrorForClient,
  sanitizeOutstandId,
  pickPreferredOutstandAccount,
  groupRemoteAccountsByPage,
  resolveAccountIdentity,
  configuredNetworkNames,
  resolveConfiguredNetwork,
  networkLabel,
  mediaKindFromUrl,
  isImportedOutstandPost,
  conversationRowChanged,
  conversationActivityChanged,
  classifyOutstandError,
} from '../dist/services/outstandClient.js';
import {
  buildMonthWindows,
  computePctDelta,
  computePostEngagementRate,
  rankTopPosts,
  computeFormatPerformance,
  buildMonthlyProgressSeries,
  mapPostAnalyticsToColumns,
} from '../dist/services/socialAnalyticsHelpers.js';

test('verifyOutstandSignature accepts valid HMAC-SHA256 hex digest and rejects tampering', () => {
  const secret = 'test_outstand_secret_123';
  const rawBody = Buffer.from('{"event":"message.received","data":{"id":1}}', 'utf8');
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyOutstandSignature(rawBody, sig, secret), true);
  assert.equal(verifyOutstandSignature(Buffer.from('tampered', 'utf8'), sig, secret), false);
  assert.equal(verifyOutstandSignature(rawBody, 'sha256=deadbeef', secret), false);
  assert.equal(verifyOutstandSignature(rawBody, undefined, secret), false);
});

test('isWithinOutstandScheduleHorizon classifies <=30d vs >30d cleanly', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const inTenDays = new Date('2026-12-11T12:00:00.000Z').toISOString();
  const inFortyDays = new Date('2027-01-10T12:00:00.000Z').toISOString();
  const inPast = new Date('2026-11-25T12:00:00.000Z').toISOString();

  const ok = isWithinOutstandScheduleHorizon(inTenDays, now);
  assert.equal(ok.valid, true);
  assert.equal(ok.isFuture, true);
  assert.equal(ok.withinHorizon, true);

  const beyond = isWithinOutstandScheduleHorizon(inFortyDays, now);
  assert.equal(beyond.valid, true);
  assert.equal(beyond.isFuture, true);
  assert.equal(beyond.withinHorizon, false);

  const past = isWithinOutstandScheduleHorizon(inPast, now);
  assert.equal(past.isFuture, false);
});

test('computeReplyWindowStatus enforces 24h Meta window on IG/FB and skips X', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const recentInbound = '2026-12-01T00:00:00.000Z'; // 12h ago
  const expiredInbound = '2026-11-30T10:00:00.000Z'; // 26h ago

  const igOpen = computeReplyWindowStatus('instagram', recentInbound, now);
  assert.equal(igOpen.requiresWindow, true);
  assert.equal(igOpen.isWindowOpen, true);
  assert.equal(igOpen.hoursRemaining, 12);

  const fbExpired = computeReplyWindowStatus('facebook', expiredInbound, now);
  assert.equal(fbExpired.requiresWindow, true);
  assert.equal(fbExpired.isWindowOpen, false);
  assert.equal(fbExpired.hoursRemaining, 0);

  const xNoWindow = computeReplyWindowStatus('x', null, now);
  assert.equal(xNoWindow.requiresWindow, false);
  assert.equal(xNoWindow.isWindowOpen, true);
});

test('classifyPostType distinguishes stories, reels, carousels, and regular posts', () => {
  assert.equal(classifyPostType({ networkOptions: { instagram: { publishAsStory: true } } }), 'story');
  assert.equal(classifyPostType({ networkOptions: { facebook: { publishAsReel: true } } }), 'reel');
  assert.equal(classifyPostType({ mediaUrls: ['https://a.com/1.jpg', 'https://a.com/2.jpg'] }), 'carousel');
  assert.equal(classifyPostType({ mediaUrls: ['https://a.com/clip.mp4'] }), 'video');
  assert.equal(classifyPostType({ contentType: 'post', mediaUrls: ['https://a.com/photo.jpg'] }), 'post');
});

test('validateAndBuildOutstandPostPayload validates Stories, TikTok DIRECT_POST, and FB CTAs', () => {
  // Valid Instagram Story with 1 media and omitted caption
  const story = validateAndBuildOutstandPostPayload({
    accounts: ['acc1'],
    targetNetworks: ['instagram'],
    content: 'Ignored caption',
    mediaUrls: ['https://cdn.example.com/story.jpg'],
    networkOptions: { instagram: { publishAsStory: true } },
  });
  assert.equal(story.containers?.[0]?.content, '');
  assert.equal(story.containers?.length, 1);

  // Story with 2 images must throw
  assert.throws(() =>
    validateAndBuildOutstandPostPayload({
      accounts: ['acc1'],
      targetNetworks: ['instagram'],
      mediaUrls: ['https://a.com/1.jpg', 'https://a.com/2.jpg'],
      networkOptions: { instagram: { publishAsStory: true } },
    })
  );

  // TikTok DIRECT_POST without privacyLevel must throw
  assert.throws(() =>
    validateAndBuildOutstandPostPayload({
      accounts: ['acc1'],
      targetNetworks: ['tiktok'],
      mediaUrls: ['https://a.com/vid.mp4'],
      networkOptions: { tiktok: { postMode: 'DIRECT_POST' } },
    })
  );

  // Multi-container first comment builds properly
  const withComment = validateAndBuildOutstandPostPayload({
    accounts: ['acc1', 'acc2'],
    targetNetworks: ['facebook', 'instagram'],
    content: 'Main caption',
    firstComment: '#agency #sawaqly',
    mediaUrls: ['https://a.com/1.jpg'],
  });
  assert.equal(withComment.containers?.length, 2);
  assert.equal(withComment.containers?.[1]?.content, '#agency #sawaqly');
});

test('normalizeRemoteConversation maps Outstand /v1/conversations schema cleanly', () => {
  const mapped = normalizeRemoteConversation(
    {
      id: '9dyJS',
      socialAccountId: 'yuq3j',
      network: 'facebook',
      participantId: 'psid_9988',
      participantUsername: null,
      participantDisplayName: 'Ahmed Customer',
      participantProfilePicture: 'https://cdn.example.com/ahmed.jpg',
      status: 'active',
      unreadCount: 3,
      lastMessageAt: '2026-12-02T10:00:00.000Z',
      lastInboundAt: '2026-12-02T09:59:00.000Z',
    },
    { id: 'uuid-acc-1', client_id: 'uuid-client-1', outstand_account_id: 'yuq3j', platform: 'facebook' }
  );

  assert.equal(mapped.outstand_conversation_id, '9dyJS');
  assert.equal(mapped.social_account_uuid, 'uuid-acc-1');
  assert.equal(mapped.client_id, 'uuid-client-1');
  assert.equal(mapped.outstand_account_id, 'yuq3j');
  assert.equal(mapped.participant_id, 'psid_9988');
  assert.equal(mapped.participant_name, 'Ahmed Customer');
  assert.equal(mapped.participant_avatar_url, 'https://cdn.example.com/ahmed.jpg');
  assert.equal(mapped.status, 'open');
  // Outstand's unreadCount is not trusted (it stays 0); the CRM counts unread messages itself.
  assert.equal(mapped.unread_count, undefined);
  assert.equal(mapped.last_inbound_at, '2026-12-02T09:59:00.000Z');
});

test('normalizeRemoteMessage supports both REST API messages and webhook messageId/sentAt fields', () => {
  const webhookMsg = normalizeRemoteMessage(
    {
      messageId: 'k2Lm8',
      direction: 'inbound',
      content: 'Salam, price?',
      sentAt: '2026-12-02T10:01:00.000Z',
      mediaUrls: ['https://cdn.example.com/photo.jpg'],
    },
    'conv-uuid-1',
    '9dyJS'
  );

  assert.equal(webhookMsg.outstand_message_id, 'k2Lm8');
  assert.equal(webhookMsg.conversation_uuid, 'conv-uuid-1');
  assert.equal(webhookMsg.direction, 'inbound');
  assert.equal(webhookMsg.content, 'Salam, price?');
  assert.equal(webhookMsg.created_at, '2026-12-02T10:01:00.000Z');
  assert.deepEqual(webhookMsg.attachments, [{ type: 'media', url: 'https://cdn.example.com/photo.jpg' }]);
});

test('extractOutstandAuthUrl resolves snake_case data.auth_url and camelCase variants', () => {
  assert.equal(
    extractOutstandAuthUrl({ success: true, data: { auth_url: 'https://www.outstand.so/app/oauth' } }),
    'https://www.outstand.so/app/oauth'
  );
  assert.equal(
    extractOutstandAuthUrl({ authUrl: 'https://www.outstand.so/camel' }),
    'https://www.outstand.so/camel'
  );
  assert.equal(extractOutstandAuthUrl({ success: true, data: {} }), null);
});

test('buildMonthWindows builds ordered calendar month ranges with completed flags', () => {
  const now = new Date('2026-12-03T12:00:00.000Z');
  const wins = buildMonthWindows(3, now);
  assert.equal(wins.length, 3);
  assert.equal(wins[0].monthKey, '2026-10');
  assert.equal(wins[0].isCompleted, true);
  assert.equal(wins[0].monthEnd, '2026-10-31');
  assert.equal(wins[1].monthKey, '2026-11');
  assert.equal(wins[1].isCompleted, true);
  assert.equal(wins[2].monthKey, '2026-12');
  assert.equal(wins[2].isCompleted, false);
});

test('computePctDelta and computePostEngagementRate calculate clean percentages', () => {
  assert.equal(computePctDelta(150, 100), 50);
  assert.equal(computePctDelta(75, 100), -25);
  assert.equal(computePctDelta(50, 0), null);
  assert.equal(computePctDelta(0, 0), 0);

  assert.equal(
    computePostEngagementRate({
      like_count: 80,
      comments_count: 10,
      shares_count: 5,
      saves_count: 5,
      reach: 1000,
    }),
    10
  );
  assert.equal(computePostEngagementRate({ engagement_rate: 4.567 }), 4.57);
});

test('rankTopPosts & computeFormatPerformance isolate winners per account and benchmark formats', () => {
  const samplePosts = [
    { id: '1', account_id: 'fb_1', platform: 'facebook', post_type: 'reel', status: 'published', views_count: 5000, reach: 4000, like_count: 120, comments_count: 10, shares_count: 15, saves_count: 5, posted_at: '2026-12-01' },
    { id: '2', account_id: 'fb_1', platform: 'facebook', post_type: 'post', status: 'published', views_count: 800, reach: 600, like_count: 20, comments_count: 2, shares_count: 0, saves_count: 0, posted_at: '2026-12-02' },
    { id: '3', account_id: 'ig_1', platform: 'instagram', post_type: 'reel', status: 'published', views_count: 12000, reach: 9000, like_count: 600, comments_count: 40, shares_count: 80, saves_count: 180, posted_at: '2026-12-02' },
    { id: '4', account_id: 'ig_1', platform: 'instagram', post_type: 'post', status: 'deleted', views_count: 999999, reach: 1, like_count: 0, comments_count: 0, shares_count: 0, saves_count: 0, posted_at: '2026-12-02' },
  ];

  const ranked = rankTopPosts(samplePosts, 'views', 2, 5);
  assert.equal(ranked.topCombined.length, 3);
  assert.equal(ranked.topCombined[0].id, '3');
  assert.equal(ranked.topByAccount.fb_1[0].id, '1');
  assert.equal(ranked.topByAccount.ig_1.length, 1);

  const formats = computeFormatPerformance(samplePosts);
  assert.equal(formats[0].post_type, 'reel');
  assert.equal(formats[0].avg_views, 8500);
});

test('buildMonthlyProgressSeries merges monthly rows with MoM deltas across platforms', () => {
  const series = buildMonthlyProgressSeries(
    ['2026-10', '2026-11'],
    [
      { account_id: 'fb_1', platform: 'facebook', month_key: '2026-10', views: 1000, reach: 800, total_interactions: 40, followers_count: 500, posts_count: 4, reels_count: 2, stories_count: 0 },
      { account_id: 'fb_1', platform: 'facebook', month_key: '2026-11', views: 2000, reach: 1600, total_interactions: 120, followers_count: 600, posts_count: 5, reels_count: 3, stories_count: 0 },
      { account_id: 'ig_1', platform: 'instagram', month_key: '2026-11', views: 1000, reach: 900, total_interactions: 80, followers_count: 400, posts_count: 2, reels_count: 2, stories_count: 0 },
    ],
    [],
    [
      { outstand_account_id: 'fb_1', platform: 'facebook' },
      { outstand_account_id: 'ig_1', platform: 'instagram' },
    ]
  );

  assert.equal(series.combined[1].views, 3000);
  assert.equal(series.combined[1].mom.views_pct, 200);
  assert.equal(series.byPlatform.facebook[1].mom.views_pct, 100);
  assert.equal(series.byAccount.ig_1[1].views, 1000);
});

test('mapOutstandErrorForClient never forwards Outstand 401/403 as a CRM auth failure', () => {
  const unauth = mapOutstandErrorForClient(401, 'Invalid API key');
  assert.equal(unauth.status, 502);
  assert.match(unauth.error, /OUTSTAND_API_KEY/);
  assert.match(unauth.error, /Invalid API key/);

  const forbidden = mapOutstandErrorForClient(403, 'HUMAN_AGENT tag not enabled');
  assert.equal(forbidden.status, 502);
  assert.match(forbidden.error, /HUMAN_AGENT tag not enabled/);

  assert.deepEqual(mapOutstandErrorForClient(422, 'Outside messaging window'), {
    status: 422,
    error: 'Outside messaging window',
  });
  assert.equal(mapOutstandErrorForClient(429, 'Slow down').status, 429);
  assert.equal(mapOutstandErrorForClient(500, 'boom').status, 502);
  assert.equal(mapOutstandErrorForClient(503, '').error, 'Outstand request failed (503)');
});

test('normalizeRemoteMessage maps a live Outstand inbound DM (Facebook shape)', () => {
  const remote = {
    id: '1gH5G',
    conversationId: 'adWKb',
    platformMessageId: 'm_abc',
    direction: 'inbound',
    source: 'contact',
    content: 'hello',
    mediaUrls: [],
    status: 'received',
    error: null,
    platformSentAt: '2026-12-09T21:33:51.373Z',
    createdAt: '2026-12-09T21:33:55.367Z',
    attachments: [],
    story: null,
    reaction: null,
  };
  const row = normalizeRemoteMessage(remote, 'conv-uuid', 'adWKb');
  assert.equal(row.outstand_message_id, '1gH5G');
  assert.equal(row.conversation_uuid, 'conv-uuid');
  assert.equal(row.direction, 'inbound');
  assert.equal(row.status, 'received');
  assert.equal(row.content, 'hello');
  assert.equal(row.platform_message_id, 'm_abc');
  assert.equal(row.created_at, '2026-12-09T21:33:51.373Z');
  assert.deepEqual(row.attachments, []);
});

test('normalizeRemoteMessage turns a pending outbound send into CRM columns', () => {
  const row = normalizeRemoteMessage(
    {
      id: 'out1',
      direction: 'outbound',
      source: 'api',
      status: 'pending',
      content: 'Thanks!',
      mediaUrls: ['https://cdn.example.com/a.jpg'],
      attachments: [],
      createdAt: '2026-12-09T22:00:00.000Z',
    },
    'conv-uuid',
    'adWKb'
  );
  assert.equal(row.direction, 'outbound');
  assert.equal(row.status, 'pending');
  assert.deepEqual(row.attachments, [{ type: 'media', url: 'https://cdn.example.com/a.jpg' }]);
  assert.equal('mediaUrls' in row, false);
});

// Shapes below mirror live Outstand records: the same Facebook page connected twice.
const lamsaOriginal = {
  id: 'TB2Z1', network: 'facebook', network_unique_id: '181559149286452',
  network_webhook_reference_id: null, isActive: 1, createdAt: '2026-12-01T15:21:14.083Z', nickname: 'Lamsa Furniture',
};
const lamsaReconnected = {
  id: 'Bpbrn', network: 'facebook', network_unique_id: '181559149286452',
  network_webhook_reference_id: '181559149286452', isActive: 1, createdAt: '2026-12-09T21:21:55.362Z', nickname: 'Lamsa Furniture',
};
const otherPage = {
  id: 'FjKVZ', network: 'facebook', network_unique_id: '109837058131288',
  network_webhook_reference_id: '109837058131288', isActive: 1, createdAt: '2026-12-09T21:21:55.362Z',
};

test('sanitizeOutstandId accepts opaque ids and rejects filter-injection characters', () => {
  assert.equal(sanitizeOutstandId('Bpbrn'), 'Bpbrn');
  assert.equal(sanitizeOutstandId(' 181559149286452 '), '181559149286452');
  assert.equal(sanitizeOutstandId('a,b'), null);
  assert.equal(sanitizeOutstandId('x}.or(id.eq.1'), null);
  assert.equal(sanitizeOutstandId(''), null);
  assert.equal(sanitizeOutstandId(undefined), null);
});

test('groupRemoteAccountsByPage puts both Outstand records of one page together', () => {
  const groups = groupRemoteAccountsByPage([lamsaOriginal, otherPage, lamsaReconnected]);
  assert.equal(groups.length, 2);
  const lamsa = groups.find((g) => g.pageId === '181559149286452');
  assert.deepEqual(lamsa.accounts.map((a) => a.id).sort(), ['Bpbrn', 'TB2Z1']);
  assert.equal(lamsa.pageKey, 'facebook:181559149286452');
  assert.equal(lamsa.preferred.id, 'Bpbrn', 'webhook-wired record is preferred');
});

test('pickPreferredOutstandAccount prefers active, then webhook-wired, then newest', () => {
  const inactiveHooked = { ...lamsaReconnected, id: 'dead', isActive: 0 };
  assert.equal(pickPreferredOutstandAccount([inactiveHooked, lamsaOriginal]).id, 'TB2Z1');
  const newerNoHook = { ...lamsaOriginal, id: 'newer', createdAt: '2026-12-10T00:00:00.000Z' };
  assert.equal(pickPreferredOutstandAccount([lamsaOriginal, newerNoHook]).id, 'newer');
  assert.equal(pickPreferredOutstandAccount([]), null);
});

test('resolveAccountIdentity keeps the existing primary and turns the reconnect into an alias', () => {
  const kept = resolveAccountIdentity('TB2Z1', [lamsaOriginal, lamsaReconnected]);
  assert.deepEqual(kept, { primaryId: 'TB2Z1', aliases: ['Bpbrn'], promotedFrom: null });

  // Old record deleted in Outstand: promote the remaining one and report what to re-key.
  const promoted = resolveAccountIdentity('TB2Z1', [lamsaReconnected]);
  assert.deepEqual(promoted, { primaryId: 'Bpbrn', aliases: [], promotedFrom: 'TB2Z1' });

  // Brand-new page: preferred record becomes primary.
  const fresh = resolveAccountIdentity(null, [lamsaOriginal, lamsaReconnected]);
  assert.deepEqual(fresh, { primaryId: 'Bpbrn', aliases: ['TB2Z1'], promotedFrom: null });
});

test('mapPostAnalyticsToColumns stores unavailable Facebook reach/shares as null and uses reactions', () => {
  // Live Lamsa Furniture photo post: Meta reports 0 unique viewers despite 255 views; shares unavailable.
  const cols = mapPostAnalyticsToColumns({
    social_account: { id: 'TB2Z1', network: 'facebook' },
    metrics: {
      likes: 3, reach: 0, shares: null, comments: 2, impressions: 255, engagement_rate: null,
      platform_specific: { likes: 3, reactions_total: 5, unavailable_fields: ['shares'], insights: { post_media_view: 255 } },
    },
  });
  assert.equal(cols.reach, null);
  assert.equal(cols.shares_count, null);
  assert.equal(cols.saves_count, null);
  assert.equal(cols.like_count, 5);
  assert.equal(cols.comments_count, 2);
  assert.equal(cols.views_count, 255);
  assert.equal(cols.impressions, 255);
  assert.equal(cols.engagement_rate, null);
});

test('mapPostAnalyticsToColumns keeps real values and reel watch metrics', () => {
  const reel = mapPostAnalyticsToColumns({
    social_account: { id: 'TB2Z1', network: 'facebook' },
    metrics: {
      likes: 2, reach: 0, views: 931, shares: null, replays: 494, comments: 2, impressions: 1425,
      total_plays: 1425, total_watch_time_ms: 5904989, average_watch_time_ms: 6363, followers_gained: 0,
      platform_specific: { reactions_total: 5, unavailable_fields: ['shares'], video: { is_reel: true } },
    },
  });
  assert.equal(reel.views_count, 931);
  assert.equal(reel.total_plays, 1425);
  assert.equal(reel.replays, 494);
  assert.equal(reel.avg_watch_time_ms, 6363);
  assert.equal(reel.followers_gained, 0);
  assert.equal(reel.reach, null);

  // Instagram: reach and saves are real numbers, likes stay likes.
  const ig = mapPostAnalyticsToColumns({
    social_account: { id: 'x', network: 'instagram' },
    metrics: { likes: 40, reach: 1200, views: 3000, shares: 4, saves: 7, comments: 3, platform_specific: { reactions_total: 99 } },
  });
  assert.equal(ig.reach, 1200);
  assert.equal(ig.like_count, 40);
  assert.equal(ig.shares_count, 4);
  assert.equal(ig.saves_count, 7);

  // A genuine zero reach on a post with no views stays 0.
  const quiet = mapPostAnalyticsToColumns({ social_account: { network: 'instagram' }, metrics: { reach: 0, views: 0, likes: 0 } });
  assert.equal(quiet.reach, 0);
});

// Mirrors the organization's live GET /v1/social-networks response (Managed Keys only).
const liveNetworks = {
  success: true,
  data: ['threads', 'bluesky', 'linkedin', 'youtube', 'instagram', 'facebook', 'tiktok-business', 'pinterest'].map(
    (network, i) => ({ id: `n${i}`, network, is_managed_key: true })
  ),
  count: 8,
};

test('configuredNetworkNames reads network keys from the Outstand list response', () => {
  const names = configuredNetworkNames(liveNetworks);
  assert.equal(names.length, 8);
  assert.ok(names.includes('tiktok-business'));
  assert.ok(!names.includes('tiktok'));
  assert.deepEqual(configuredNetworkNames([{ network: 'X' }, { network: 'x' }]), ['x']);
  assert.deepEqual(configuredNetworkNames(null), []);
});

test('resolveConfiguredNetwork sends TikTok through TikTok Business and rejects unconfigured networks', () => {
  const names = configuredNetworkNames(liveNetworks);
  assert.equal(resolveConfiguredNetwork('tiktok', names), 'tiktok-business');
  assert.equal(resolveConfiguredNetwork('TikTok', names), 'tiktok-business');
  assert.equal(resolveConfiguredNetwork('tiktok-business', names), 'tiktok-business');
  assert.equal(resolveConfiguredNetwork('instagram', names), 'instagram');
  assert.equal(resolveConfiguredNetwork('x', names), null);
  assert.equal(resolveConfiguredNetwork('google_business', names), null);
  assert.equal(resolveConfiguredNetwork('', names), null);
  // An organization with its own TikTok app keeps using it.
  assert.equal(resolveConfiguredNetwork('tiktok', ['tiktok', 'tiktok-business']), 'tiktok');
  assert.equal(networkLabel('x'), 'X (Twitter)');
  assert.equal(networkLabel('tiktok-business'), 'TikTok');
});

test('content type sets the Instagram/Facebook format once for every platform', () => {
  const story = validateAndBuildOutstandPostPayload({
    accounts: ['ig1', 'fb1'],
    targetNetworks: ['instagram', 'facebook'],
    contentType: 'story',
    content: 'not shown on stories',
    mediaUrls: ['https://cdn.example.com/s.jpg'],
  });
  assert.equal(story.instagram.publishAsStory, true);
  assert.equal(story.facebook.publishAsStory, true);
  assert.equal(story.containers[0].content, '');

  const reel = validateAndBuildOutstandPostPayload({
    accounts: ['ig1', 'fb1'],
    targetNetworks: ['instagram', 'facebook'],
    contentType: 'reel',
    content: 'reel caption',
    mediaUrls: ['https://cdn.example.com/r.mp4'],
    networkOptions: { instagram: { shareToFeed: false, trialReel: { graduationStrategy: 'MANUAL' } } },
  });
  assert.equal(reel.facebook.publishAsReel, true);
  assert.equal(reel.instagram.shareToFeed, false);
  assert.deepEqual(reel.instagram.trialReel, { graduationStrategy: 'MANUAL' });

  assert.throws(
    () => validateAndBuildOutstandPostPayload({
      accounts: ['fb1'], targetNetworks: ['facebook'], contentType: 'reel', mediaUrls: ['https://a.com/p.jpg'],
    }),
    /Facebook Reel needs exactly one video/
  );
});

test('Reel-only Instagram options are dropped from photos so Outstand does not reject them', () => {
  const photo = validateAndBuildOutstandPostPayload({
    accounts: ['ig1'],
    targetNetworks: ['instagram'],
    contentType: 'photo',
    mediaUrls: ['https://a.com/1.jpg', 'https://a.com/2.jpg'],
    networkOptions: {
      instagram: { shareToFeed: false, reelCoverUrl: 'https://a.com/c.jpg', isAiGenerated: true },
      facebook: { videoCoverUrl: 'https://a.com/c.jpg' },
    },
  });
  assert.deepEqual(photo.instagram, { isAiGenerated: true });
  assert.equal(photo.facebook, undefined);
  assert.equal(mediaKindFromUrl('https://x.supabase.co/o/clip.MOV?token=1'), 'video');
  assert.equal(mediaKindFromUrl('https://cdn.example.com/file'), null);
});

test('TikTok Business posts get the required disclosures and public direct posting', () => {
  const tt = validateAndBuildOutstandPostPayload({
    accounts: ['tt1'],
    targetNetworks: ['tiktok-business'],
    content: 'Launch day',
    mediaUrls: ['https://a.com/v.mp4'],
    networkOptions: { tiktok: { disableDuet: true, isAigc: true } },
  });
  assert.deepEqual(tt.tiktok, {
    postMode: 'DIRECT_POST',
    privacyLevel: 'PUBLIC_TO_EVERYONE',
    brandOrganicToggle: false,
    brandContentToggle: false,
    isAigc: true,
    disableDuet: true,
  });
  assert.equal(tt.containers.length, 1);

  const base = { accounts: ['tt1'], targetNetworks: ['tiktok-business'], mediaUrls: ['https://a.com/v.mp4'] };
  assert.throws(() => validateAndBuildOutstandPostPayload({ ...base, firstComment: '#tag' }), /first comment/);
  assert.throws(() => validateAndBuildOutstandPostPayload({ ...base, contentType: 'story' }), /Stories/);
  assert.throws(
    () => validateAndBuildOutstandPostPayload({ ...base, networkOptions: { tiktok: { privacyLevel: 'SELF_ONLY' } } }),
    /always public/
  );
  assert.throws(
    () => validateAndBuildOutstandPostPayload({ ...base, networkOptions: { tiktok: { postMode: 'MEDIA_UPLOAD' } } }),
    /directly/
  );
  assert.throws(
    () => validateAndBuildOutstandPostPayload({ ...base, mediaUrls: ['https://a.com/v.mp4', 'https://a.com/p.jpg'] }),
    /not a mix/
  );
});

test('isImportedOutstandPost tells imported posts from posts published through Outstand', () => {
  // Imported: published on Facebook in September, record created by the December import.
  assert.equal(
    isImportedOutstandPost(
      { createdAt: '2026-12-09T20:42:51.123Z', socialAccounts: [] },
      { publishedAt: '2026-09-12T18:51:59.000Z' }
    ),
    true
  );
  // Published now through the CRM: created moments before it went live.
  assert.equal(
    isImportedOutstandPost({ createdAt: '2026-12-10T10:00:00.000Z', publishedAt: '2026-12-10T10:00:05.000Z' }),
    false
  );
  // Scheduled through the CRM days ahead.
  assert.equal(
    isImportedOutstandPost({ createdAt: '2026-12-01T10:00:00.000Z' }, { publishedAt: '2026-12-05T18:00:00.000Z' }),
    false
  );
  // Not published yet, or explicit flag.
  assert.equal(isImportedOutstandPost({ createdAt: '2026-12-01T10:00:00.000Z' }), false);
  assert.equal(isImportedOutstandPost({ source: 'imported' }), true);
});

test('conversation change checks ignore timestamp format and catch real changes', () => {
  const stored = {
    id: 'uuid-1',
    outstand_conversation_id: 'CXN0F',
    status: 'open',
    unread_count: 0,
    last_message_preview: 'Thanks!',
    last_message_at: '2026-12-10 16:09:28.176+00',
    last_inbound_at: null,
    participant_name: 'Mona',
  };
  const same = {
    outstand_conversation_id: 'CXN0F',
    status: 'open',
    unread_count: 0,
    last_message_preview: 'Thanks!',
    last_message_at: '2026-12-10T16:09:28.176Z',
    last_inbound_at: null,
    participant_name: 'Mona',
  };
  assert.equal(conversationRowChanged(stored, same), false);
  assert.equal(conversationActivityChanged(stored, same), false);

  const newMessage = { ...same, last_message_at: '2026-12-10T17:00:00.000Z', last_message_preview: 'Is it open today?' };
  assert.equal(conversationRowChanged(stored, newMessage), true);
  assert.equal(conversationActivityChanged(stored, newMessage), true);

  // Outstand's unread count is ignored, so it alone is not new activity.
  const unread = { ...same, unread_count: 2 };
  assert.equal(conversationActivityChanged(stored, unread), false);

  // A renamed participant is saved, but does not need a message pull.
  const renamed = { ...same, participant_name: 'Mona A.' };
  assert.equal(conversationRowChanged(stored, renamed), true);
  assert.equal(conversationActivityChanged(stored, renamed), false);
});

test('Outstand errors become codes the web app can explain, never a 401', () => {
  const notImported = classifyOutstandError(404, { success: false, error: 'Post not found' }, 'Post not found', 'comment_reply');
  assert.equal(notImported.code, 'post_not_imported');
  assert.equal(notImported.status, 409);

  const deleted = classifyOutstandError(404, { code: 'post_not_found' }, 'gone', 'comment_reply');
  assert.equal(deleted.code, 'post_not_found');

  const expired = classifyOutstandError(401, { code: 'token_expired' }, 'Reconnect the account', 'comment_reply');
  assert.equal(expired.code, 'token_expired');
  assert.notEqual(expired.status, 401);

  assert.equal(classifyOutstandError(429, {}, 'slow down').code, 'rate_limited');
  assert.equal(classifyOutstandError(503, { code: 'platform_unavailable' }, 'down').code, 'platform_unavailable');
  assert.equal(classifyOutstandError(501, {}, 'no comments API', 'comment_reply').code, 'comments_not_supported');
  assert.equal(classifyOutstandError(422, {}, 'window', 'dm_reply').code, 'reply_window_closed');
  assert.equal(classifyOutstandError(422, {}, 'used', 'private_reply').code, 'private_reply_used');
  assert.equal(classifyOutstandError(403, { code: 'dm_messaging_disabled' }, 'off', 'dm_reply').code, 'dm_messaging_disabled');

  // The CRM's own API key being refused stays a server problem (502), not "signed out" (401).
  const badKey = classifyOutstandError(401, { error: 'Unauthorized' }, 'Unauthorized');
  assert.equal(badKey.code, 'outstand_auth');
  assert.equal(badKey.status, 502);

  // A 404 outside a comment reply keeps its plain meaning.
  assert.equal(classifyOutstandError(404, {}, 'Social account not found', 'import').code, 'outstand_error');
});
