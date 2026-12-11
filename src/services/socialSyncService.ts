import { supabaseAdmin } from '../lib/supabase';
import {
  outstandClient,
  OutstandApiError,
  classifyPostType,
  isWithinOutstandScheduleHorizon,
  validateAndBuildOutstandPostPayload,
  isImportedOutstandPost,
  conversationRowChanged,
  conversationActivityChanged,
  normalizeRemoteConversation,
  normalizeRemoteMessage,
  groupRemoteAccountsByPage,
  resolveAccountIdentity,
} from './outstandClient';
import { buildMonthWindows, mapPostAnalyticsToColumns } from './socialAnalyticsHelpers';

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

/** Every Outstand ID a CRM account row answers to: its primary plus any aliases. */
export function outstandIdsForAccount(row: any): string[] {
  return [
    ...new Set(
      [row?.outstand_account_id, ...(Array.isArray(row?.outstand_account_aliases) ? row.outstand_account_aliases : [])]
        .map((v) => String(v || ''))
        .filter(Boolean)
    ),
  ];
}

/** Move stored analytics from one Outstand account ID to another after a primary ID is promoted. */
async function rekeyAccountData(oldId: string, newId: string) {
  const updates: Array<[string, string]> = [
    ['client_social_posts', 'account_id'],
    ['client_social_monthly_metrics', 'account_id'],
    ['client_social_analytics_daily', 'account_id'],
    ['social_import_jobs', 'outstand_account_id'],
  ];
  for (const [table, column] of updates) {
    const { error } = await supabaseAdmin.from(table).update({ [column]: newId }).eq(column, oldId);
    if (error) console.warn(`Re-keying ${table} from ${oldId} to ${newId} failed: ${error.message}`);
  }
}

