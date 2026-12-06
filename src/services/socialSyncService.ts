import { supabaseAdmin } from '../lib/supabase';
import {
  outstandClient,
  OutstandApiError,
  classifyPostType,
  isWithinOutstandScheduleHorizon,
  validateAndBuildOutstandPostPayload,
  normalizeRemoteConversation,
  normalizeRemoteMessage,
} from './outstandClient';
import { buildMonthWindows } from './socialAnalyticsHelpers';

function normalizeMatchText(s?: string | null): string {
  return (s || '').trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
}

function findSuggestedClient(
  accountName: string,
  username: string,
  clients: Array<{ id: string; name: string; company?: string | null }>
): { id: string; name: string } | null {
  const needles = [normalizeMatchText(accountName), normalizeMatchText(username)].filter(Boolean);
  if (needles.length === 0) return null;

  for (const c of clients) {
    const candidates = [normalizeMatchText(c.company), normalizeMatchText(c.name)].filter(Boolean);
    for (const needle of needles) {
      for (const hay of candidates) {
        if (hay === needle || (hay.length >= 3 && (needle.includes(hay) || hay.includes(needle)))) {
          return { id: c.id, name: c.company ? `${c.company} (${c.name})` : c.name };
        }
      }
    }
  }
  return null;
}

/** Pulls all Outstand connected accounts into client_social_accounts preserving existing client bindings. */
export async function syncOutstandAccountsToDb() {
  const resp: any = await outstandClient.listSocialAccounts();
  const remoteAccounts: any[] = resp?.accounts || resp?.data || (Array.isArray(resp) ? resp : []);

  const [{ data: existingRows }, { data: crmClients }] = await Promise.all([
    supabaseAdmin.from('client_social_accounts').select('*'),
    supabaseAdmin
      .from('clients')
      .select('id, name, company, pipeline_stage')
      .eq('pipeline_stage', 'won')
      .order('name', { ascending: true }),
  ]);

  const byOutstandId = new Map<string, any>();
  for (const row of existingRows || []) {
    if (row.outstand_account_id) byOutstandId.set(row.outstand_account_id, row);
    else if (row.account_id) byOutstandId.set(row.account_id, row);
  }

  const syncedRows: any[] = [];
  for (const acc of remoteAccounts) {
    const existing = byOutstandId.get(acc.id);
    const network = (acc.network || '').toLowerCase();
    const hasMessagingScope =
      network === 'facebook' ||
      network === 'bluesky' ||
      Boolean(existing?.has_messaging_scope);

    const payload = {
      outstand_account_id: acc.id,
      account_id: acc.network_unique_id || acc.id,
      platform: network,
      org_id: acc.orgId || process.env.OUTSTAND_ORG_ID || null,
      tenant_id: acc.tenant_id || existing?.tenant_id || null,
      account_name: acc.nickname || acc.username || acc.id,
      nickname: acc.nickname || null,
      username: acc.username || null,
      avatar_url: acc.profile_picture_url || existing?.avatar_url || null,
      profile_url: acc.profile_url || existing?.profile_url || null,
      account_type: acc.accountType || null,
      is_active: acc.isActive !== undefined ? Boolean(acc.isActive) : true,
      has_messaging_scope: hasMessagingScope,
      token_status: acc.isActive === 0 || acc.isActive === false ? 'expired' : (existing?.token_status || 'active'),
      last_synced_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      metadata: acc,
    };

    if (existing?.id) {
      const { data: updated, error } = await supabaseAdmin
        .from('client_social_accounts')
        .update(payload)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (!error && updated) syncedRows.push(updated);
    } else {
      const { data: inserted, error } = await supabaseAdmin
        .from('client_social_accounts')
        .insert({
          ...payload,
          client_id: null,
          connected_at: acc.createdAt || new Date().toISOString(),
        })
        .select('*')
        .single();
      if (!error && inserted) syncedRows.push(inserted);
    }
  }

  const clientList = crmClients || [];
  return syncedRows.map((row) => ({
    ...row,
    suggested_client: !row.client_id
      ? findSuggestedClient(row.account_name, row.username, clientList)
      : null,
  }));
}

