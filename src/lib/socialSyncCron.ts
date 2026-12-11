import { supabaseAdmin } from './supabase';
import {
  reconcilePendingImportJobs,
  submitContentToOutstand,
  syncAccountMetricsAndPosts,
  syncSinglePostAnalytics,
  syncRemoteConversationsAndMessages,
  syncRecentConversations,
  syncAccountMonthlyHistory,
  syncRecentPostComments,
} from '../services/socialSyncService';
import { isWithinOutstandScheduleHorizon } from '../services/outstandClient';

let quarterHourRunning = false;
let sixHourRunning = false;

/** Comment pulls run unless OUTSTAND_COMMENT_SYNC=false (webhooks alone then deliver comments). */
function commentSyncEnabled(): boolean {
  return Boolean(process.env.OUTSTAND_API_KEY) && process.env.OUTSTAND_COMMENT_SYNC !== 'false';
}

/** Every 15 minutes: promotes >30d queued posts into Outstand & snapshots Stories before 24h expiry. */
export async function runQuarterHourSocialTick(): Promise<void> {
  if (quarterHourRunning) return;
  quarterHourRunning = true;
  try {
    // 1. Auto-enqueue posts whose scheduled_date entered Outstand's 30-day window
    const { data: queuedItems } = await supabaseAdmin
      .from('contents')
      .select('*')
      .eq('publish_status', 'queued_for_schedule')
      .not('scheduled_date', 'is', null);

    for (const item of queuedItems || []) {
      const horizon = isWithinOutstandScheduleHorizon(item.scheduled_date);
      if (horizon.valid && horizon.isFuture && horizon.withinHorizon) {
        try {
          await submitContentToOutstand({ ...item, publish_mode: 'schedule' });
        } catch (err: any) {
          await supabaseAdmin
            .from('contents')
            .update({
              publish_status: 'error',
              publish_results: [{ error: err?.message || 'Auto-schedule failed' }],
              updated_at: new Date().toISOString(),
            })
            .eq('id', item.id);
        }
      }
    }

    // 2. Reconcile any queued/running Outstand import jobs & pull newly imported posts
    const { data: pendingJobs } = await supabaseAdmin
      .from('social_import_jobs')
      .select('outstand_account_id, social_account_uuid')
      .in('status', ['queued', 'running']);

    const checkedAccs = new Set<string>();
    for (const pj of pendingJobs || []) {
      if (!pj.outstand_account_id || checkedAccs.has(pj.outstand_account_id)) continue;
      checkedAccs.add(pj.outstand_account_id);
      const finished = await reconcilePendingImportJobs(pj.outstand_account_id);
      if (finished && pj.social_account_uuid) {
        const { data: accRow } = await supabaseAdmin
          .from('client_social_accounts')
          .select('*')
          .eq('id', pj.social_account_uuid)
          .maybeSingle();
        if (accRow) {
          await syncAccountMetricsAndPosts(accRow).catch(() => {});
          // Rebuild past months now that the imported posts are stored.
          await syncAccountMonthlyHistory(accRow, 6, true).catch(() => {});
        }
      }
    }

    // 3. Snapshot expiring Stories (+6h / +12h / +22h before Meta's 24h wipe)
    const nowIso = new Date().toISOString();
    const fourHoursAgoIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

    const { data: activeStories } = await supabaseAdmin
      .from('client_social_posts')
      .select('outstand_post_id, last_metrics_sync_at')
      .eq('post_type', 'story')
      .gt('story_expires_at', nowIso)
      .not('outstand_post_id', 'is', null);

    const seenStoryPosts = new Set<string>();
    for (const s of activeStories || []) {
      if (!s.outstand_post_id || seenStoryPosts.has(s.outstand_post_id)) continue;
      if (s.last_metrics_sync_at && s.last_metrics_sync_at > fourHoursAgoIso) continue;
      seenStoryPosts.add(s.outstand_post_id);
      try {
        await syncSinglePostAnalytics(s.outstand_post_id, false);
      } catch {
        // Story analytics best-effort
      }
    }

    // 4. Poll Outstand conversations & messages so environments without webhooks stay synced
    if (process.env.OUTSTAND_API_KEY) {
      await syncRemoteConversationsAndMessages({ maxPages: 2, includeMessages: true }).catch(() => {});
    }

    // 5. Comments on the last 2 days of posts: catches any comment webhook that never arrived
    if (commentSyncEnabled()) {
      await syncRecentPostComments({ sinceDays: 2, maxPosts: 30 }).catch((err) =>
        console.warn('Recent comment sync failed:', (err as Error).message)
      );
    }
  } catch (err) {
    console.error('Social quarter-hour cron error:', err);
  } finally {
    quarterHourRunning = false;
  }
}