/**
 * Pulls all Outstand connected accounts into client_social_accounts, keeping one CRM row per
 * platform page. Extra Outstand records for the same page are stored as aliases, and existing
 * client bindings are preserved.
 */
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

  // Index existing rows by every Outstand ID they own and by platform page; prefer client-bound rows.
  const byOutstandId = new Map<string, any>();
  const byPage = new Map<string, any>();
  const better = (current: any, candidate: any) => !current || (!current.client_id && candidate.client_id);
  for (const row of existingRows || []) {
    for (const id of outstandIdsForAccount(row)) {
      if (better(byOutstandId.get(id), row)) byOutstandId.set(id, row);
    }
    if (row.platform && row.account_id) {
      const key = `${String(row.platform).toLowerCase()}:${row.account_id}`;
      if (better(byPage.get(key), row)) byPage.set(key, row);
    }
  }

  const syncedRows: any[] = [];
  for (const group of groupRemoteAccountsByPage(remoteAccounts)) {
    const existing =
      group.accounts.map((a) => byOutstandId.get(String(a.id))).find(Boolean) ||
      byPage.get(group.pageKey) ||
      null;
    const { primaryId, aliases, promotedFrom } = resolveAccountIdentity(existing?.outstand_account_id, group.accounts);
    const acc = group.accounts.find((a) => String(a.id) === primaryId) || group.preferred;
    const display = group.preferred || acc;
    const network = group.network;
    const anyActive = group.accounts.some((a) => !(a?.isActive === 0 || a?.isActive === false));
    const hasMessagingScope =
      network === 'facebook' ||
      network === 'bluesky' ||
      Boolean(existing?.has_messaging_scope);

    const payload = {
      outstand_account_id: primaryId,
      outstand_account_aliases: aliases,
      account_id: acc.network_unique_id || acc.id,
      platform: network,
      org_id: acc.orgId || process.env.OUTSTAND_ORG_ID || null,
      // The CRM owns client mapping: never take Outstand's tenant_id, which may name the wrong client.
      tenant_id: existing?.tenant_id || existing?.client_id || null,
      account_name: display.nickname || display.username || acc.id,
      nickname: display.nickname || null,
      username: display.username || null,
      avatar_url: display.profile_picture_url || existing?.avatar_url || null,
      profile_url: display.profile_url || existing?.profile_url || null,
      account_type: acc.accountType || null,
      is_active: anyActive,
      has_messaging_scope: hasMessagingScope,
      token_status: anyActive ? (existing?.token_status || 'active') : 'expired',
      last_synced_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      metadata: acc,
    };

    if (existing?.id) {
      if (promotedFrom && promotedFrom !== primaryId) {
        await rekeyAccountData(promotedFrom, primaryId);
      }
      const { data: updated, error } = await supabaseAdmin
        .from('client_social_accounts')
        .update(payload)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (error) console.warn(`Updating social account ${primaryId} failed: ${error.message}`);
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
      if (error) console.warn(`Inserting social account ${primaryId} failed: ${error.message}`);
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

type ImportSync = { done: boolean; promise: Promise<void> };
const importSyncs = new Map<string, ImportSync>();

/**
 * Pulls an import's posts into the CRM once Outstand reports the job finished: posts, analytics for every
 * new post (which also hides duplicate Facebook Reel copies), then the monthly history. Runs once per import,
 * whether triggered by the webhook or by the import dialog polling.
 */
export function syncAfterImport(accountRow: any, importId: string): ImportSync {
  const existing = importSyncs.get(importId);
  if (existing) return existing;
  const entry: ImportSync = { done: false, promise: Promise.resolve() };
  entry.promise = (async () => {
    try {
      const { data: job } = await supabaseAdmin
        .from('social_import_jobs')
        .select('since')
        .eq('outstand_import_id', importId)
        .maybeSingle();
      const sinceMs = Date.parse(job?.since || '');
      // A short import ("Import today's posts") only needs its own new posts, not the whole history.
      const shortImport = Number.isFinite(sinceMs) && Date.now() - sinceMs < 3 * 24 * 60 * 60 * 1000;
      if (shortImport) {
        await syncAccountMetricsAndPosts(accountRow, undefined, undefined, { analyticsLimit: 50 });
      } else {
        await syncAccountMetricsAndPosts(accountRow, undefined, undefined, { analyticsLimit: 1000 });
        await syncAccountMonthlyHistory(accountRow, 6, true);
      }
    } catch (err) {
      console.warn(`Post-import sync failed for ${importId}:`, (err as Error).message);
    } finally {
      entry.done = true;
    }
  })();
  importSyncs.set(importId, entry);
  return entry;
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
  untilIso?: string,
  options: { analyticsLimit?: number } = {}
) {
  const outstandId = accountRow.outstand_account_id;
  if (!outstandId) return null;

  const importJustFinished = await reconcilePendingImportJobs(outstandId);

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
            source: isImportedOutstandPost(p, accDest) ? 'imported' : 'outstand',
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
      // Per-post analytics also flags Facebook Reels that were imported twice, so after an import we cover all new posts.
      await runBatched(newOrStaleOutstandPostIds.slice(0, options.analyticsLimit ?? 50), 5, async (postId) => {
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

  // Imported posts have just landed: completed months were snapshotted without them, so rebuild.
  if (importJustFinished) {
    await syncAccountMonthlyHistory(accountRow, 6, true).catch((err) =>
      console.warn(`Monthly history refresh after import failed for ${outstandId}:`, (err as Error).message)
    );
  }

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

    await supabaseAdmin
      .from('client_social_posts')
      .update({
        post_type: detectedPostType,
        ...(item?.platform_post_url ? { permalink: String(item.platform_post_url) } : {}),
        ...mapPostAnalyticsToColumns(item),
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
    contentType: contentRow.content_type || undefined,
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
/** Conversations whose whole Outstand message history was pulled since this server started. */
const fullyBackfilledConversations = new Set<string>();

/**
 * Pull a conversation's messages from Outstand (newest first) and store them.
 * The first pull of a conversation pages through its whole history; later pulls stop at the
 * first page that contains a message already stored, so a check costs one request.
 */
/**
 * Unread messages in one conversation: inbound messages nobody has marked read yet.
 * Outstand's own conversation unreadCount stays 0, so the CRM counts its stored messages instead.
 * Returns null when the count could not be read, so callers keep the stored value.
 */
export async function countUnreadInboundMessages(conversationUuid: string): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from('social_messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_uuid', conversationUuid)
    .eq('direction', 'inbound')
    .eq('status', 'received');
  if (error) {
    console.warn('Unread count warning:', error.message);
    return null;
  }
  return count ?? 0;
}

/** Marks a conversation read in Outstand (best effort) and in the CRM: its inbound messages and unread count. */
export async function markConversationReadEverywhere(conv: {
  id: string;
  outstand_conversation_id?: string | null;
}): Promise<void> {
  if (conv.outstand_conversation_id) {
    try {
      await outstandClient.markConversationRead(conv.outstand_conversation_id);
    } catch (err) {
      // The CRM keeps its own read state, so a failed Outstand call is not shown to the user.
      console.warn('Outstand mark-read warning:', (err as Error).message);
    }
  }
  await Promise.all([
    supabaseAdmin
      .from('social_messages')
      .update({ status: 'read' })
      .eq('conversation_uuid', conv.id)
      .eq('direction', 'inbound')
      .eq('status', 'received'),
    supabaseAdmin
      .from('social_conversations')
      .update({ unread_count: 0, updated_at: new Date().toISOString() })
      .eq('id', conv.id),
  ]);
}

export async function syncMessagesForConversation(
  conversationUuid: string,
  outstandConversationId: string,
  options: { fullHistory?: boolean } = {}
): Promise<{
  syncedCount: number;
  latestPreview: string | null;
  latestMessageAt: string | null;
  latestInboundAt: string | null;
}> {
  const { data: storedRows } = await supabaseAdmin
    .from('social_messages')
    .select('outstand_message_id, direction, status')
    .eq('conversation_uuid', conversationUuid)
    .not('outstand_message_id', 'is', null);
  const known = new Set((storedRows || []).map((r: any) => String(r.outstand_message_id)));
  // Messages already read in the CRM stay read, even if marking them read in Outstand failed.
  const readInCrm = new Set(
    (storedRows || [])
      .filter((r: any) => r.direction === 'inbound' && r.status === 'read')
      .map((r: any) => String(r.outstand_message_id))
  );

  const fetchAll =
    options.fullHistory || known.size === 0 || !fullyBackfilledConversations.has(outstandConversationId);
  const maxPages = fetchAll ? 50 : 5;
  const remoteMsgs: any[] = [];
  let cursor: string | undefined;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const msgResp: any = await outstandClient.listConversationMessages(outstandConversationId, {
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    const pageMsgs: any[] = msgResp?.data || [];
    remoteMsgs.push(...pageMsgs);
    const nextCursor = msgResp?.pagination?.hasMore ? msgResp?.pagination?.nextCursor : null;
    if (!nextCursor) {
      complete = true;
      break;
    }
    if (!fetchAll && pageMsgs.some((m) => known.has(String(m?.id)))) break;
    cursor = String(nextCursor);
  }
  if (fetchAll && complete) fullyBackfilledConversations.add(outstandConversationId);

  if (remoteMsgs.length === 0) {
    return { syncedCount: 0, latestPreview: null, latestMessageAt: null, latestInboundAt: null };
  }

  // De-duplicate by Outstand id: a batched upsert fails if one row appears twice.
  const byId = new Map<string, ReturnType<typeof normalizeRemoteMessage>>();
  for (const m of remoteMsgs) {
    const row = normalizeRemoteMessage(m, conversationUuid, outstandConversationId);
    if (!row.outstand_message_id) continue;
    if (row.direction === 'inbound' && row.status === 'received' && readInCrm.has(row.outstand_message_id)) {
      row.status = 'read';
    }
    byId.set(row.outstand_message_id, row);
  }
  const normalized = [...byId.values()];

  if (normalized.length > 0) {
    const { error: upsertErr } = await supabaseAdmin
      .from('social_messages')
      .upsert(normalized, { onConflict: 'outstand_message_id' });
    if (upsertErr) {
      throw new Error(`Failed to save DM messages: ${upsertErr.message}`);
    }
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
  const unreadCount = await countUnreadInboundMessages(conversationUuid);
  if (unreadCount !== null) convUpdates.unread_count = unreadCount;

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
/** Last Outstand activity stamp whose messages were stored, per conversation (this process). */
const syncedConversationActivity = new Map<string, string>();

function remoteConversationActivity(rc: any): string {
  return [
    rc?.lastMessageAt || rc?.last_message_at || '',
    rc?.updatedAt || rc?.updated_at || '',
    rc?.unreadCount ?? rc?.unread_count ?? '',
  ].join('|');
}

export async function syncRemoteConversationsAndMessages(options?: {
  accountId?: string;
  network?: string;
  conversationId?: string;
  maxPages?: number;
  includeMessages?: boolean;
  /** Re-pull every conversation's whole history instead of only conversations with new activity. */
  fullHistory?: boolean;
}): Promise<{ conversationsSynced: number; messagesSynced: number; errors: string[] }> {
  const [{ data: localAccounts }, { data: existingConvs }, { data: pendingOutbound }] = await Promise.all([
    supabaseAdmin
      .from('client_social_accounts')
      .select('id, client_id, outstand_account_id, outstand_account_aliases, platform'),
    supabaseAdmin.from('social_conversations').select('*'),
    supabaseAdmin
      .from('social_messages')
      .select('outstand_conversation_id')
      .eq('direction', 'outbound')
      .eq('status', 'pending'),
  ]);
  // Conversations with a reply still pending: keep pulling until Outstand reports sent/failed.
  const hasPendingReply = new Set((pendingOutbound || []).map((m: any) => String(m.outstand_conversation_id)));

  // Map every Outstand ID (primary and aliases) to its CRM account row.
  const accountMap = new Map<string, any>();
  for (const acc of localAccounts || []) {
    for (const id of outstandIdsForAccount(acc)) {
      const current = accountMap.get(id);
      if (!current || (!current.client_id && acc.client_id)) accountMap.set(id, acc);
    }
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
  const errors: string[] = [];

  for (let page = 0; page < maxPages; page++) {
    const resp: any = await outstandClient.listConversations({
      ...(options?.accountId ? { social_account_id: options.accountId } : {}),
      ...(options?.network ? { network: options.network } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 50,
    });

    const remoteList: any[] = resp?.data || [];
    const pageConvs: Array<{ convKey: string; activity: string; row: any; existing: any }> = [];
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
        client_id: normalized.client_id || existing?.client_id || null,
        social_account_uuid: normalized.social_account_uuid || existing?.social_account_uuid || null,
        last_message_preview: normalized.last_message_preview || existing?.last_message_preview || null,
        last_inbound_at: normalized.last_inbound_at || existing?.last_inbound_at || null,
      };
      pageConvs.push({
        convKey: normalized.outstand_conversation_id,
        activity: remoteConversationActivity(rc),
        row: rowToUpsert,
        existing,
      });
    }

    // Save only new or changed conversations, in one request (polling used to re-save all 50 one by one).
    const changedRows = pageConvs
      .filter((c) => !c.existing || conversationRowChanged(c.existing, c.row))
      .map((c) => c.row);
    if (changedRows.length > 0) {
      const { data: savedRows, error: convErr } = await supabaseAdmin
        .from('social_conversations')
        .upsert(changedRows, { onConflict: 'outstand_conversation_id' })
        .select('*');
      if (convErr) {
        errors.push(`Conversations: ${convErr.message}`);
        console.warn('Conversation save warning:', convErr.message);
      }
      for (const saved of savedRows || []) {
        existingConvMap.set(String(saved.outstand_conversation_id), saved);
      }
    }

    // Pull messages only for conversations with new activity.
    const toPull: Array<{ convKey: string; activity: string; id: string }> = [];
    for (const c of pageConvs) {
      const saved = existingConvMap.get(c.convKey);
      if (!saved?.id) continue;
      conversationsSynced += 1;
      if (!includeMessages) continue;
      const known = syncedConversationActivity.get(c.convKey);
      const hasNewActivity =
        options?.fullHistory ||
        hasPendingReply.has(c.convKey) ||
        (known !== undefined
          ? known !== c.activity
          : // First pass since the server started: trust the stored row unless Outstand reports newer activity.
            !c.existing || conversationActivityChanged(c.existing, c.row));
      if (hasNewActivity) toPull.push({ convKey: c.convKey, activity: c.activity, id: saved.id });
      else syncedConversationActivity.set(c.convKey, c.activity);
    }
    await runBatched(toPull, 4, async (c) => {
      try {
        const msgResult = await syncMessagesForConversation(c.id, c.convKey, {
          fullHistory: options?.fullHistory,
        });
        messagesSynced += msgResult.syncedCount;
        syncedConversationActivity.set(c.convKey, c.activity);
      } catch (msgErr) {
        const msg = (msgErr as Error).message;
        errors.push(`Messages for ${c.convKey}: ${msg}`);
        console.warn('Conversation message pull warning:', msg);
        // Never matches a real activity value, so the next pass retries this conversation.
        syncedConversationActivity.set(c.convKey, '');
      }
    });

    const nextCursor = resp?.pagination?.hasMore ? resp?.pagination?.nextCursor : null;
    if (!nextCursor || options?.conversationId) break;
    cursor = String(nextCursor);
  }

  return { conversationsSynced, messagesSynced, errors };
}

type DmSyncResult = { conversationsSynced: number; messagesSynced: number; errors: string[] };
let recentDmSyncInFlight: Promise<DmSyncResult> | null = null;
let recentDmSyncLast: DmSyncResult | null = null;
let recentDmSyncFinishedAt = 0;

/**
 * Quick DM refresh for polling: the most recently active page of conversations, messages only
 * for those with new activity. Concurrent callers share one run, and a result younger than
 * minIntervalMs is reused, so many open inboxes still cost about one Outstand request per interval.
 */
export function syncRecentConversations(minIntervalMs = 8000): Promise<DmSyncResult> {
  if (recentDmSyncInFlight) return recentDmSyncInFlight;
  if (recentDmSyncLast && Date.now() - recentDmSyncFinishedAt < minIntervalMs) {
    return Promise.resolve(recentDmSyncLast);
  }
  recentDmSyncInFlight = syncRemoteConversationsAndMessages({ maxPages: 1, includeMessages: true })
    .then((result) => {
      recentDmSyncLast = result;
      return result;
    })
    .finally(() => {
      recentDmSyncFinishedAt = Date.now();
      recentDmSyncInFlight = null;
    });
  return recentDmSyncInFlight;
}

/* ------------------------------------------------------------------------------------------------
 * Comments
 * ---------------------------------------------------------------------------------------------- */

export type CommentSyncAccount = {
  id: string;
  outstand_account_id: string;
  client_id?: string | null;
  platform: string;
  username?: string | null;
  nickname?: string | null;
  metadata?: Record<string, any> | null;
};

/** Outstand comment timestamps come as "2026-11-09T23:59:41+0000"; store them as ISO strings. */
function toIsoTimestamp(value: unknown): string | null {
  if (!value) return null;
  const ms = Date.parse(String(value).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Pull one post's comments (with their replies) from Outstand into social_comments.
 * Rows use the same key as the comment webhook (the page's main Outstand ID + comment ID),
 * so a comment that arrives both ways is stored once. The page's own replies are skipped:
 * the comment inbox is for comments from other people.
 */
export async function syncCommentsForPost(
  outstandPostId: string,
  account: CommentSyncAccount,
  platformPostId?: string | null
): Promise<number> {
  const repliesResp: any = await outstandClient.getPostReplies(String(outstandPostId), {
    network: account.platform,
    username: account.username || account.nickname || undefined,
    include_replies: true,
    resolve_author_names: account.platform === 'linkedin',
  });

  const pageNetworkId = String(account.metadata?.network_unique_id || '');
  const rows: any[] = [];
  const collect = (items: any[], parentId: string | null) => {
    for (const c of items || []) {
      const commentId = String(c?.id || c?.commentId || '');
      if (!commentId) continue;
      const authorId = c.authorId || c.author_id || c.platform_specific?.from?.id || null;
      if (!(pageNetworkId && authorId && String(authorId) === pageNetworkId)) {
        rows.push({
          outstand_account_id: account.outstand_account_id,
          social_account_uuid: account.id,
          client_id: account.client_id || null,
          network: String(account.platform || '').toLowerCase(),
          outstand_post_id: String(outstandPostId),
          platform_post_id: platformPostId || String(c.platformPostId || ''),
          comment_id: commentId,
          parent_comment_id: c.parentCommentId || c.parent_comment_id || parentId,
          author_id: authorId ? String(authorId) : null,
          author_username: c.authorUsername || c.author_username || null,
          author_name: c.authorName || c.author_name || c.author || null,
          text: c.text || c.content || c.platform_specific?.message || '',
          commented_at:
            toIsoTimestamp(c.createdAt || c.created_at || c.platform_specific?.created_time) ||
            new Date().toISOString(),
        });
      }
      if (Array.isArray(c.replies) && c.replies.length > 0) collect(c.replies, commentId);
    }
  };
  collect(repliesResp?.data || repliesResp?.replies || [], null);

  if (rows.length > 0) {
    // The same comment can appear twice in one response (top level and nested); keep one.
    const unique = [...new Map(rows.map((r) => [r.comment_id, r])).values()];
    const { error } = await supabaseAdmin
      .from('social_comments')
      .upsert(unique, { onConflict: 'outstand_account_id,comment_id' });
    if (error) throw new Error(`Failed to save comments for post ${outstandPostId}: ${error.message}`);
    return unique.length;
  }
  return 0;
}

type CommentSyncResult = { postsChecked: number; commentsSynced: number; errors: string[] };
let commentSyncInFlight: Promise<CommentSyncResult> | null = null;

/**
 * Posts whose comments Outstand could not fetch, with the time to try again. Facebook refuses
 * comments for some reels ("(#100) Tried accessing nonexisting field (comments)"), which Outstand
 * returns as a server error; retrying those every 15 minutes would only repeat the error.
 */
const commentFetchRetryAt = new Map<string, number>();
const COMMENT_FETCH_BACKOFF_MS = 6 * 60 * 60 * 1000;

/**
 * Safety net for comments, like the DM poll. Comments otherwise only arrive by webhook, so any
 * comment written before webhooks were set up, or while deliveries failed, never reached the CRM.
 * Pulls comments for posts published in the last `sinceDays` days on active accounts.
 */
export function syncRecentPostComments(options: {
  sinceDays: number;
  maxPosts: number;
  /** Skip posts whose stored metrics show no comments (saves requests on older posts). */
  onlyPostsWithComments?: boolean;
}): Promise<CommentSyncResult> {
  if (commentSyncInFlight) return commentSyncInFlight;
  commentSyncInFlight = (async (): Promise<CommentSyncResult> => {
    const result: CommentSyncResult = { postsChecked: 0, commentsSynced: 0, errors: [] };
    const sinceIso = new Date(Date.now() - options.sinceDays * 24 * 60 * 60 * 1000).toISOString();

    let postQuery = supabaseAdmin
      .from('client_social_posts')
      .select('outstand_post_id, post_id, social_account_uuid, comments_count, posted_at')
      .not('outstand_post_id', 'is', null)
      .not('social_account_uuid', 'is', null)
      .gte('posted_at', sinceIso)
      .order('posted_at', { ascending: false })
      .limit(options.maxPosts);
    if (options.onlyPostsWithComments) postQuery = postQuery.gt('comments_count', 0);
    const { data: posts, error: postsErr } = await postQuery;
    if (postsErr) {
      result.errors.push(`Posts: ${postsErr.message}`);
      return result;
    }

    const accountIds = [...new Set((posts || []).map((p: any) => String(p.social_account_uuid)))];
    if (accountIds.length === 0) return result;
    const { data: accounts, error: accErr } = await supabaseAdmin
      .from('client_social_accounts')
      .select('id, outstand_account_id, client_id, platform, username, nickname, metadata, is_active')
      .in('id', accountIds);
    if (accErr) {
      result.errors.push(`Accounts: ${accErr.message}`);
      return result;
    }
    const accountById = new Map<string, any>();
    for (const a of accounts || []) {
      if (a.is_active !== false && a.outstand_account_id) accountById.set(String(a.id), a);
    }

    const seen = new Set<string>();
    const now = Date.now();
    const work = (posts || []).filter((p: any) => {
      const key = `${p.social_account_uuid}:${p.outstand_post_id}`;
      if (seen.has(key) || !accountById.has(String(p.social_account_uuid))) return false;
      if ((commentFetchRetryAt.get(key) ?? 0) > now) return false;
      seen.add(key);
      return true;
    });

    await runBatched(work, 3, async (p: any) => {
      const key = `${p.social_account_uuid}:${p.outstand_post_id}`;
      try {
        const synced = await syncCommentsForPost(
          String(p.outstand_post_id),
          accountById.get(String(p.social_account_uuid)),
          p.post_id
        );
        commentFetchRetryAt.delete(key);
        result.postsChecked += 1;
        result.commentsSynced += synced;
      } catch (err) {
        commentFetchRetryAt.set(key, Date.now() + COMMENT_FETCH_BACKOFF_MS);
        result.errors.push(`Comments for post ${p.outstand_post_id}: ${(err as Error).message}`);
      }
    });
    if (result.errors.length > 0) {
      console.warn(
        `Comment sync: ${result.errors.length} post(s) failed, first: ${result.errors[0]}`
      );
    }
    return result;
  })().finally(() => {
    commentSyncInFlight = null;
  });
  return commentSyncInFlight;
}