/** Trigger an automatic 30-day / max-50 initial historical import or manual backfill. */
export async function enqueueAccountImport(
  accountRow: any,
  opts: { since?: string; until?: string; limit?: number; triggeredBy?: string }
) {
  const network = (accountRow.platform || '').toLowerCase();
  if (network === 'x' || network === 'twitter') {
    return { skippedReason: 'X (Twitter) timeline imports are not supported by Outstand' };
  }
  const outstandAccountId = accountRow.outstand_account_id;
  if (!outstandAccountId) {
    throw new OutstandApiError('Account is missing outstand_account_id', 400);
  }

  const since =
    opts.since || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const until = opts.until || new Date().toISOString();
  const limit = Math.min(Math.max(opts.limit || 50, 1), 1000);

  const importResp: any = await outstandClient.importAccountPosts(outstandAccountId, {
    since,
    until,
    limit,
  });
  const jobData = importResp?.data || importResp;
  const outstandImportId = jobData?.id || `imp_${Date.now()}`;

  const { data: savedJob } = await supabaseAdmin
    .from('social_import_jobs')
    .upsert(
      {
        outstand_import_id: outstandImportId,
        social_account_uuid: accountRow.id,
        outstand_account_id: outstandAccountId,
        since,
        until,
        post_limit: limit,
        status: jobData?.status || 'queued',
        imported_count: jobData?.imported ?? 0,
        skipped_count: jobData?.skipped ?? 0,
        failed_count: jobData?.failed ?? 0,
        error: jobData?.error || null,
        triggered_by: opts.triggeredBy || null,
      },
      { onConflict: 'outstand_import_id' }
    )
    .select('*')
    .single();

  await supabaseAdmin
    .from('client_social_accounts')
    .update({ last_import_at: new Date().toISOString() })
    .eq('id', accountRow.id);

  return { job: savedJob || jobData };
}

/** Reconcile any queued/running import jobs for an Outstand account (essential on localhost without webhooks). */
export async function reconcilePendingImportJobs(outstandAccountId: string): Promise<boolean> {
  const { data: pendingJobs } = await supabaseAdmin
    .from('social_import_jobs')
    .select('id, outstand_import_id, status')
    .eq('outstand_account_id', outstandAccountId)
    .in('status', ['queued', 'running']);

  if (!pendingJobs || pendingJobs.length === 0) return false;

  try {
    const remoteResp: any = await outstandClient.listImportJobs(outstandAccountId);
    const remoteJobs: any[] = remoteResp?.data || remoteResp?.jobs || (Array.isArray(remoteResp) ? remoteResp : []);
    let anyCompleted = false;

    for (const rj of remoteJobs) {
      await supabaseAdmin
        .from('social_import_jobs')
        .update({
          status: rj.status,
          imported_count: Number(rj.imported ?? 0),
          skipped_count: Number(rj.skipped ?? 0),
          failed_count: Number(rj.failed ?? 0),
          error: rj.error || null,
          completed_at: rj.completedAt || null,
        })
        .eq('outstand_import_id', rj.id);

      if (rj.status === 'completed' || rj.status === 'partial') {
        anyCompleted = true;
      }
    }
    return anyCompleted;
  } catch {
    return false;
  }
}

async function runBatched<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.all(items.slice(i, i + concurrency).map((item) => fn(item).catch(() => {})));
  }
}