/** Every 6 hours: refreshes mapped client account metrics & recent post analytics. */
export async function runSixHourSocialSync(): Promise<void> {
  if (sixHourRunning) return;
  sixHourRunning = true;
  try {
    if (!process.env.OUTSTAND_API_KEY) return;

    const { data: mappedAccounts } = await supabaseAdmin
      .from('client_social_accounts')
      .select('*')
      .eq('is_active', true)
      .not('client_id', 'is', null)
      .not('outstand_account_id', 'is', null);

    for (const acc of mappedAccounts || []) {
      try {
        await syncAccountMetricsAndPosts(acc);
        await syncAccountMonthlyHistory(acc, 2, false);
      } catch (err: any) {
        console.warn(`Social metrics cron skipped ${acc.account_name}:`, err?.message);
      }
    }

    // Refresh recent non-expired posts' per-post analytics (batch cap 25)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: recentPosts } = await supabaseAdmin
      .from('client_social_posts')
      .select('outstand_post_id, platform, last_metrics_sync_at')
      .eq('status', 'published')
      .gte('posted_at', thirtyDaysAgo)
      .not('outstand_post_id', 'is', null)
      .order('posted_at', { ascending: false })
      .limit(25);

    const seen = new Set<string>();
    for (const p of recentPosts || []) {
      if (!p.outstand_post_id || seen.has(p.outstand_post_id)) continue;
      seen.add(p.outstand_post_id);
      try {
        await syncSinglePostAnalytics(p.outstand_post_id, p.platform === 'facebook');
      } catch {
        // Post analytics best-effort
      }
    }

    // Comments on the last 30 days of posts that have any (comment counts come from the metrics above)
    if (commentSyncEnabled()) {
      const comments = await syncRecentPostComments({ sinceDays: 30, maxPosts: 200, onlyPostsWithComments: true });
      console.log(
        `Comment sync: ${comments.commentsSynced} comment(s) from ${comments.postsChecked} post(s)` +
          (comments.errors.length ? `, ${comments.errors.length} failed` : '')
      );
    }
  } catch (err) {
    console.error('Social 6-hour sync cron error:', err);
  } finally {
    sixHourRunning = false;
  }
}

export function startSocialSyncWorker(): { stop: () => void } {
  const initialDelay = setTimeout(() => {
    void runQuarterHourSocialTick();
  }, 15_000);

  const quarterTimer = setInterval(() => {
    void runQuarterHourSocialTick();
  }, 15 * 60 * 1000);

  const sixHourTimer = setInterval(() => {
    void runSixHourSocialSync();
  }, 6 * 60 * 60 * 1000);

  // New DMs arrive through Outstand's webhook. This slow check is only a safety net: it catches
  // anything a webhook missed (deliveries were rejected for two days in December 2026 because of a
  // secret mismatch). Reading conversations is free in Outstand. OUTSTAND_DM_POLL_SECONDS changes
  // the interval; 0 turns it off.
  const dmPollSeconds = Number(process.env.OUTSTAND_DM_POLL_SECONDS ?? 15 * 60);
  const dmPollTimer =
    process.env.OUTSTAND_API_KEY && dmPollSeconds > 0
      ? setInterval(() => {
          syncRecentConversations(dmPollSeconds * 500).catch((err) =>
            console.warn('DM poll failed:', (err as Error).message)
          );
        }, Math.max(dmPollSeconds, 10) * 1000)
      : null;

  return {
    stop: () => {
      clearTimeout(initialDelay);
      clearInterval(quarterTimer);
      clearInterval(sixHourTimer);
      if (dmPollTimer) clearInterval(dmPollTimer);
    },
  };
}