/** Shared aggregator combining Outstand account metrics with post-level fallback totals. */
export function buildPeriodSnapshotFromMetricsAndPosts(metrics: any, postRows: any[]) {
  const eng = metrics?.engagement || {};
  const stories = metrics?.stories || {};
  const fg = metrics?.follower_growth || {};
  const followersCount = Number(metrics?.followers_count || 0);

  let postsCount = 0;
  let reelsCount = 0;
  let storiesCount = 0;
  let carouselsCount = 0;
  let videosCount = 0;
  let sumPostLikes = 0;
  let sumPostComments = 0;
  let sumPostShares = 0;
  let sumPostSaves = 0;
  let sumPostViews = 0;
  let sumPostReach = 0;

  for (const r of postRows || []) {
    if (!r || r.status === 'error' || r.status === 'deleted' || r.status === 'duplicate') continue;
    const pt = String(r.post_type || 'post').toLowerCase();
    if (pt === 'reel') reelsCount++;
    else if (pt === 'story') storiesCount++;
    else if (pt === 'carousel') carouselsCount++;
    else if (pt === 'video') videosCount++;
    else postsCount++;

    sumPostLikes += Number(r.like_count || 0);
    sumPostComments += Number(r.comments_count || 0);
    sumPostShares += Number(r.shares_count || 0);
    sumPostSaves += Number(r.saves_count || 0);
    sumPostViews += Number(r.views_count || 0);
    sumPostReach += Number(r.reach || 0);
  }

  const acctImpressions = Number(eng.impressions || 0) || Number(eng.views || 0) || sumPostViews;
  const acctViews = Number(eng.views || 0) || Number(eng.impressions || 0) || sumPostViews;
  const acctReach = Number(eng.reach ?? 0) || sumPostReach;
  const acctLikes = eng.likes !== undefined && eng.likes !== null ? Number(eng.likes) : sumPostLikes;
  const acctComments = eng.comments !== undefined && eng.comments !== null ? Number(eng.comments) : sumPostComments;
  const acctShares = eng.shares !== undefined && eng.shares !== null ? Number(eng.shares) : sumPostShares;
  const acctSaves = eng.saves !== undefined && eng.saves !== null ? Number(eng.saves) : sumPostSaves;
  const acctInteractions = Number(
    eng.total_interactions ??
      eng.post_engagements ??
      (acctLikes + acctComments + acctShares + acctSaves)
  );
  const denom = acctReach || acctViews || acctImpressions;
  const engagementRate = denom > 0 ? Math.round((acctInteractions / denom) * 10000) / 100 : 0;

  return {
    postsCount: postsCount + carouselsCount + videosCount,
    purePostsCount: postsCount,
    reelsCount,
    storiesCount,
    carouselsCount,
    videosCount,
    acctImpressions,
    acctViews,
    acctReach,
    acctLikes,
    acctComments,
    acctShares,
    acctSaves,
    acctInteractions,
    accountsEngaged: Number(eng.accounts_engaged ?? 0),
    followersCount,
    followingCount: Number(metrics?.following_count || 0),
    followersGained: Number(fg.followers_gained ?? 0),
    followersLost: Number(fg.followers_lost ?? 0),
    netFollowerChange: Number(fg.net_follower_change ?? 0),
    engagementRate,
    storyViews: Number(stories.views ?? 0),
    storyInteractions: Number(stories.total_interactions ?? stories.replies ?? 0),
  };
}

/** Extract count & metric numbers uniformly from Outstand's GET /metrics payload. */
export async function syncAccountMetricsAndPosts(
  accountRow: any,
  sinceIso?: string,
  untilIso?: string
) {
  const outstandId = accountRow.outstand_account_id;
  if (!outstandId) return null;

  await reconcilePendingImportJobs(outstandId);

  const untilDate = untilIso ? new Date(untilIso) : new Date();
  const sinceDate = sinceIso
    ? new Date(sinceIso)
    : new Date(untilDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  const sinceUnix = Math.floor(sinceDate.getTime() / 1000);
  const untilUnix = Math.floor(untilDate.getTime() / 1000);

  const metricsResp: any = await outstandClient.getAccountMetrics(outstandId, {
    since: sinceUnix,
    until: untilUnix,
  });
  const metrics = metricsResp?.data || metricsResp || {};
  const eng = metrics.engagement || {};
  const stories = metrics.stories || {};
  const fg = metrics.follower_growth || {};
  const recordDate = untilDate.toISOString().slice(0, 10);

  let demographicsJson: Record<string, any> = {};
  const network = (accountRow.platform || '').toLowerCase();
  const followersCount = Number(metrics.followers_count || 0);

  if ((network === 'instagram' || network === 'facebook') && followersCount >= 100) {
    try {
      const breakdowns = network === 'instagram' ? ['country', 'city', 'age', 'gender'] : ['country', 'city'];
      const demoEntries = await Promise.all(
        breakdowns.map(async (b) => {
          try {
            const d: any = await outstandClient.getAudienceDemographics(outstandId, {
              audience: 'followers',
              breakdown: b,
              timeframe: 'this_month',
            });
            return [b, d?.data || d];
          } catch {
            return [b, null];
          }
        })
      );
      demographicsJson = Object.fromEntries(demoEntries.filter(([, v]) => v !== null));
    } catch {
      // Demographics best-effort
    }
  }

  // Pull & persist Outstand posts (published + imported) for this social account
  const newOrStaleOutstandPostIds: string[] = [];
  try {
    let offset = 0;
    const allRemotePosts: any[] = [];
    for (let page = 0; page < 5; page++) {
      const postsResp: any = await outstandClient.listPosts({
        social_account_id: outstandId,
        limit: 100,
        offset,
      });
      const batch: any[] = postsResp?.posts || postsResp?.data || [];
      allRemotePosts.push(...batch);
      if (batch.length < 100) break;
      offset += 100;
    }

    const { data: existingPosts } = await supabaseAdmin
      .from('client_social_posts')
      .select('outstand_post_id, last_metrics_sync_at, post_type, status')
      .eq('account_id', outstandId);
    const existingByOutstandId = new Map<string, any>();
    for (const ep of existingPosts || []) {
      if (ep.outstand_post_id) existingByOutstandId.set(ep.outstand_post_id, ep);
    }

    for (const p of allRemotePosts) {
      const accDest = Array.isArray(p.socialAccounts)
        ? p.socialAccounts.find((sa: any) => sa.id === outstandId || sa.accountId === outstandId)
        : null;
      const firstMediaUrl = p.containers?.[0]?.media?.[0]?.url || p.mediaUrl || null;
      const captionText = p.containers?.[0]?.content || p.content || '';
      const postedAt = accDest?.publishedAt || p.publishedAt || p.scheduledAt || p.createdAt || new Date().toISOString();
      const existingPost = existingByOutstandId.get(p.id);
      const postType = existingPost?.post_type && existingPost.post_type !== 'post'
        ? existingPost.post_type
        : classifyPostType({ rawPost: p, mediaUrls: firstMediaUrl ? [firstMediaUrl] : [] });
      const platformPostId = accDest?.platformPostId || p.platformPostId || p.id;
      const permalink = accDest?.platformPostUrl || p.platformPostUrl || null;
      const statusVal = existingPost?.status === 'duplicate'
        ? 'duplicate'
        : accDest?.error
          ? 'error'
          : accDest?.publishedAt || p.publishedAt || accDest?.status === 'published'
            ? 'published'
            : p.isDraft
              ? 'draft'
              : 'scheduled';

      await supabaseAdmin
        .from('client_social_posts')
        .upsert(
          {
            account_id: outstandId,
            social_account_uuid: accountRow.id,
            client_id: accountRow.client_id || null,
            outstand_post_id: p.id,
            post_id: String(platformPostId),
            platform: network,
            post_type: postType,
            source: p.source === 'imported' || p.isImported ? 'imported' : 'outstand',
            status: statusVal,
            caption: captionText,
            media_url: firstMediaUrl,
            permalink,
            posted_at: postedAt,
            story_expires_at: postType === 'story' ? new Date(Date.parse(postedAt) + 24 * 60 * 60 * 1000).toISOString() : null,
          },
          { onConflict: 'account_id,post_id' }
        );

      const staleCutoff = Date.now() - 4 * 60 * 60 * 1000;
      const lastSyncMs = existingPost?.last_metrics_sync_at ? Date.parse(existingPost.last_metrics_sync_at) : 0;
      if (statusVal === 'published' && p.id && (!lastSyncMs || lastSyncMs < staleCutoff)) {
        newOrStaleOutstandPostIds.push(p.id);
      }
    }

    // Fetch per-post analytics (captures views, likes, comments, shares AND FB/IG Reel detection!)
    if (newOrStaleOutstandPostIds.length > 0) {
      await runBatched(newOrStaleOutstandPostIds.slice(0, 50), 5, async (postId) => {
        await syncSinglePostAnalytics(postId, false);
      });
    }
  } catch (err) {
    console.warn(`Failed listing posts for ${outstandId}:`, (err as Error).message);
  }

  const { data: postRows } = await supabaseAdmin
    .from('client_social_posts')
    .select('post_type, status, views_count, like_count, comments_count, shares_count, saves_count')
    .eq('account_id', outstandId)
    .gte('posted_at', sinceDate.toISOString())
    .lte('posted_at', untilDate.toISOString());

  const totals = buildPeriodSnapshotFromMetricsAndPosts(metrics, postRows || []);

  const dailyPayload = {
    account_id: outstandId,
    social_account_uuid: accountRow.id,
    client_id: accountRow.client_id || null,
    platform: network,
    record_date: recordDate,
    followers_count: totals.followersCount,
    following_count: totals.followingCount,
    impressions: totals.acctImpressions,
    views: totals.acctViews,
    reach: totals.acctReach,
    likes: totals.acctLikes,
    comments_count: totals.acctComments,
    shares: totals.acctShares,
    saves: totals.acctSaves,
    total_interactions: totals.acctInteractions,
    accounts_engaged: Number(eng.accounts_engaged ?? 0),
    followers_gained: totals.followersGained,
    followers_lost: totals.followersLost,
    net_follower_change: totals.netFollowerChange,
    posts_count: totals.postsCount,
    reels_count: totals.reelsCount,
    stories_count: totals.storiesCount,
    story_views: totals.storyViews,
    story_interactions: totals.storyInteractions,
    demographics_json: demographicsJson,
    platform_specific_json: metrics.platform_specific || {},
  };

  await supabaseAdmin
    .from('client_social_analytics_daily')
    .upsert(dailyPayload, { onConflict: 'account_id,record_date,platform' });

  await supabaseAdmin
    .from('client_social_accounts')
    .update({ last_synced_at: new Date().toISOString() })
    .eq('id', accountRow.id);

  return { metrics, daily: dailyPayload };
}

/** Pulls and caches month-by-month account insights for the past N months. */
export async function syncAccountMonthlyHistory(
  accountRow: any,
  months = 6,
  forceRefreshCompleted = false
): Promise<{ syncedMonths: number; skippedReason?: string }> {
  const outstandId = accountRow?.outstand_account_id || accountRow?.account_id;
  if (!outstandId) return { syncedMonths: 0, skippedReason: 'missing_outstand_id' };

  const windows = buildMonthWindows(months);
  if (windows.length === 0) return { syncedMonths: 0 };

  const { data: existingRows, error: checkErr } = await supabaseAdmin
    .from('client_social_monthly_metrics')
    .select('month_key')
    .eq('account_id', outstandId)
    .in(
      'month_key',
      windows.map((w) => w.monthKey)
    );

  // Gracefully skip before crashing if user has not yet executed add_social_monthly_analytics.sql
  if (checkErr) {
    return { syncedMonths: 0, skippedReason: checkErr.message };
  }

  const existingKeys = new Set((existingRows || []).map((r: any) => String(r.month_key)));

  const { data: postRows } = await supabaseAdmin
    .from('client_social_posts')
    .select('post_type, status, posted_at, views_count, like_count, comments_count, shares_count, saves_count')
    .eq('account_id', outstandId)
    .gte('posted_at', windows[0].sinceIso)
    .lte('posted_at', windows[windows.length - 1].untilIso);

  const network = String(accountRow.platform || '').toLowerCase();
  let syncedMonths = 0;

  for (const win of windows) {
    if (win.isCompleted && existingKeys.has(win.monthKey) && !forceRefreshCompleted) {
      continue;
    }

    let metrics: any = {};
    try {
      const resp: any = await outstandClient.getAccountMetrics(outstandId, {
        since: win.sinceUnix,
        until: win.untilUnix,
      });
      metrics = resp?.data || resp || {};
    } catch {
      // Retain post-derived breakdown when historical insights fail
    }

    const monthPosts = (postRows || []).filter(
      (p: any) => String(p.posted_at || '').slice(0, 7) === win.monthKey
    );
    const totals = buildPeriodSnapshotFromMetricsAndPosts(metrics, monthPosts);

    const { error: upErr } = await supabaseAdmin
      .from('client_social_monthly_metrics')
      .upsert(
        {
          social_account_uuid: accountRow.id,
          client_id: accountRow.client_id || null,
          account_id: outstandId,
          platform: network,
          month_key: win.monthKey,
          month_start: win.monthStart,
          month_end: win.monthEnd,
          followers_count: totals.followersCount,
          following_count: totals.followingCount,
          followers_gained: totals.followersGained,
          followers_lost: totals.followersLost,
          net_follower_change: totals.netFollowerChange,
          views: totals.acctViews,
          impressions: totals.acctImpressions,
          reach: totals.acctReach,
          total_interactions: totals.acctInteractions,
          likes: totals.acctLikes,
          comments_count: totals.acctComments,
          shares: totals.acctShares,
          saves: totals.acctSaves,
          engagement_rate: totals.engagementRate,
          posts_count: totals.purePostsCount,
          reels_count: totals.reelsCount,
          stories_count: totals.storiesCount,
          carousels_count: totals.carouselsCount,
          videos_count: totals.videosCount,
          metrics_json: metrics,
          synced_at: new Date().toISOString(),
        },
        { onConflict: 'account_id,month_key,platform' }
      );

    if (!upErr) syncedMonths += 1;
  }

  return { syncedMonths };
}

/** Refresh analytics for an individual post and update client_social_posts. */
export async function syncSinglePostAnalytics(outstandPostId: string, includeRetention = false) {
  const analyticsResp: any = await outstandClient.getPostAnalytics(outstandPostId, includeRetention);
  const rawData = analyticsResp?.data || analyticsResp || {};
  const byAccount: any[] = rawData?.metrics_by_account || rawData?.accounts || [];

  for (const item of byAccount) {
    const accId = item?.social_account?.id || item?.accountId;
    const m = item?.metrics || item || {};
    if (!accId) continue;

    const { data: existingPost } = await supabaseAdmin
      .from('client_social_posts')
      .select('id, post_type')
      .eq('account_id', accId)
      .eq('outstand_post_id', outstandPostId)
      .maybeSingle();

    const isReelFromAnalytics = Boolean(
      m?.platform_specific?.video?.is_reel ||
        (m?.total_plays !== undefined && m?.total_plays !== null)
    );
    const isVideoFromAnalytics = Boolean(m?.platform_specific?.video);

    let detectedPostType = existingPost?.post_type || 'post';
    if (detectedPostType !== 'story') {
      if (isReelFromAnalytics) detectedPostType = 'reel';
      else if (isVideoFromAnalytics && detectedPostType === 'post') detectedPostType = 'video';
    }

    const resolvedViews =
      Number(m.views || 0) || Number(m.total_plays || 0) || Number(m.impressions || 0);
    const resolvedImpressions =
      Number(m.impressions || 0) || Number(m.views || 0) || Number(m.total_plays || 0);

    await supabaseAdmin
      .from('client_social_posts')
      .update({
        post_type: detectedPostType,
        views_count: resolvedViews,
        impressions: resolvedImpressions,
        reach: Number(m.reach ?? 0),
        like_count: Number(m.likes ?? 0),
        comments_count: Number(m.comments ?? 0),
        shares_count: Number(m.shares ?? 0),
        saves_count: Number(m.saves ?? 0),
        engagement_rate: m.engagement_rate ?? null,
        total_plays: m.total_plays ?? null,
        replays: m.replays ?? null,
        avg_watch_time_ms: m.average_watch_time_ms ?? null,
        total_watch_time_ms: m.total_watch_time_ms ?? null,
        followers_gained: m.followers_gained ?? null,
        analytics_json: item,
        last_metrics_sync_at: new Date().toISOString(),
      })
      .eq('account_id', accId)
      .eq('outstand_post_id', outstandPostId);

    // Outstand FB import creates both `{pageId}_{postId}` AND a standalone `{videoId}` row for the same Reel.
    const fbVideoId = m?.platform_specific?.video?.video_id;
    const platPostId = String(item?.platform_post_id || '');
    if (fbVideoId && platPostId.includes('_') && platPostId !== String(fbVideoId)) {
      await supabaseAdmin
        .from('client_social_posts')
        .update({ status: 'duplicate' })
        .eq('account_id', accId)
        .eq('post_id', String(fbVideoId));
    }
  }

  return rawData;
}

/** Submits or schedules a CRM content item to Outstand (or holds >30d schedule in queue). */
export async function submitContentToOutstand(contentRow: any) {
  const targetAccountIds: string[] = Array.isArray(contentRow.target_account_ids)
    ? contentRow.target_account_ids
    : [];
  const mode: string = contentRow.publish_mode || 'crm_only';

  if (mode === 'crm_only' || targetAccountIds.length === 0) {
    return {
      publish_status: mode === 'crm_only' ? 'draft' : contentRow.publish_status || 'draft',
      outstand_post_id: contentRow.outstand_post_id || null,
    };
  }

  // Resolve target accounts to validate networks
  const { data: accountRows } = await supabaseAdmin
    .from('client_social_accounts')
    .select('id, outstand_account_id, platform')
    .in('outstand_account_id', targetAccountIds);

  const targetNetworks = (accountRows || []).map((a: any) => a.platform);

  let scheduledAtIso: string | undefined;
  let isDraft = mode === 'draft';

  if (mode === 'schedule' || mode === 'queued_for_schedule') {
    if (!contentRow.scheduled_date) {
      throw new OutstandApiError('Scheduled date is required when scheduling a post', 400);
    }
    const utcIso = new Date(contentRow.scheduled_date).toISOString();
    const horizon = isWithinOutstandScheduleHorizon(utcIso);
    if (!horizon.valid) {
      throw new OutstandApiError('Invalid scheduled_date format', 400);
    }
    if (!horizon.withinHorizon) {
      await supabaseAdmin
        .from('contents')
        .update({
          publish_mode: 'queued_for_schedule',
          publish_status: 'queued_for_schedule',
          updated_at: new Date().toISOString(),
        })
        .eq('id', contentRow.id);

      return {
        publish_status: 'queued_for_schedule',
        outstand_post_id: contentRow.outstand_post_id || null,
        queuedBeyond30Days: true,
      };
    }
    scheduledAtIso = utcIso;
  }

  const payload = validateAndBuildOutstandPostPayload({
    accounts: targetAccountIds,
    targetNetworks,
    content: contentRow.caption || contentRow.title || '',
    firstComment: contentRow.first_comment || undefined,
    mediaUrls: Array.isArray(contentRow.media_urls) ? contentRow.media_urls : [],
    mediaAltTexts: contentRow.media_alt_texts || {},
    scheduledAt: scheduledAtIso,
    isDraft,
    processMedia: Boolean(contentRow.process_media),
    networkOptions: contentRow.network_options || {},
  });

  const resp: any = contentRow.outstand_post_id
    ? await outstandClient.updatePost(contentRow.outstand_post_id, payload)
    : await outstandClient.createPost(payload);

  const postData = resp?.post || resp?.data || resp;
  const outstandPostId = postData?.id || contentRow.outstand_post_id;
  const nextStatus = isDraft
    ? 'draft'
    : mode === 'publish_now'
      ? 'publishing'
      : 'scheduled';

  await supabaseAdmin
    .from('contents')
    .update({
      outstand_post_id: outstandPostId,
      publish_status: nextStatus,
      publish_mode: mode === 'queued_for_schedule' ? 'schedule' : mode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', contentRow.id);

  return {
    publish_status: nextStatus,
    outstand_post_id: outstandPostId,
    outstandPost: postData,
  };
}

/** Downloads an expiring CDN attachment into Supabase Storage under attachments/social-inbox/. */
export async function cacheExpiringAttachmentToStorage(
  sourceUrl: string,
  conversationId: string,
  preferredName = 'attachment'
): Promise<string | null> {
  if (!sourceUrl || !sourceUrl.startsWith('http')) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(sourceUrl, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > 25 * 1024 * 1024) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 25 * 1024 * 1024) return null;

    const ext = contentType.split('/')[1]?.split(';')[0] || 'bin';
    const safeName = preferredName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `social-inbox/${conversationId}/${Date.now()}_${safeName}.${ext}`;

    const { error } = await supabaseAdmin.storage
      .from('attachments')
      .upload(storagePath, Buffer.from(arrayBuf), {
        contentType,
        upsert: false,
      });
    if (error) return null;

    const { data } = supabaseAdmin.storage.from('attachments').getPublicUrl(storagePath);
    return data?.publicUrl || null;
  } catch {
    return null;
  }
}

/** Pulls latest messages for a single Outstand conversation and refreshes its preview fields. */
export async function syncMessagesForConversation(
  conversationUuid: string,
  outstandConversationId: string,
  limit = 50
): Promise<{
  syncedCount: number;
  latestPreview: string | null;
  latestMessageAt: string | null;
  latestInboundAt: string | null;
}> {
  const msgResp: any = await outstandClient.listConversationMessages(outstandConversationId, { limit });
  const remoteMsgs: any[] = msgResp?.data || [];
  if (remoteMsgs.length === 0) {
    return { syncedCount: 0, latestPreview: null, latestMessageAt: null, latestInboundAt: null };
  }

  const normalized = remoteMsgs
    .map((m) => normalizeRemoteMessage(m, conversationUuid, outstandConversationId))
    .filter((m) => Boolean(m.outstand_message_id));

  for (const row of normalized) {
    await supabaseAdmin
      .from('social_messages')
      .upsert(row, { onConflict: 'outstand_message_id' });
  }

  const sortedByTime = [...normalized].sort((a, b) =>
    String(a.created_at).localeCompare(String(b.created_at))
  );
  const latest = sortedByTime[sortedByTime.length - 1];
  const latestInbound = [...sortedByTime].reverse().find((m) => m.direction === 'inbound');

  const latestPreview = latest
    ? latest.content?.trim() || (latest.attachments.length > 0 ? '[Media attachment]' : null)
    : null;

  const convUpdates: Record<string, any> = { updated_at: new Date().toISOString() };
  if (latestPreview) convUpdates.last_message_preview = latestPreview;
  if (latest?.created_at) convUpdates.last_message_at = latest.created_at;
  if (latestInbound?.created_at) convUpdates.last_inbound_at = latestInbound.created_at;

  await supabaseAdmin
    .from('social_conversations')
    .update(convUpdates)
    .eq('id', conversationUuid);

  return {
    syncedCount: normalized.length,
    latestPreview,
    latestMessageAt: latest?.created_at || null,
    latestInboundAt: latestInbound?.created_at || null,
  };
}

/** Pulls paginated conversations (and their messages) from Outstand into CRM inbox tables. */
export async function syncRemoteConversationsAndMessages(options?: {
  accountId?: string;
  network?: string;
  conversationId?: string;
  maxPages?: number;
  includeMessages?: boolean;
}): Promise<{ conversationsSynced: number; messagesSynced: number }> {
  const [{ data: localAccounts }, { data: existingConvs }] = await Promise.all([
    supabaseAdmin.from('client_social_accounts').select('id, client_id, outstand_account_id, platform'),
    supabaseAdmin
      .from('social_conversations')
      .select('id, outstand_conversation_id, status, last_message_preview, last_inbound_at'),
  ]);

  const accountMap = new Map<string, any>();
  for (const acc of localAccounts || []) {
    if (acc.outstand_account_id) accountMap.set(String(acc.outstand_account_id), acc);
  }

  const existingConvMap = new Map<string, any>();
  for (const c of existingConvs || []) {
    if (c.outstand_conversation_id) existingConvMap.set(String(c.outstand_conversation_id), c);
  }

  const maxPages = Math.max(1, Math.min(options?.maxPages ?? 4, 10));
  const includeMessages = options?.includeMessages !== false;
  let cursor: string | undefined;
  let conversationsSynced = 0;
  let messagesSynced = 0;

  for (let page = 0; page < maxPages; page++) {
    const resp: any = await outstandClient.listConversations({
      ...(options?.accountId ? { social_account_id: options.accountId } : {}),
      ...(options?.network ? { network: options.network } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 50,
    });

    const remoteList: any[] = resp?.data || [];
    for (const rc of remoteList) {
      if (options?.conversationId && String(rc.id) !== options.conversationId) {
        continue;
      }
      const outstandAccId = rc.socialAccountId || rc.social_account_id || rc.accountId;
      const localAcc = outstandAccId ? accountMap.get(String(outstandAccId)) : null;
      const normalized = normalizeRemoteConversation(rc, localAcc);
      if (!normalized.outstand_conversation_id) continue;

      const existing = existingConvMap.get(normalized.outstand_conversation_id);
      const rowToUpsert = {
        ...normalized,
        // Preserve locally archived state unless reopened elsewhere, plus cached preview if remote omitted it.
        status: existing?.status === 'archived' ? 'archived' : normalized.status,
        last_message_preview: normalized.last_message_preview || existing?.last_message_preview || null,
        last_inbound_at: normalized.last_inbound_at || existing?.last_inbound_at || null,
      };

      const { data: upserted } = await supabaseAdmin
        .from('social_conversations')
        .upsert(rowToUpsert, { onConflict: 'outstand_conversation_id' })
        .select('*')
        .single();

      if (upserted) {
        conversationsSynced += 1;
        existingConvMap.set(normalized.outstand_conversation_id, upserted);
        if (includeMessages) {
          try {
            const msgResult = await syncMessagesForConversation(
              upserted.id,
              normalized.outstand_conversation_id
            );
            messagesSynced += msgResult.syncedCount;
          } catch (msgErr) {
            console.warn('Conversation message pull warning:', (msgErr as Error).message);
          }
        }
      }
    }

    const nextCursor = resp?.pagination?.hasMore ? resp?.pagination?.nextCursor : null;
    if (!nextCursor || options?.conversationId) break;
    cursor = String(nextCursor);
  }

  return { conversationsSynced, messagesSynced };
}
