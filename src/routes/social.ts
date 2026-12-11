import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature, requireFeature } from '../middleware/featureAccess';
import {
  outstandClient,
  OutstandApiError,
  classifyOutstandError,
  type OutstandActionContext,
  configuredNetworkNames,
  resolveConfiguredNetwork,
  networkLabel,
  sanitizeOutstandId,
  INSTAGRAM_ALL_SCOPES,
  classifyPostType,
  computeReplyWindowStatus,
  verifyOutstandSignature,
  normalizeRemoteMessage,
  extractOutstandAuthUrl,
} from '../services/outstandClient';
import {
  syncOutstandAccountsToDb,
  enqueueAccountImport,
  syncAccountMetricsAndPosts,
  syncAfterImport,
  syncSinglePostAnalytics,
  submitContentToOutstand,
  cacheExpiringAttachmentToStorage,
  syncMessagesForConversation,
  markConversationReadEverywhere,
  countUnreadInboundMessages,
  syncRemoteConversationsAndMessages,
  syncRecentConversations,
  syncAccountMonthlyHistory,
  buildPeriodSnapshotFromMetricsAndPosts,
  outstandIdsForAccount,
  syncCommentsForPost,
} from '../services/socialSyncService';
import {
  buildMonthWindows,
  buildMonthlyProgressSeries,
  computeFormatPerformance,
  computePctDelta,
  rankTopPosts,
  PostRankMetric,
} from '../services/socialAnalyticsHelpers';

const router = Router();
const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

const socialHubReadAccess = requireAnyFeature(['social', 'closed_clients.tab.social_hub', 'closed_clients.tab.overview', 'content', 'reports.tab.custom']);
const socialWebhooksAccess = requireFeature('social.tab.webhooks');
const socialAgencyOverviewAccess = requireFeature('social.tab.overview');
const socialAccountManageAccess = requireAnyFeature(['social.action.manage_accounts', 'closed_clients.social.analytics']);
const socialClientAnalyticsAccess = requireAnyFeature(['closed_clients.social.analytics', 'closed_clients.tab.overview', 'social.tab.accounts', 'social.tab.overview']);
const socialInboxReadAccess = requireAnyFeature(['social.tab.inbox', 'closed_clients.social.inbox']);
const socialDmAccess = requireAnyFeature(['social.inbox.dms', 'closed_clients.social.inbox']);
const socialCommentAccess = requireAnyFeature(['social.inbox.comments', 'closed_clients.social.inbox']);
const socialLeaderboardAccess = requireAnyFeature(['social.inbox.leaderboard', 'closed_clients.social.inbox']);
const contentSchedulerAccess = requireAnyFeature(['content', 'closed_clients.content.hub', 'social']);

function handleRouteError(res: Response, err: unknown, fallback: string, context?: OutstandActionContext): void {
  if (err instanceof OutstandApiError) {
    const mapped = classifyOutstandError(err.status, err.details, err.message, context);
    res.status(mapped.status).json({
      error: mapped.error,
      code: mapped.code,
      outstandStatus: err.status,
      details: err.details,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  // fetch() failing before Outstand answered (DNS, timeout, connection reset).
  const unreachable = err instanceof Error && (err.name === 'AbortError' || /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(err.message));
  res.status(unreachable ? 503 : 500).json({
    error: unreachable ? `Could not reach Outstand. Try again in a minute. (${msg})` : msg || fallback,
    code: unreachable ? 'outstand_unreachable' : 'server_error',
  });
}

/** Find a CRM account row by its UUID, its primary Outstand ID, or one of its alias Outstand IDs. */
async function resolveAccountByIdOrOutstandId(id: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  if (isUuid) {
    const { data } = await supabaseAdmin
      .from('client_social_accounts')
      .select('*, client:clients(id, name, company)')
      .eq('id', id)
      .maybeSingle();
    return data;
  }
  const safeId = sanitizeOutstandId(id);
  if (!safeId) return null;
  const { data } = await supabaseAdmin
    .from('client_social_accounts')
    .select('*, client:clients(id, name, company)')
    .or(`outstand_account_id.eq.${safeId},outstand_account_aliases.cs.{${safeId}}`)
    .order('client_id', { ascending: true, nullsFirst: false })
    .limit(1);
  return data?.[0] || null;
}

/** All Outstand IDs (primary + aliases) behind an account filter value, for `.in()` lookups. */
async function expandAccountFilterIds(accountId: string): Promise<string[]> {
  const acc = await resolveAccountByIdOrOutstandId(accountId);
  const ids = acc ? outstandIdsForAccount(acc) : [];
  return ids.length > 0 ? ids : [accountId];
}

// ═══════════════════════════════════════════════════════════════════════════
// USAGE, NETWORKS & WEBHOOK HEALTH
// ═══════════════════════════════════════════════════════════════════════════

router.get('/usage', authMiddleware, socialHubReadAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    let usage: any = null;
    let usageWarning: string | null = null;
    try {
      usage = await outstandClient.getUsage();
    } catch (err: any) {
      usageWarning = err?.message || 'Unable to reach Outstand usage endpoint';
      const { count } = await supabaseAdmin
        .from('client_social_accounts')
        .select('id', { count: 'exact', head: true });
      usage = { socialAccounts: { current: count ?? 0, limit: 100 }, posts: { current: 0 } };
    }
    const publicBase = (process.env.APP_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.json({
      usage,
      usageWarning,
      webhookConfig: {
        hasSecret: Boolean(process.env.OUTSTAND_WEBHOOK_SECRET?.trim()),
        recommendedUrl: `${publicBase}/api/social/webhooks/outstand`,
        orgId: process.env.OUTSTAND_ORG_ID || null,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch Outstand usage');
  }
});

// Configured Outstand networks change rarely; cache them so every connect click does not cost a call.
let configuredNetworksCache: { at: number; names: string[] } | null = null;
async function getConfiguredNetworks(): Promise<string[]> {
  if (configuredNetworksCache && Date.now() - configuredNetworksCache.at < 5 * 60 * 1000) {
    return configuredNetworksCache.names;
  }
  const names = configuredNetworkNames(await outstandClient.listNetworks());
  configuredNetworksCache = { at: Date.now(), names };
  return names;
}

function withNetworkParam(uri: string, network: string): string {
  try {
    const url = new URL(uri);
    if (url.searchParams.has('network')) url.searchParams.set('network', network);
    return url.toString();
  } catch {
    return uri;
  }
}

router.get('/networks', authMiddleware, socialHubReadAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const networks = await outstandClient.listNetworks();
    const configured = configuredNetworkNames(networks);
    configuredNetworksCache = { at: Date.now(), names: configured };
    res.json({ networks, configured });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch configured Outstand networks');
  }
});

router.get('/webhooks/logs', authMiddleware, socialWebhooksAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('social_webhook_events')
      .select('id, event_type, processed, error, received_at')
      .order('received_at', { ascending: false })
      .limit(50);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ logs: data || [] });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch webhook logs');
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ACCOUNTS, SYNC & CLIENT MAPPING + OAUTH
// ═══════════════════════════════════════════════════════════════════════════

router.get('/accounts', authMiddleware, socialHubReadAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { clientId, unmappedOnly } = req.query;
    let query = supabaseAdmin
      .from('client_social_accounts')
      .select('*, client:clients(id, name, company)')
      .order('account_name', { ascending: true });

    if (clientId) {
      query = query.eq('client_id', String(clientId));
    } else if (unmappedOnly === 'true') {
      query = query.is('client_id', null);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const accounts = data || [];
    res.json({
      accounts: accounts.filter((a: any) => Boolean(a.client_id)),
      unmappedAccounts: accounts.filter((a: any) => !a.client_id),
      allAccounts: accounts,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to list connected social accounts');
  }
});

router.post('/accounts/sync', authMiddleware, socialAccountManageAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const accounts = await syncOutstandAccountsToDb();
    // Also refresh metrics & posts for all client-mapped accounts (concurrency 4)
    const mapped = accounts.filter((a: any) => Boolean(a.client_id) && Boolean(a.outstand_account_id));
    for (let i = 0; i < mapped.length; i += 4) {
      await Promise.all(
        mapped.slice(i, i + 4).map((acc: any) =>
          syncAccountMetricsAndPosts(acc).catch(() => {})
        )
      );
    }
    const dmSync = await syncRemoteConversationsAndMessages({ includeMessages: true }).catch(() => ({
      conversationsSynced: 0,
      messagesSynced: 0,
    }));
    res.json({
      syncedCount: accounts.length,
      syncedMetricsCount: mapped.length,
      conversationsSynced: dmSync.conversationsSynced,
      messagesSynced: dmSync.messagesSynced,
      accounts,
      unmappedCount: accounts.filter((a: any) => !a.client_id).length,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sync accounts from Outstand');
  }
});

router.patch('/accounts/:id/assign', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { client_id, run_initial_import = true } = req.body;

  if (!client_id) {
    res.status(400).json({ error: 'client_id is required; every Outstand account must belong to a CRM client record' });
    return;
  }

  try {
    const existing = await resolveAccountByIdOrOutstandId(String(id));
    if (!existing) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }

    const { data: updated, error } = await supabaseAdmin
      .from('client_social_accounts')
      .update({
        client_id,
        tenant_id: client_id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .select('*, client:clients(id, name, company)')
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Backfill client_id on any previously ingested posts/conversations/comments for every Outstand ID of this page
    const pageOutstandIds = outstandIdsForAccount(updated);
    if (pageOutstandIds.length > 0) {
      await Promise.all([
        supabaseAdmin
          .from('client_social_posts')
          .update({ client_id })
          .in('account_id', pageOutstandIds)
          .is('client_id', null),
        supabaseAdmin
          .from('social_conversations')
          .update({ client_id, social_account_uuid: updated.id })
          .in('outstand_account_id', pageOutstandIds)
          .is('client_id', null),
        supabaseAdmin
          .from('social_comments')
          .update({ client_id, social_account_uuid: updated.id })
          .in('outstand_account_id', pageOutstandIds)
          .is('client_id', null),
        supabaseAdmin
          .from('client_social_monthly_metrics')
          .update({ client_id })
          .in('account_id', pageOutstandIds)
          .is('client_id', null),
      ].map((p) => Promise.resolve(p).catch(() => null)));
    }

    // Auto-import last 30 days (max 50 posts) on initial assignment + immediate metrics sync
    let initialImport: any = null;
    if (run_initial_import && !existing.last_import_at && updated.outstand_account_id) {
      try {
        initialImport = await enqueueAccountImport(updated, {
          limit: 50,
          triggeredBy: req.user!.id,
        });
      } catch (impErr: any) {
        initialImport = { error: impErr?.message || 'Initial import skipped' };
      }
    }

    // Immediately pull account metrics & 6-month MoM snapshot in background
    if (updated.outstand_account_id) {
      await syncAccountMetricsAndPosts(updated).catch(() => {});
      void syncAccountMonthlyHistory(updated, 6, false).catch(() => {});
    }

    res.json({ account: updated, initialImport });
  } catch (err) {
    handleRouteError(res, err, 'Failed to assign social account to client');
  }
});

router.post('/oauth/start', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { network, clientId, redirectUri, includeMessagingScopes = true } = req.body;
  if (!network || !clientId) {
    res.status(400).json({ error: 'network and clientId are required' });
    return;
  }

  try {
    // Use a network that is actually configured in Outstand. "tiktok" goes through TikTok Business
    // when plain TikTok has no app of its own; anything else unconfigured gets a clear message.
    let connectNetwork = String(network).toLowerCase();
    let configured: string[] | null = null;
    try {
      configured = await getConfiguredNetworks();
    } catch {
      configured = null; // Could not list networks: let Outstand decide.
    }
    if (configured) {
      const resolved = resolveConfiguredNetwork(connectNetwork, configured);
      if (!resolved) {
        const label = networkLabel(connectNetwork);
        res.status(400).json({
          error: `${label} isn't set up in your Outstand account, so ${label} accounts can't be connected yet. Add it in Outstand under Settings → Social Networks (it needs your own ${label} developer app), then try again.`,
          code: 'network_not_configured',
        });
        return;
      }
      connectNetwork = resolved;
    }

    const publicBase = (process.env.APP_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
    const callbackUrl = redirectUri
      ? withNetworkParam(String(redirectUri), connectNetwork)
      : `${publicBase}/dashboard/social/callback?network=${encodeURIComponent(connectNetwork)}&clientId=${encodeURIComponent(clientId)}`;

    // No tenant_id: the OAuth screen can return every page the user manages, so tagging them all
    // with this client in Outstand is wrong. The CRM assigns clients itself after finalize.
    const authResp: any = await outstandClient.getAuthUrl(connectNetwork, {
      redirect_uri: callbackUrl,
      force_account_selection: true,
      ...(connectNetwork === 'instagram' && includeMessagingScopes
        ? { scopes: INSTAGRAM_ALL_SCOPES }
        : {}),
    });

    const authUrl = extractOutstandAuthUrl(authResp);
    if (!authUrl) {
      throw new OutstandApiError('Outstand did not return an OAuth authorization URL', 502, authResp);
    }
    res.json({ authUrl, network: connectNetwork, raw: authResp });
  } catch (err) {
    handleRouteError(res, err, 'Failed to start Outstand OAuth connection');
  }
});

router.get('/oauth/pending/:sessionToken', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const pending = await outstandClient.getPendingAccounts(String(req.params.sessionToken));
    res.json(pending);
  } catch (err) {
    handleRouteError(res, err, 'Failed to load pending OAuth accounts');
  }
});

router.post('/oauth/finalize/:sessionToken', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { accountIds, clientId, network } = req.body;
  if (!Array.isArray(accountIds) || accountIds.length === 0) {
    res.status(400).json({ error: 'Select at least one page/account to connect' });
    return;
  }

  try {
    const finalized: any = await outstandClient.finalizePendingAccounts(
      String(req.params.sessionToken),
      accountIds
    );
    await syncOutstandAccountsToDb();

    const createdList: any[] =
      finalized?.connectedAccounts ||
      finalized?.data?.connectedAccounts ||
      finalized?.accounts ||
      finalized?.data?.accounts ||
      [];
    const createdIds: string[] = createdList.map((a: any) => String(a.id)).filter(Boolean);
    const matchIds = (createdIds.length > 0 ? createdIds : accountIds.map(String))
      .map((id: string) => sanitizeOutstandId(id))
      .filter((id: string | null): id is string => Boolean(id));

    // Match by primary or alias Outstand ID: a reconnected page keeps its existing CRM row.
    const { data: matchingAccounts } = matchIds.length > 0
      ? await supabaseAdmin
          .from('client_social_accounts')
          .select('*')
          .or(`outstand_account_id.in.(${matchIds.join(',')}),outstand_account_aliases.ov.{${matchIds.join(',')}}`)
      : { data: [] as any[] };

    const pages = matchingAccounts || [];
    for (const acc of pages) {
      await supabaseAdmin
        .from('client_social_accounts')
        .update({
          has_messaging_scope:
            network === 'instagram' || network === 'facebook' ? true : acc.has_messaging_scope,
          token_status: 'active',
          token_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', acc.id);
    }

    // Only auto-assign when exactly one page was connected. Selecting several pages from one
    // client's screen must not hand all of them to that client; they stay unassigned instead.
    const importedJobs: any[] = [];
    const autoAssigned = Boolean(clientId) && accountIds.length === 1 && pages.length === 1;
    if (autoAssigned) {
      const acc = pages[0];
      await supabaseAdmin
        .from('client_social_accounts')
        .update({ client_id: clientId, tenant_id: clientId, updated_at: new Date().toISOString() })
        .eq('id', acc.id);

      if (!acc.last_import_at) {
        try {
          importedJobs.push(
            await enqueueAccountImport({ ...acc, client_id: clientId }, { limit: 50, triggeredBy: req.user!.id })
          );
        } catch {
          // Best effort initial import
        }
      }
    }

    res.json({
      finalized,
      importedJobs,
      autoAssigned,
      connectedCount: pages.length,
      unassignedAccountIds: autoAssigned ? [] : pages.filter((a: any) => !a.client_id).map((a: any) => a.id),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to finalize OAuth connection');
  }
});

router.delete('/accounts/:id', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const localOnly = req.query.localOnly === 'true';
  try {
    const existing = await resolveAccountByIdOrOutstandId(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }

    if (!localOnly && existing.outstand_account_id) {
      await outstandClient.deleteSocialAccount(existing.outstand_account_id);
    }

    const { error } = await supabaseAdmin
      .from('client_social_accounts')
      .delete()
      .eq('id', existing.id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to disconnect social account');
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ANALYTICS, PUBLISHED POST COUNTS & IMPORTS
// ═══════════════════════════════════════════════════════════════════════════

const LIVE_METRICS_TTL_MS = 5 * 60 * 1000;
const liveMetricsCache = new Map<string, { at: number; data: any }>();

/**
 * Outstand account metrics for a period, reused for 5 minutes. The CRM recomputes the period from "now"
 * on every load, so the key rounds both ends to the hour. Returns null (or the last cached value) on error.
 */
function getLiveAccountMetrics(accountId: string, since: number, until: number, fresh: boolean): Promise<any> {
  const key = `${accountId}|${Math.floor(since / 3600)}|${Math.floor(until / 3600)}`;
  const hit = liveMetricsCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < LIVE_METRICS_TTL_MS) return Promise.resolve(hit.data);
  return outstandClient
    .getAccountMetrics(accountId, { since, until })
    .then((resp: any) => {
      const data = resp?.data || resp;
      if (liveMetricsCache.size > 1000) {
        for (const [k, v] of liveMetricsCache) if (Date.now() - v.at >= LIVE_METRICS_TTL_MS) liveMetricsCache.delete(k);
      }
      liveMetricsCache.set(key, { at: Date.now(), data });
      return data;
    })
    .catch(() => hit?.data ?? null);
}

router.get('/clients/:clientId/overview', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { clientId } = req.params;
  const { since, until, accountId, platform, months, sortBy, refresh } = req.query;

  try {
    const untilDate = until ? new Date(String(until)) : new Date();
    const sinceDate = since
      ? new Date(String(since))
      : new Date(untilDate.getTime() - 30 * 24 * 60 * 60 * 1000);
    const monthsCount = Math.max(3, Math.min(12, Number(months || 6) || 6));
    const rankMetric: PostRankMetric = (
      ['views', 'reach', 'engagements', 'engagement_rate', 'shares_saves', 'watch_time'].includes(String(sortBy))
        ? String(sortBy)
        : 'views'
    ) as PostRankMetric;

    const periodDurationMs = Math.max(24 * 60 * 60 * 1000, untilDate.getTime() - sinceDate.getTime());
    const prevUntilDate = new Date(sinceDate.getTime() - 1000);
    const prevSinceDate = new Date(prevUntilDate.getTime() - periodDurationMs);

    const sinceStr = sinceDate.toISOString().slice(0, 10);
    const untilStr = untilDate.toISOString().slice(0, 10);

    const { data: accounts, error: accErr } = await supabaseAdmin
      .from('client_social_accounts')
      .select('*')
      .eq('client_id', clientId)
      .order('account_name', { ascending: true });

    if (accErr) {
      res.status(500).json({ error: accErr.message });
      return;
    }

    const allAccounts = accounts || [];
    const platformFilter = platform && String(platform).toLowerCase() !== 'all'
      ? String(platform).toLowerCase()
      : null;

    const platformFiltered = platformFilter
      ? allAccounts.filter((a: any) => String(a.platform || '').toLowerCase() === platformFilter)
      : allAccounts;

    const targetAccounts = accountId && String(accountId) !== 'all'
      ? platformFiltered.filter((a: any) => a.outstand_account_id === accountId || a.id === accountId)
      : platformFiltered;

    const outstandIds = targetAccounts
      .map((a: any) => a.outstand_account_id || a.account_id)
      .filter(Boolean);

    // Live period metrics from Outstand are the slowest part (about 2 s), so start them now and let the
    // database reads below run meanwhile. Results are reused for a few minutes unless refresh=true.
    const liveAccountMetrics: Record<string, any> = {};
    const livePrevAccountMetrics: Record<string, any> = {};
    const sinceUnix = Math.floor(sinceDate.getTime() / 1000);
    const untilUnix = Math.floor(untilDate.getTime() / 1000);
    const prevSinceUnix = Math.floor(prevSinceDate.getTime() / 1000);
    const prevUntilUnix = Math.floor(prevUntilDate.getTime() / 1000);
    const freshMetrics = refresh === 'true';
    const liveMetricsReady = Promise.all(
      targetAccounts.map(async (acc: any) => {
        const oid = acc.outstand_account_id;
        if (!oid) return;
        const [current, previous] = await Promise.all([
          getLiveAccountMetrics(oid, sinceUnix, untilUnix, freshMetrics),
          getLiveAccountMetrics(oid, prevSinceUnix, prevUntilUnix, freshMetrics),
        ]);
        if (current) liveAccountMetrics[oid] = current;
        if (previous) livePrevAccountMetrics[oid] = previous;
      })
    );

    // Automatically refresh if requested OR if DB has missing/pending metrics/import jobs for this client
    let shouldAutoSync = refresh === 'true';
    if (!shouldAutoSync && outstandIds.length > 0) {
      const [{ count: dailyCnt }, { count: postCnt }, { count: pendingImpCnt }] = await Promise.all([
        supabaseAdmin
          .from('client_social_analytics_daily')
          .select('id', { count: 'exact', head: true })
          .in('account_id', outstandIds),
        supabaseAdmin
          .from('client_social_posts')
          .select('id', { count: 'exact', head: true })
          .in('account_id', outstandIds),
        supabaseAdmin
          .from('social_import_jobs')
          .select('id', { count: 'exact', head: true })
          .in('outstand_account_id', outstandIds)
          .in('status', ['queued', 'running']),
      ]);
      if ((dailyCnt || 0) === 0 || (pendingImpCnt || 0) > 0 || (postCnt || 0) === 0) {
        shouldAutoSync = true;
      }
    }

    if (shouldAutoSync && targetAccounts.length > 0) {
      for (const acc of targetAccounts) {
        try {
          await syncAccountMetricsAndPosts(acc, sinceDate.toISOString(), untilDate.toISOString());
        } catch (syncErr) {
          console.warn(`Live metrics refresh failed for ${acc.account_name}:`, (syncErr as Error).message);
        }
      }
    }

    const monthWindows = buildMonthWindows(monthsCount);
    const monthKeys = monthWindows.map((w) => w.monthKey);
    const historyEarliestIso = monthWindows[0].sinceIso < prevSinceDate.toISOString()
      ? monthWindows[0].sinceIso
      : prevSinceDate.toISOString();

    let dailyRows: any[] = [];
    let socialPosts: any[] = [];
    let prevPeriodPosts: any[] = [];
    let historyPosts: any[] = [];
    let monthlyRows: any[] = [];

    if (outstandIds.length > 0) {
      const [{ data: dailyData }, { data: allPostsData }, monthlyRes] = await Promise.all([
        supabaseAdmin
          .from('client_social_analytics_daily')
          .select('*')
          .in('account_id', outstandIds)
          .gte('record_date', sinceStr)
          .lte('record_date', untilStr)
          .order('record_date', { ascending: true }),
        supabaseAdmin
          .from('client_social_posts')
          .select('*')
          .in('account_id', outstandIds)
          .gte('posted_at', historyEarliestIso)
          .lte('posted_at', untilDate.toISOString())
          .order('posted_at', { ascending: false }),
        Promise.resolve(
          supabaseAdmin
            .from('client_social_monthly_metrics')
            .select('*')
            .in('account_id', outstandIds)
            .in('month_key', monthKeys)
        ).catch(() => ({ data: null, error: { message: 'missing_monthly_table' } })),
      ]);

      dailyRows = dailyData || [];
      historyPosts = allPostsData || [];

      const sinceMs = sinceDate.getTime();
      const untilMs = untilDate.getTime();
      const prevSinceMs = prevSinceDate.getTime();
      const prevUntilMs = prevUntilDate.getTime();

      socialPosts = historyPosts.filter((p: any) => {
        const ts = Date.parse(p.posted_at || '');
        return ts >= sinceMs && ts <= untilMs;
      });
      prevPeriodPosts = historyPosts.filter((p: any) => {
        const ts = Date.parse(p.posted_at || '');
        return ts >= prevSinceMs && ts <= prevUntilMs;
      });

      if (!monthlyRes?.error) {
        monthlyRows = monthlyRes?.data || [];
        // Auto-populate historical monthly snapshots on first open (or refresh=true) when missing
        if ((monthlyRows.length === 0 || refresh === 'true') && targetAccounts.length > 0) {
          for (const acc of targetAccounts) {
            await syncAccountMonthlyHistory(acc, monthsCount, false).catch(() => {});
          }
          const { data: refreshedMonthly } = await supabaseAdmin
            .from('client_social_monthly_metrics')
            .select('*')
            .in('account_id', outstandIds)
            .in('month_key', monthKeys);
          monthlyRows = refreshedMonthly || monthlyRows;
        }
      }
    }

    // Merge CRM Content Hub items for Story/Carousel deliverables fallback (without double-counting synced content_id)
    const syncedContentIds = new Set(socialPosts.map((p) => p.content_id).filter(Boolean));
    const { data: crmContents } = await supabaseAdmin
      .from('contents')
      .select('id, content_type, publish_status, published_at, scheduled_date, created_at')
      .eq('client_id', clientId);

    const breakdown = { posts: 0, reels: 0, stories: 0, carousels: 0, videos: 0, total: 0 };
    for (const p of socialPosts) {
      if (p.status === 'deleted' || p.status === 'error' || p.status === 'duplicate') continue;
      breakdown.total++;
      if (p.post_type === 'reel') breakdown.reels++;
      else if (p.post_type === 'story') breakdown.stories++;
      else if (p.post_type === 'carousel') breakdown.carousels++;
      else if (p.post_type === 'video') breakdown.videos++;
      else breakdown.posts++;
    }
    for (const c of crmContents || []) {
      if (syncedContentIds.has(c.id)) continue;
      if (c.publish_status !== 'published') continue;
      const dateStr = c.published_at || c.scheduled_date || c.created_at;
      if (!dateStr) continue;
      const ts = Date.parse(dateStr);
      if (ts < sinceDate.getTime() || ts > untilDate.getTime()) continue;
      breakdown.total++;
      if (c.content_type === 'reel') breakdown.reels++;
      else if (c.content_type === 'story') breakdown.stories++;
      else breakdown.posts++;
    }

    await liveMetricsReady;

    // Aggregate KPIs, Previous Period Comparison, Per-Account & Per-Platform Breakdown
    const kpis = {
      followers_count: 0,
      following_count: 0,
      followers_gained: 0,
      followers_lost: 0,
      net_follower_change: 0,
      views: 0,
      impressions: 0,
      reach: 0,
      total_interactions: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      story_views: 0,
      story_interactions: 0,
      messages_received: 0,
      posts_count_reported: 0,
      engagement_rate: 0,
    };
    const prevKpis = {
      followers_count: 0,
      net_follower_change: 0,
      views: 0,
      reach: 0,
      total_interactions: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      output_total: 0,
    };

    const demographicsByAccount: Record<string, any> = {};
    const dailyByAccountLatest = new Map<string, any>();
    for (const d of dailyRows) {
      dailyByAccountLatest.set(d.account_id, d);
    }

    const accountBreakdownRaw: any[] = [];
    const platformAgg = new Map<string, any>();

    for (const acc of targetAccounts) {
      const oid = acc.outstand_account_id || acc.account_id;
      const plat = String(acc.platform || '').toLowerCase();
      const live = liveAccountMetrics[oid];
      const livePrev = livePrevAccountMetrics[oid];
      const latestSnap = dailyByAccountLatest.get(oid);

      const accPosts = socialPosts.filter(
        (p) => p.account_id === oid && p.status !== 'deleted' && p.status !== 'error' && p.status !== 'duplicate'
      );
      const accPrevPosts = prevPeriodPosts.filter(
        (p) => p.account_id === oid && p.status !== 'deleted' && p.status !== 'error' && p.status !== 'duplicate'
      );

      let curSnap: any;
      if (live) {
        curSnap = buildPeriodSnapshotFromMetricsAndPosts(live, accPosts);
        if (!curSnap.acctViews && latestSnap?.views) curSnap.acctViews = Number(latestSnap.views);
        if (!curSnap.acctReach && latestSnap?.reach) curSnap.acctReach = Number(latestSnap.reach);
      } else if (latestSnap) {
        curSnap = buildPeriodSnapshotFromMetricsAndPosts({}, accPosts);
        curSnap.followersCount = Number(latestSnap.followers_count || 0);
        curSnap.followingCount = Number(latestSnap.following_count || 0);
        curSnap.acctViews = Number(latestSnap.views || 0);
        curSnap.acctImpressions = Number(latestSnap.impressions || 0);
        curSnap.acctReach = Number(latestSnap.reach || 0);
        curSnap.acctLikes = Number(latestSnap.likes || 0);
        curSnap.acctComments = Number(latestSnap.comments_count || 0);
        curSnap.acctShares = Number(latestSnap.shares || 0);
        curSnap.acctSaves = Number(latestSnap.saves || 0);
        curSnap.acctInteractions = Number(latestSnap.total_interactions || 0);
        curSnap.storyViews = Number(latestSnap.story_views || 0);
        curSnap.storyInteractions = Number(latestSnap.story_interactions || 0);
        curSnap.followersGained = Number(latestSnap.followers_gained || 0);
        curSnap.followersLost = Number(latestSnap.followers_lost || 0);
        curSnap.netFollowerChange = Number(latestSnap.net_follower_change || 0);
      } else {
        curSnap = buildPeriodSnapshotFromMetricsAndPosts({}, accPosts);
      }

      const prevSnap = livePrev
        ? buildPeriodSnapshotFromMetricsAndPosts(livePrev, accPrevPosts)
        : buildPeriodSnapshotFromMetricsAndPosts({}, accPrevPosts);

      const curOutput =
        curSnap.purePostsCount +
        curSnap.reelsCount +
        curSnap.storiesCount +
        curSnap.carouselsCount +
        curSnap.videosCount;
      const prevOutput =
        prevSnap.purePostsCount +
        prevSnap.reelsCount +
        prevSnap.storiesCount +
        prevSnap.carouselsCount +
        prevSnap.videosCount;

      kpis.followers_count += curSnap.followersCount;
      kpis.following_count += curSnap.followingCount;
      kpis.posts_count_reported += Number(live?.posts_count || curOutput);
      kpis.views += curSnap.acctViews;
      kpis.impressions += curSnap.acctImpressions;
      kpis.reach += curSnap.acctReach;
      kpis.likes += curSnap.acctLikes;
      kpis.comments += curSnap.acctComments;
      kpis.shares += curSnap.acctShares;
      kpis.saves += curSnap.acctSaves;
      kpis.total_interactions += curSnap.acctInteractions;
      kpis.story_views += curSnap.storyViews;
      kpis.story_interactions += curSnap.storyInteractions;
      kpis.followers_gained += curSnap.followersGained;
      kpis.followers_lost += curSnap.followersLost;
      kpis.net_follower_change += curSnap.netFollowerChange;

      prevKpis.followers_count += prevSnap.followersCount;
      prevKpis.net_follower_change += prevSnap.netFollowerChange;
      prevKpis.views += prevSnap.acctViews;
      prevKpis.reach += prevSnap.acctReach;
      prevKpis.total_interactions += prevSnap.acctInteractions;
      prevKpis.likes += prevSnap.acctLikes;
      prevKpis.comments += prevSnap.acctComments;
      prevKpis.shares += prevSnap.acctShares;
      prevKpis.saves += prevSnap.acctSaves;
      prevKpis.output_total += prevOutput;

      accountBreakdownRaw.push({
        id: acc.id,
        outstand_account_id: oid,
        account_name: acc.account_name || acc.username || oid,
        username: acc.username || null,
        avatar_url: acc.avatar_url || null,
        platform: plat,
        followers_count: curSnap.followersCount,
        net_follower_change: curSnap.netFollowerChange,
        views: curSnap.acctViews,
        impressions: curSnap.acctImpressions,
        reach: curSnap.acctReach,
        total_interactions: curSnap.acctInteractions,
        likes: curSnap.acctLikes,
        comments_count: curSnap.acctComments,
        shares: curSnap.acctShares,
        saves: curSnap.acctSaves,
        engagement_rate: curSnap.engagementRate,
        posts_count: curSnap.purePostsCount + curSnap.carouselsCount + curSnap.videosCount,
        reels_count: curSnap.reelsCount,
        stories_count: curSnap.storiesCount,
        output_total: curOutput,
        deltas: {
          views_pct: computePctDelta(curSnap.acctViews, prevSnap.acctViews),
          reach_pct: computePctDelta(curSnap.acctReach, prevSnap.acctReach),
          interactions_pct: computePctDelta(curSnap.acctInteractions, prevSnap.acctInteractions),
          followers_pct: computePctDelta(curSnap.followersCount, prevSnap.followersCount),
          output_pct: computePctDelta(curOutput, prevOutput),
        },
      });

      const pCur = platformAgg.get(plat) || {
        platform: plat,
        account_count: 0,
        followers_count: 0,
        net_follower_change: 0,
        views: 0,
        impressions: 0,
        reach: 0,
        total_interactions: 0,
        likes: 0,
        comments_count: 0,
        shares: 0,
        saves: 0,
        posts_count: 0,
        reels_count: 0,
        stories_count: 0,
        output_total: 0,
        prev_views: 0,
        prev_reach: 0,
        prev_interactions: 0,
        prev_followers: 0,
        prev_output: 0,
      };
      pCur.account_count += 1;
      pCur.followers_count += curSnap.followersCount;
      pCur.net_follower_change += curSnap.netFollowerChange;
      pCur.views += curSnap.acctViews;
      pCur.impressions += curSnap.acctImpressions;
      pCur.reach += curSnap.acctReach;
      pCur.total_interactions += curSnap.acctInteractions;
      pCur.likes += curSnap.acctLikes;
      pCur.comments_count += curSnap.acctComments;
      pCur.shares += curSnap.acctShares;
      pCur.saves += curSnap.acctSaves;
      pCur.posts_count += curSnap.purePostsCount + curSnap.carouselsCount + curSnap.videosCount;
      pCur.reels_count += curSnap.reelsCount;
      pCur.stories_count += curSnap.storiesCount;
      pCur.output_total += curOutput;
      pCur.prev_views += prevSnap.acctViews;
      pCur.prev_reach += prevSnap.acctReach;
      pCur.prev_interactions += prevSnap.acctInteractions;
      pCur.prev_followers += prevSnap.followersCount;
      pCur.prev_output += prevOutput;
      platformAgg.set(plat, pCur);

      if (latestSnap?.demographics_json && Object.keys(latestSnap.demographics_json).length > 0) {
        demographicsByAccount[oid] = {
          accountName: acc.account_name,
          platform: acc.platform,
          ...latestSnap.demographics_json,
        };
      }
    }

    const totalDenom = kpis.reach || kpis.views || kpis.impressions;
    kpis.engagement_rate =
      totalDenom > 0 ? Math.round((kpis.total_interactions / totalDenom) * 10000) / 100 : 0;

    const totalCombinedViews = kpis.views;
    const accountBreakdown = accountBreakdownRaw.map((row) => ({
      ...row,
      share_of_views_pct:
        totalCombinedViews > 0 ? Math.round((row.views / totalCombinedViews) * 1000) / 10 : 0,
    }));

    const platformBreakdown = Array.from(platformAgg.values())
      .map((p) => {
        const denom = p.reach || p.views || p.impressions;
        return {
          platform: p.platform,
          account_count: p.account_count,
          followers_count: p.followers_count,
          net_follower_change: p.net_follower_change,
          views: p.views,
          reach: p.reach,
          total_interactions: p.total_interactions,
          likes: p.likes,
          comments_count: p.comments_count,
          shares: p.shares,
          saves: p.saves,
          engagement_rate: denom > 0 ? Math.round((p.total_interactions / denom) * 10000) / 100 : 0,
          posts_count: p.posts_count,
          reels_count: p.reels_count,
          stories_count: p.stories_count,
          output_total: p.output_total,
          share_of_views_pct:
            totalCombinedViews > 0 ? Math.round((p.views / totalCombinedViews) * 1000) / 10 : 0,
          deltas: {
            views_pct: computePctDelta(p.views, p.prev_views),
            reach_pct: computePctDelta(p.reach, p.prev_reach),
            interactions_pct: computePctDelta(p.total_interactions, p.prev_interactions),
            followers_pct: computePctDelta(p.followers_count, p.prev_followers),
            output_pct: computePctDelta(p.output_total, p.prev_output),
          },
        };
      })
      .sort((a, b) => b.views - a.views);

    const periodComparison = {
      previous_period: {
        since: prevSinceDate.toISOString(),
        until: prevUntilDate.toISOString(),
      },
      views_pct: computePctDelta(kpis.views, prevKpis.views),
      reach_pct: computePctDelta(kpis.reach, prevKpis.reach),
      interactions_pct: computePctDelta(kpis.total_interactions, prevKpis.total_interactions),
      followers_pct: computePctDelta(kpis.followers_count, prevKpis.followers_count),
      likes_pct: computePctDelta(kpis.likes, prevKpis.likes),
      comments_pct: computePctDelta(kpis.comments, prevKpis.comments),
      shares_pct: computePctDelta(kpis.shares, prevKpis.shares),
      saves_pct: computePctDelta(kpis.saves, prevKpis.saves),
      output_pct: computePctDelta(breakdown.total, prevKpis.output_total),
    };

    // Count inbound DM messages for the client in period
    let convQuery = supabaseAdmin
      .from('social_conversations')
      .select('outstand_conversation_id')
      .eq('client_id', clientId);
    if (outstandIds.length > 0 && targetAccounts.length < allAccounts.length) {
      convQuery = convQuery.in('outstand_account_id', targetAccounts.flatMap((a: any) => outstandIdsForAccount(a)));
    }
    const { data: convList } = await convQuery;
    const convIds = (convList || []).map((c: any) => c.outstand_conversation_id).filter(Boolean);
    let dmCount = 0;
    if (convIds.length > 0) {
      const { count } = await supabaseAdmin
        .from('social_messages')
        .select('id', { count: 'exact', head: true })
        .in('outstand_conversation_id', convIds)
        .eq('direction', 'inbound')
        .gte('created_at', sinceDate.toISOString())
        .lte('created_at', untilDate.toISOString());
      dmCount = count || 0;
    }

    kpis.messages_received = dmCount;

    // Group daily snapshots by date for trend charts
    const trendMap = new Map<string, any>();
    for (const d of dailyRows) {
      const existing = trendMap.get(d.record_date) || {
        date: d.record_date,
        followers_count: 0,
        views: 0,
        impressions: 0,
        reach: 0,
        likes: 0,
        comments_count: 0,
        total_interactions: 0,
      };
      existing.followers_count += Number(d.followers_count || 0);
      existing.views += Number(d.views || 0);
      existing.impressions += Number(d.impressions || 0);
      existing.reach += Number(d.reach || 0);
      existing.likes += Number(d.likes || 0);
      existing.comments_count += Number(d.comments_count || 0);
      existing.total_interactions += Number(d.total_interactions || 0);
      trendMap.set(d.record_date, existing);
    }

    const monthlyProgress = buildMonthlyProgressSeries(
      monthKeys,
      monthlyRows,
      historyPosts,
      targetAccounts
    );
    const { rankedPosts, topCombined, topByAccount } = rankTopPosts(socialPosts, rankMetric, 3, 8);
    const formatPerformance = computeFormatPerformance(socialPosts);

    res.json({
      period: { since: sinceDate.toISOString(), until: untilDate.toISOString() },
      accounts: allAccounts,
      scopedAccounts: targetAccounts,
      kpis,
      periodComparison,
      platformBreakdown,
      accountBreakdown,
      publishedBreakdown: breakdown,
      dailyTrend: Array.from(trendMap.values()),
      monthlyProgress,
      topPosts: topCombined,
      topPostsByAccount: topByAccount,
      formatPerformance,
      posts: rankedPosts,
      demographics: demographicsByAccount,
      liveAccountMetrics,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to build client social analytics overview');
  }
});

router.post('/clients/:clientId/sync-history', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { clientId } = req.params;
  const months = Math.max(1, Math.min(12, Number(req.body?.months || 2) || 2));
  const includePostImport = req.body?.includePostImport !== false;
  const forceRefresh = Boolean(req.body?.forceRefresh);

  try {
    const { data: accounts, error } = await supabaseAdmin
      .from('client_social_accounts')
      .select('*')
      .eq('client_id', clientId);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Posts from the same day `months` calendar months ago, which also covers every month rebuilt below.
    const backfillSince = new Date();
    backfillSince.setUTCMonth(backfillSince.getUTCMonth() - months);
    const sinceBackfillIso = backfillSince.toISOString();
    let totalMonthsSynced = 0;
    let queuedImports = 0;
    let monthlyTableWarning: string | undefined;

    for (const acc of accounts || []) {
      if (!acc.outstand_account_id) continue;

      if (includePostImport && acc.platform !== 'x') {
        try {
          const impRes = await enqueueAccountImport(acc, {
            since: sinceBackfillIso,
            // The date bounds the import; a high cap keeps busy pages (Reels count twice on Facebook) from being cut short.
            limit: 1000,
            triggeredBy: req.user!.id,
          });
          if ((impRes as any)?.job) queuedImports += 1;
        } catch {
          // Best-effort post backfill
        }
      }

      await syncAccountMetricsAndPosts(acc).catch(() => {});
      const monthlyRes = await syncAccountMonthlyHistory(acc, months, forceRefresh).catch((err) => ({
        syncedMonths: 0,
        skippedReason: (err as Error)?.message,
      }));
      totalMonthsSynced += monthlyRes.syncedMonths;
      if (monthlyRes.skippedReason) monthlyTableWarning = monthlyRes.skippedReason;
    }

    res.json({
      syncedAccounts: (accounts || []).length,
      totalMonthsSynced,
      queuedImports,
      ...(monthlyTableWarning ? { warning: monthlyTableWarning } : {}),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sync client historical social metrics');
  }
});

router.get('/overview/agency', authMiddleware, socialAgencyOverviewAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const forceRefresh = req.query.refresh === 'true';

    // 1. Load clients & mapped accounts first to detect missing/stale snapshots
    const [{ data: clients }, { data: accounts }] = await Promise.all([
      supabaseAdmin
        .from('clients')
        .select('id, name, company, logo_url')
        .eq('pipeline_stage', 'won')
        .order('name', { ascending: true }),
      supabaseAdmin.from('client_social_accounts').select('*').not('client_id', 'is', null),
    ]);

    const mappedAccounts = (accounts || []).filter((a: any) => Boolean(a.outstand_account_id));
    if (mappedAccounts.length > 0) {
      const mappedIds = mappedAccounts.map((a: any) => a.outstand_account_id);
      const [{ data: existingDaily }, { data: pendingJobs }] = await Promise.all([
        supabaseAdmin.from('client_social_analytics_daily').select('account_id').in('account_id', mappedIds),
        supabaseAdmin.from('social_import_jobs').select('outstand_account_id').in('outstand_account_id', mappedIds).in('status', ['queued', 'running']),
      ]);

      const syncedAccountIds = new Set((existingDaily || []).map((d: any) => d.account_id));
      const pendingImportIds = new Set((pendingJobs || []).map((j: any) => j.outstand_account_id));
      const staleAccounts = forceRefresh
        ? mappedAccounts
        : mappedAccounts.filter((a: any) => !syncedAccountIds.has(a.outstand_account_id) || pendingImportIds.has(a.outstand_account_id));

      for (let i = 0; i < staleAccounts.length; i += 4) {
        await Promise.all(
          staleAccounts.slice(i, i + 4).map((acc: any) =>
            syncAccountMetricsAndPosts(acc).catch(() => {})
          )
        );
      }
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [{ data: daily }, { data: posts }, { data: convs }, { data: comments }] =
      await Promise.all([
        supabaseAdmin
          .from('client_social_analytics_daily')
          .select('*')
          .order('record_date', { ascending: false }),
        supabaseAdmin
          .from('client_social_posts')
          .select('client_id, account_id, platform, post_type, status, posted_at')
          .gte('posted_at', thirtyDaysAgo),
        supabaseAdmin.from('social_conversations').select('client_id, unread_count'),
        supabaseAdmin.from('social_comments').select('client_id, status').eq('status', 'open'),
      ]);

    const latestByAccount = new Map<string, any>();
    for (const d of daily || []) {
      if (!latestByAccount.has(d.account_id)) {
        latestByAccount.set(d.account_id, d);
      }
    }

    const summary = (clients || []).map((c: any) => {
      const clientAccounts = (accounts || []).filter((a: any) => a.client_id === c.id);
      const clientPosts = (posts || []).filter(
        (p: any) => p.client_id === c.id && p.status !== 'deleted' && p.status !== 'error' && p.status !== 'duplicate'
      );

      let followers = 0;
      let views = 0;
      let reach = 0;
      let interactions = 0;
      const platMap = new Map<string, any>();

      for (const acc of clientAccounts) {
        const oid = acc.outstand_account_id || acc.account_id;
        const snap = latestByAccount.get(oid);
        const f = Number(snap?.followers_count || 0);
        const v = Number(snap?.views || snap?.impressions || 0);
        const r = Number(snap?.reach || 0);
        const inter = Number(snap?.total_interactions || 0);

        followers += f;
        views += v;
        reach += r;
        interactions += inter;

        const platKey = String(acc.platform || '').toLowerCase();
        const accPosts = clientPosts.filter((p: any) => p.account_id === oid);
        const existingPlat = platMap.get(platKey) || {
          platform: platKey,
          accountCount: 0,
          followers: 0,
          views: 0,
          reach: 0,
          interactions: 0,
          postsCount: 0,
          reelsCount: 0,
          storiesCount: 0,
        };
        existingPlat.accountCount += 1;
        existingPlat.followers += f;
        existingPlat.views += v;
        existingPlat.reach += r;
        existingPlat.interactions += inter;
        existingPlat.postsCount += accPosts.filter((p: any) => p.post_type !== 'reel' && p.post_type !== 'story').length;
        existingPlat.reelsCount += accPosts.filter((p: any) => p.post_type === 'reel').length;
        existingPlat.storiesCount += accPosts.filter((p: any) => p.post_type === 'story').length;
        platMap.set(platKey, existingPlat);
      }

      const postsCount = clientPosts.filter((p: any) => p.post_type !== 'reel' && p.post_type !== 'story').length;
      const reelsCount = clientPosts.filter((p: any) => p.post_type === 'reel').length;
      const storiesCount = clientPosts.filter((p: any) => p.post_type === 'story').length;

      const unreadDms = (convs || [])
        .filter((cv: any) => cv.client_id === c.id)
        .reduce((sum: number, cv: any) => sum + Number(cv.unread_count || 0), 0);
      const openComments = (comments || []).filter((cm: any) => cm.client_id === c.id).length;

      return {
        client: c,
        accountCount: clientAccounts.length,
        platforms: Array.from(new Set(clientAccounts.map((a: any) => a.platform))),
        platformBreakdown: Array.from(platMap.values()).sort((a, b) => b.views - a.views),
        hasTokenIssue: clientAccounts.some((a: any) => a.token_status === 'expired'),
        followers,
        views,
        reach,
        interactions,
        postsCount,
        reelsCount,
        storiesCount,
        unreadDms,
        openComments,
      };
    });

    res.json({ clients: summary });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch agency social summary');
  }
});

router.post('/accounts/:id/sync-metrics', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const account = await resolveAccountByIdOrOutstandId(String(req.params.id));
    if (!account) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }
    const result = await syncAccountMetricsAndPosts(account, req.body?.since, req.body?.until);
    res.json({ success: true, result });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sync account metrics');
  }
});

router.get('/posts/:postId/analytics', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const includeRetention = req.query.includeRetention === 'true';
    const analytics = await syncSinglePostAnalytics(String(req.params.postId), includeRetention);
    res.json({ analytics });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch post analytics');
  }
});

router.post('/accounts/:id/import', authMiddleware, socialAccountManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { since, until, limit = 50 } = req.body;
  try {
    const account = await resolveAccountByIdOrOutstandId(String(req.params.id));
    if (!account) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }
    const result = await enqueueAccountImport(account, {
      since,
      until,
      limit: Number(limit),
      triggeredBy: req.user!.id,
    });
    res.status(202).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to trigger historical post import', 'import');
  }
});

router.get('/accounts/:id/imports', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const account = await resolveAccountByIdOrOutstandId(String(req.params.id));
    if (!account || !account.outstand_account_id) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }

    const remoteResp: any = await outstandClient.listImportJobs(account.outstand_account_id);
    const remoteJobs: any[] = remoteResp?.data || remoteResp?.jobs || (Array.isArray(remoteResp) ? remoteResp : []);

    for (const j of remoteJobs) {
      await supabaseAdmin.from('social_import_jobs').upsert(
        {
          outstand_import_id: j.id,
          social_account_uuid: account.id,
          outstand_account_id: account.outstand_account_id,
          since: j.since || null,
          until: j.until || null,
          post_limit: j.limit ?? null,
          status: j.status,
          imported_count: j.imported ?? 0,
          skipped_count: j.skipped ?? 0,
          failed_count: j.failed ?? 0,
          error: j.error || null,
          completed_at: j.completedAt || null,
        },
        { onConflict: 'outstand_import_id' }
      );
    }

    const { data: localJobs } = await supabaseAdmin
      .from('social_import_jobs')
      .select('*')
      .eq('outstand_account_id', account.outstand_account_id)
      .order('created_at', { ascending: false });

    res.json({ jobs: localJobs || [] });
  } catch (err) {
    handleRouteError(res, err, 'Failed to list post import jobs');
  }
});

// GET /api/social/accounts/:id/imports/:importId — One import's progress for the import dialog.
// Once Outstand finishes, pulls the new posts into the CRM and reports this account's post totals.
/**
 * One import job's status: refreshed from Outstand while it is queued or running. Once it has
 * finished, its posts are pulled into the CRM (once per import, shared with the import dialog).
 */
async function refreshImportJob(
  account: any,
  importId: string
): Promise<{ job: any; sync: 'waiting' | 'running' | 'done' } | null> {
  let { data: job } = await supabaseAdmin
    .from('social_import_jobs')
    .select('*')
    .eq('outstand_import_id', importId)
    .maybeSingle();

  if (!job || ['queued', 'running'].includes(String(job.status))) {
    const remoteResp: any = await outstandClient.listImportJobs(account.outstand_account_id);
    const remoteJobs: any[] = remoteResp?.data || remoteResp?.jobs || (Array.isArray(remoteResp) ? remoteResp : []);
    const rj = remoteJobs.find((j) => String(j.id) === importId);
    if (rj) {
      const { data: updated } = await supabaseAdmin
        .from('social_import_jobs')
        .update({
          status: rj.status,
          imported_count: Number(rj.imported ?? 0),
          skipped_count: Number(rj.skipped ?? 0),
          failed_count: Number(rj.failed ?? 0),
          error: rj.error || null,
          completed_at: rj.completedAt || null,
        })
        .eq('outstand_import_id', importId)
        .select('*')
        .maybeSingle();
      job = updated || { ...(job || {}), status: rj.status, imported_count: rj.imported, skipped_count: rj.skipped, failed_count: rj.failed, error: rj.error };
    }
  }
  if (!job) return null;
  const finished = ['completed', 'partial', 'failed'].includes(String(job.status));
  let sync: 'waiting' | 'running' | 'done' = 'waiting';
  if (finished && job.status !== 'failed') {
    sync = syncAfterImport(account, importId).done ? 'done' : 'running';
  } else if (finished) {
    sync = 'done';
  }
  return { job, sync };
}

// Anyone who answers comments, or manages a client's accounts, can pull in posts made in the apps.
const socialImportTodayAccess = requireAnyFeature([
  'social.inbox.comments',
  'closed_clients.social.inbox',
  'social.action.manage_accounts',
  'closed_clients.social.analytics',
]);

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

/**
 * Imports the last 24 hours of posts from every linked page (or one client's pages), so posts
 * published straight from Facebook, Instagram or TikTok show in the CRM and their comments can be
 * answered. Each newly imported post counts as one Outstand post; posts already imported are skipped.
 */
router.post('/import-today', authMiddleware, socialImportTodayAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const clientId = req.body?.clientId ? String(req.body.clientId) : null;
  const accountId = req.body?.accountId ? String(req.body.accountId) : null;
  try {
    let candidates: any[] = [];
    if (accountId) {
      const acc = await resolveAccountByIdOrOutstandId(accountId);
      if (acc) candidates = [acc];
    } else {
      let query = supabaseAdmin
        .from('client_social_accounts')
        .select('*')
        .not('client_id', 'is', null)
        .not('outstand_account_id', 'is', null);
      if (clientId) query = query.eq('client_id', clientId);
      const { data, error } = await query;
      if (error) {
        res.status(500).json({ error: error.message, code: 'server_error' });
        return;
      }
      candidates = data || [];
    }

    const seen = new Set<string>();
    const targets: any[] = [];
    for (const acc of candidates) {
      const network = String(acc.platform || '').toLowerCase();
      if (!acc.outstand_account_id || network === 'x' || network === 'twitter') continue;
      if (seen.has(acc.outstand_account_id)) continue;
      seen.add(acc.outstand_account_id);
      targets.push(acc);
    }
    if (targets.length === 0) {
      res.status(404).json({ error: 'No connected pages to import posts from.', code: 'no_accounts' });
      return;
    }

    // A second click within a few minutes follows the import already running instead of starting another.
    const { data: runningJobs } = await supabaseAdmin
      .from('social_import_jobs')
      .select('outstand_import_id, outstand_account_id')
      .in('outstand_account_id', targets.map((a) => a.outstand_account_id))
      .in('status', ['queued', 'running'])
      .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
    const runningByAccount = new Map<string, string>();
    for (const j of runningJobs || []) runningByAccount.set(String(j.outstand_account_id), String(j.outstand_import_id));

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const jobs: Array<{ accountId: string; accountName: string; platform: string; importId: string }> = [];
    const failures: Array<{ accountId: string; accountName: string; platform: string; error: string; code: string }> = [];

    await inBatches(targets, 4, async (acc) => {
      const base = {
        accountId: String(acc.id),
        accountName: String(acc.account_name || acc.username || acc.outstand_account_id),
        platform: String(acc.platform || '').toLowerCase(),
      };
      if (acc.token_status === 'expired') {
        failures.push({ ...base, code: 'token_expired', error: 'The connection has expired. Reconnect the account.' });
        return;
      }
      const running = runningByAccount.get(String(acc.outstand_account_id));
      if (running) {
        jobs.push({ ...base, importId: running });
        return;
      }
      try {
        const result: any = await enqueueAccountImport(acc, { since, limit: 50, triggeredBy: req.user!.id });
        const importId = result?.job?.outstand_import_id || result?.job?.id;
        if (importId) jobs.push({ ...base, importId: String(importId) });
        else failures.push({ ...base, code: 'not_supported', error: result?.skippedReason || 'Outstand did not start an import.' });
      } catch (err) {
        const mapped =
          err instanceof OutstandApiError
            ? classifyOutstandError(err.status, err.details, err.message, 'import')
            : { code: 'server_error', error: (err as Error).message };
        failures.push({ ...base, code: mapped.code, error: mapped.error });
      }
    });

    res.status(202).json({ since, jobs, failures });
  } catch (err) {
    handleRouteError(res, err, "Failed to import today's posts", 'import');
  }
});

/** Progress of the imports started by /import-today. Finished imports have their posts pulled into the CRM. */
router.post('/import-today/status', authMiddleware, socialImportTodayAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const requested: Array<{ accountId: string; importId: string }> = Array.isArray(req.body?.jobs)
    ? req.body.jobs.slice(0, 60)
    : [];
  try {
    const statuses: any[] = [];
    await inBatches(requested, 5, async ({ accountId, importId }) => {
      if (!accountId || !importId) return;
      try {
        const account = await resolveAccountByIdOrOutstandId(String(accountId));
        const refreshed = account?.outstand_account_id ? await refreshImportJob(account, String(importId)) : null;
        if (!refreshed) {
          statuses.push({ accountId, importId, status: 'unknown', sync: 'done', imported: 0, skipped: 0, failed: 0, error: 'Import not found' });
          return;
        }
        const { job, sync } = refreshed;
        statuses.push({
          accountId,
          importId,
          status: String(job.status),
          sync,
          imported: Number(job.imported_count ?? 0),
          skipped: Number(job.skipped_count ?? 0),
          failed: Number(job.failed_count ?? 0),
          error: job.error || null,
        });
      } catch (err) {
        // One page failing to report must not hide the others; it is asked again on the next check.
        statuses.push({ accountId, importId, status: 'running', sync: 'waiting', imported: 0, skipped: 0, failed: 0, error: (err as Error).message });
      }
    });
    res.json({ statuses });
  } catch (err) {
    handleRouteError(res, err, 'Failed to check imports', 'import');
  }
});

router.get('/accounts/:id/imports/:importId', authMiddleware, socialClientAnalyticsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const account = await resolveAccountByIdOrOutstandId(String(req.params.id));
    if (!account || !account.outstand_account_id) {
      res.status(404).json({ error: 'Social account not found' });
      return;
    }
    const importId = String(req.params.importId);
    const refreshed = await refreshImportJob(account, importId);
    if (!refreshed) {
      res.status(404).json({ error: 'Import job not found' });
      return;
    }
    const { job, sync } = refreshed;

    let totals: { posts: number; hiddenReelCopies: number } | null = null;
    if (sync === 'done') {
      const [{ count: posts }, { count: hidden }] = await Promise.all([
        supabaseAdmin.from('client_social_posts').select('id', { count: 'exact', head: true })
          .eq('account_id', account.outstand_account_id).not('status', 'in', '(duplicate,deleted,error)'),
        supabaseAdmin.from('client_social_posts').select('id', { count: 'exact', head: true })
          .eq('account_id', account.outstand_account_id).eq('status', 'duplicate'),
      ]);
      totals = { posts: posts || 0, hiddenReelCopies: hidden || 0 };
    }

    res.json({ job, sync, totals });
  } catch (err) {
    handleRouteError(res, err, 'Failed to read import status');
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// UNIFIED INBOX: DMS & COMMENTS MODERATION
// ═══════════════════════════════════════════════════════════════════════════

router.get('/inbox/unread-count', authMiddleware, socialInboxReadAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [{ data: convs }, { count: openComments }] = await Promise.all([
      supabaseAdmin.from('social_conversations').select('unread_count').gt('unread_count', 0),
      supabaseAdmin.from('social_comments').select('id', { count: 'exact', head: true }).eq('status', 'open').eq('is_deleted', false),
    ]);
    const unreadDms = (convs || []).reduce((acc: number, c: any) => acc + Number(c.unread_count || 0), 0);
    res.json({ unreadDms, openComments: openComments || 0, total: unreadDms + (openComments || 0) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch unread inbox counters');
  }
});

router.get('/inbox/conversations', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { clientId, accountId, network, status, unreadOnly, sync } = req.query;
  try {
    const accountFilterIds = accountId ? await expandAccountFilterIds(String(accountId)) : null;
    let syncError: string | null = null;
    if (sync === 'recent') {
      // Inbox polling: one shared, throttled pull of recently active conversations.
      try {
        const result = await syncRecentConversations();
        if (result.errors.length > 0) {
          syncError = result.errors[0] + (result.errors.length > 1 ? ` (+${result.errors.length - 1} more)` : '');
        }
      } catch (syncErr) {
        syncError = (syncErr as Error).message;
      }
    } else if (sync === 'true') {
      try {
        const errors: string[] = [];
        for (const syncAccountId of accountFilterIds || [undefined]) {
          const syncResult = await syncRemoteConversationsAndMessages({
            ...(syncAccountId ? { accountId: syncAccountId } : {}),
            ...(network ? { network: String(network).toLowerCase() } : {}),
            includeMessages: true,
          });
          errors.push(...syncResult.errors);
        }
        if (errors.length > 0) {
          syncError = errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} more)` : '');
        }
      } catch (syncErr) {
        syncError = (syncErr as Error).message;
        console.warn('Conversation sync warning:', syncError);
      }
    }

    let query = supabaseAdmin
      .from('social_conversations')
      // account = the page/profile that received the DM, so the inbox can show it even when
      // that page is not yet assigned to a CRM client.
      .select('*, client:clients(id, name, company), account:client_social_accounts(id, account_name, username, nickname, avatar_url)')
      .order('last_message_at', { ascending: false, nullsFirst: false });

    if (clientId) query = query.eq('client_id', String(clientId));
    if (accountFilterIds) query = query.in('outstand_account_id', accountFilterIds);
    if (network) query = query.eq('network', String(network).toLowerCase());
    if (status && status !== 'all') {
      if (status === 'open') query = query.in('status', ['open', 'active']);
      else query = query.eq('status', String(status));
    }
    if (unreadOnly === 'true') query = query.gt('unread_count', 0);

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const enriched = (data || []).map((c: any) => ({
      ...c,
      replyWindow: computeReplyWindowStatus(c.network, c.last_inbound_at),
    }));
    res.json({ conversations: enriched, syncError });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load conversations');
  }
});

router.get('/inbox/conversations/:id/messages', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const sync = req.query.sync !== 'false';
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
    const { data: conv } = await supabaseAdmin
      .from('social_conversations')
      .select('*, client:clients(id, name, company)')
      .eq(isUuid ? 'id' : 'outstand_conversation_id', id)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    let syncError: string | null = null;
    if (sync) {
      try {
        await syncMessagesForConversation(conv.id, conv.outstand_conversation_id);
      } catch (syncErr) {
        syncError = (syncErr as Error).message;
        console.warn('Message sync warning:', syncError);
      }
    }

    const { data: messages, error } = await supabaseAdmin
      .from('social_messages')
      .select('*, sender:profiles(id, name, avatar_url, role)')
      .eq('conversation_uuid', conv.id)
      .order('created_at', { ascending: true });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      conversation: {
        ...conv,
        replyWindow: computeReplyWindowStatus(conv.network, conv.last_inbound_at),
      },
      messages: messages || [],
      syncError,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch conversation messages');
  }
});

router.post('/inbox/conversations/:id/reply', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { content, media_urls, scheduled_at, instagram } = req.body;

  if (!content && (!media_urls || media_urls.length === 0)) {
    res.status(400).json({ error: 'Reply content or at least one media attachment is required' });
    return;
  }

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
    const { data: conv } = await supabaseAdmin
      .from('social_conversations')
      .select('*')
      .eq(isUuid ? 'id' : 'outstand_conversation_id', id)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const win = computeReplyWindowStatus(conv.network, conv.last_inbound_at);
    if (win.requiresWindow && !win.isWindowOpen && instagram?.tag !== 'HUMAN_AGENT') {
      res.status(422).json({
        error: 'Meta 24-hour customer reply window has expired. Only messages using HUMAN_AGENT tag (within 7 days, if enabled) or a fresh customer reply can be sent.',
        replyWindow: win,
      });
      return;
    }

    const sendResp: any = await outstandClient.sendConversationMessage(conv.outstand_conversation_id, {
      ...(content ? { content } : {}),
      ...(Array.isArray(media_urls) && media_urls.length > 0 ? { media_urls } : {}),
      ...(scheduled_at ? { scheduled_at } : {}),
      ...(instagram ? { instagram } : {}),
    });

    const msgObj = sendResp?.message || sendResp?.data?.message || sendResp?.data || sendResp || {};
    // Always store and return the CRM's own column shape, never Outstand's raw camelCase object.
    const msgRow = {
      ...normalizeRemoteMessage(
        {
          ...msgObj,
          direction: 'outbound',
          source: 'api',
          status: msgObj?.status || 'pending',
          content: content || msgObj?.content || null,
          mediaUrls: msgObj?.mediaUrls || media_urls || [],
          createdAt: msgObj?.createdAt || new Date().toISOString(),
        },
        conv.id,
        conv.outstand_conversation_id
      ),
      quick_replies: instagram?.quick_replies || null,
      buttons: instagram?.buttons || null,
      scheduled_at: scheduled_at || null,
      sent_by_user_id: req.user!.id,
    };

    const { data: savedMsg, error: saveErr } = await supabaseAdmin
      .from('social_messages')
      .upsert(msgRow, { onConflict: 'outstand_message_id' })
      .select('*')
      .single();

    // Replying means the customer's messages were read.
    await markConversationReadEverywhere(conv);
    await Promise.all([
      supabaseAdmin
        .from('social_conversations')
        .update({
          last_message_preview: content || '[Attachment]',
          last_message_at: new Date().toISOString(),
          unread_count: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', conv.id),
      supabaseAdmin.from('social_reply_logs').insert({
        client_id: conv.client_id,
        user_id: req.user!.id,
        reply_kind: 'dm_reply',
        network: conv.network,
        target_id: conv.outstand_conversation_id,
        outstand_account_id: conv.outstand_account_id,
        body_preview: (content || '[media]').slice(0, 140),
      }),
    ]);

    if (saveErr) {
      console.warn('DM reply sent but not saved locally:', saveErr.message);
    }
    res.status(202).json({
      message: savedMsg || { id: `pending-${Date.now()}`, ...msgRow },
      ...(saveErr ? { warning: `Reply was sent but could not be saved in the CRM: ${saveErr.message}` } : {}),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send DM reply', 'dm_reply');
  }
});

router.post('/inbox/conversations/:id/read', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(req.params.id));
    const { data: conv } = await supabaseAdmin
      .from('social_conversations')
      .select('*')
      .eq(isUuid ? 'id' : 'outstand_conversation_id', req.params.id)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    await markConversationReadEverywhere(conv);

    res.json({ success: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to mark conversation read');
  }
});

router.patch('/inbox/conversations/:id/status', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { status } = req.body;
  if (!['open', 'resolved', 'archived'].includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('social_conversations')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select('*')
      .single();
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ conversation: data });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update conversation status');
  }
});

router.post('/inbox/conversations/:id/messages/:messageId/react', authMiddleware, socialDmAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id, messageId } = req.params;
  const { emoji } = req.body;
  try {
    const { data: conv } = await supabaseAdmin
      .from('social_conversations')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    if (emoji) {
      await outstandClient.reactToMessage(conv.outstand_conversation_id, String(messageId), String(emoji));
    } else {
      await outstandClient.removeMessageReaction(conv.outstand_conversation_id, String(messageId));
    }

    await supabaseAdmin
      .from('social_messages')
      .update({ reaction: emoji || null })
      .eq('outstand_message_id', String(messageId));

    if (emoji) {
      await supabaseAdmin.from('social_reply_logs').insert({
        client_id: conv.client_id,
        user_id: req.user!.id,
        reply_kind: 'dm_reaction',
        network: conv.network,
        target_id: String(messageId),
        outstand_account_id: conv.outstand_account_id,
        body_preview: String(emoji),
      });
    }

    res.json({ success: true, reaction: emoji || null });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update DM reaction');
  }
});

// ── Comments Moderation ──────────────────────────────────────────────────

const COMMENT_POST_FIELDS = 'outstand_post_id, post_id, caption, media_url, permalink, post_type, posted_at';

/**
 * Attach the post each comment was written on (caption, thumbnail, link) as `post`.
 * Comments synced from Outstand carry its post ID; webhook comments on imported posts may only
 * carry the network's post ID, which Facebook sends as "pageId_postId" while some stored posts
 * keep only "postId", so both forms are matched.
 */
export async function attachPostsToComments(comments: any[]): Promise<any[]> {
  if (comments.length === 0) return comments;
  const byOutstandId = new Map<string, any>();
  const byPlatformId = new Map<string, any>();
  const suffixOf = (id: string) => (id.includes('_') ? id.split('_').pop() || id : id);

  const outstandIds = [...new Set(comments.map((c) => c.outstand_post_id).filter(Boolean).map(String))];
  if (outstandIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from('client_social_posts')
      .select(COMMENT_POST_FIELDS)
      .in('outstand_post_id', outstandIds);
    if (error) console.warn('Comment posts lookup warning:', error.message);
    for (const p of data || []) byOutstandId.set(String(p.outstand_post_id), p);
  }

  const unmatchedPlatformIds = [
    ...new Set(
      comments
        .filter((c) => !(c.outstand_post_id && byOutstandId.has(String(c.outstand_post_id))))
        .map((c) => String(c.platform_post_id || '').trim())
        .filter(Boolean)
    ),
  ];
  if (unmatchedPlatformIds.length > 0) {
    const candidates = [...new Set(unmatchedPlatformIds.flatMap((id) => [id, suffixOf(id)]))];
    const { data, error } = await supabaseAdmin
      .from('client_social_posts')
      .select(COMMENT_POST_FIELDS)
      .in('post_id', candidates);
    if (error) console.warn('Comment posts lookup warning:', error.message);
    for (const p of data || []) {
      byPlatformId.set(String(p.post_id), p);
      byPlatformId.set(suffixOf(String(p.post_id)), p);
    }
  }

  return comments.map((c) => {
    const platformId = String(c.platform_post_id || '').trim();
    const post =
      (c.outstand_post_id && byOutstandId.get(String(c.outstand_post_id))) ||
      (platformId && (byPlatformId.get(platformId) || byPlatformId.get(suffixOf(platformId)))) ||
      null;
    return {
      ...c,
      post: post
        ? {
            outstand_post_id: post.outstand_post_id || null,
            caption: post.caption || null,
            media_url: post.media_url || null,
            permalink: post.permalink || null,
            post_type: post.post_type || null,
            posted_at: post.posted_at || null,
          }
        : null,
    };
  });
}

router.get('/inbox/comments', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { clientId, accountId, network, status } = req.query;
  try {
    let query = supabaseAdmin
      .from('social_comments')
      // account = the page the comment was written on
      .select('*, client:clients(id, name, company), account:client_social_accounts(id, account_name, username, nickname)')
      .eq('is_deleted', false)
      .order('commented_at', { ascending: false });

    if (clientId) query = query.eq('client_id', String(clientId));
    if (accountId) query = query.in('outstand_account_id', await expandAccountFilterIds(String(accountId)));
    if (network) query = query.eq('network', String(network).toLowerCase());
    if (status && status !== 'all') query = query.eq('status', String(status));

    const { data, error } = await query.limit(150);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ comments: await attachPostsToComments(data || []) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to list social comments');
  }
});

router.post('/inbox/posts/:outstandPostId/sync-comments', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { outstandPostId } = req.params;
  const { accountId } = req.body;
  try {
    const { data: postRow } = await supabaseAdmin
      .from('client_social_posts')
      .select('*')
      .eq('outstand_post_id', outstandPostId)
      .maybeSingle();

    const account = await resolveAccountByIdOrOutstandId(String(accountId || postRow?.account_id));
    if (!account) {
      res.status(404).json({ error: 'Social account for post not found' });
      return;
    }

    const syncedCount = await syncCommentsForPost(String(outstandPostId), account, postRow?.post_id);
    res.json({ syncedCount });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sync post comments');
  }
});

/**
 * The Outstand post a comment belongs to. The comment webhook only carries Outstand's post ID for
 * posts published through Outstand, so for imported posts look it up by the network's post ID.
 * Facebook sends that ID as "pageId_postId" while some stored posts keep only "postId".
 */
async function resolveOutstandPostIdForComment(comment: any): Promise<string | null> {
  if (comment.outstand_post_id) return String(comment.outstand_post_id);
  const platformPostId = String(comment.platform_post_id || '').trim();
  if (!platformPostId) return null;
  const suffix = platformPostId.includes('_') ? platformPostId.split('_').pop() || platformPostId : platformPostId;
  const matches = (postId: string) =>
    postId === platformPostId || postId === suffix || postId.endsWith(`_${suffix}`);

  let { data: rows } = await supabaseAdmin
    .from('client_social_posts')
    .select('outstand_post_id, post_id')
    .in('post_id', [...new Set([platformPostId, suffix])])
    .not('outstand_post_id', 'is', null)
    .limit(5);
  if (!rows?.length) {
    ({ data: rows } = await supabaseAdmin
      .from('client_social_posts')
      .select('outstand_post_id, post_id')
      .like('post_id', `%${suffix}`)
      .not('outstand_post_id', 'is', null)
      .limit(5));
  }
  const found = (rows || []).find((r: any) => r.outstand_post_id && matches(String(r.post_id)));
  if (!found) return null;
  // Remember it, so the next reply on this comment needs no lookup.
  await supabaseAdmin
    .from('social_comments')
    .update({ outstand_post_id: found.outstand_post_id })
    .eq('id', comment.id);
  return String(found.outstand_post_id);
}

router.post('/inbox/comments/:id/reply', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { content } = req.body;
  if (!content || !String(content).trim()) {
    res.status(400).json({ error: 'Reply content is required' });
    return;
  }

  try {
    const { data: comment } = await supabaseAdmin
      .from('social_comments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!comment) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }

    const account = await resolveAccountByIdOrOutstandId(comment.outstand_account_id);
    const postKey = await resolveOutstandPostIdForComment(comment);
    if (!postKey) {
      // Outstand only replies on posts it published or imported; a post made in the Facebook or
      // Instagram app has to be imported first.
      res.status(409).json({
        error: "This post is not in the CRM yet. Import today's posts, then reply again.",
        code: 'post_not_imported',
        accountId: comment.outstand_account_id,
        clientId: comment.client_id,
      });
      return;
    }
    const replyResp: any = await outstandClient.createPostReply(postKey, {
      content: String(content).trim(),
      platform_post_id: comment.platform_post_id,
      account_username: account?.username || account?.nickname || undefined,
      parent_comment_id: comment.comment_id,
    });

    await Promise.all([
      supabaseAdmin
        .from('social_comments')
        .update({
          status: 'replied',
          replied_count: Number(comment.replied_count || 0) + 1,
        })
        .eq('id', comment.id),
      supabaseAdmin.from('social_reply_logs').insert({
        client_id: comment.client_id,
        user_id: req.user!.id,
        reply_kind: 'comment_reply',
        network: comment.network,
        target_id: comment.comment_id,
        outstand_account_id: comment.outstand_account_id,
        body_preview: String(content).trim().slice(0, 140),
      }),
    ]);

    res.status(201).json({ reply: replyResp });
  } catch (err) {
    handleRouteError(res, err, 'Failed to reply to comment', 'comment_reply');
  }
});

router.post('/inbox/comments/:id/private-reply', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { content, quick_replies } = req.body;
  if (!content || !String(content).trim()) {
    res.status(400).json({ error: 'Private reply content is required' });
    return;
  }

  try {
    const { data: comment } = await supabaseAdmin
      .from('social_comments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!comment) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }
    if (comment.private_reply_sent) {
      res.status(409).json({ error: 'A private reply has already been sent for this comment' });
      return;
    }

    const body: any = {
      social_account_id: comment.outstand_account_id,
      content: String(content).trim(),
    };
    if (comment.network === 'instagram') {
      if (!comment.author_id) {
        res.status(400).json({ error: 'Instagram author_id is missing on this comment' });
        return;
      }
      body.instagram = {
        comment_id: comment.comment_id,
        author_id: comment.author_id,
        ...(Array.isArray(quick_replies) && quick_replies.length > 0 ? { quick_replies } : {}),
      };
    } else if (comment.network === 'facebook') {
      body.facebook = { comment_id: comment.comment_id };
    } else if (comment.network === 'x') {
      body.x = { comment_id: comment.comment_id };
    } else {
      res.status(400).json({ error: `Comment-to-DM is not supported on ${comment.network}` });
      return;
    }

    const startResp: any = await outstandClient.startConversation(body);
    const outstandConvId = startResp?.conversation?.id || startResp?.data?.conversation?.id || startResp?.id;

    await Promise.all([
      supabaseAdmin
        .from('social_comments')
        .update({
          private_reply_sent: true,
          private_reply_conversation_id: outstandConvId ? String(outstandConvId) : null,
          status: 'replied',
        })
        .eq('id', comment.id),
      supabaseAdmin.from('social_reply_logs').insert({
        client_id: comment.client_id,
        user_id: req.user!.id,
        reply_kind: 'comment_to_dm',
        network: comment.network,
        target_id: comment.comment_id,
        outstand_account_id: comment.outstand_account_id,
        body_preview: String(content).trim().slice(0, 140),
      }),
    ]);

    res.status(201).json({ result: startResp });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send Comment-to-DM private reply', 'private_reply');
  }
});

router.patch('/inbox/comments/:id/hide', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const hidden = Boolean(req.body?.hidden ?? true);
  try {
    const { data: comment } = await supabaseAdmin
      .from('social_comments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!comment) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }

    const account = await resolveAccountByIdOrOutstandId(comment.outstand_account_id);
    const postKey = comment.outstand_post_id || comment.platform_post_id;
    const selector = {
      hidden,
      platform_post_id: comment.platform_post_id,
      account_username: account?.username || account?.nickname || undefined,
    };

    if (comment.network === 'instagram') {
      await outstandClient.hideInstagramComment(postKey, comment.comment_id, selector);
    } else if (comment.network === 'threads') {
      await outstandClient.hideThreadsReply(postKey, comment.comment_id, selector);
    } else {
      res.status(400).json({
        error: `Hide/unhide comment is only supported for Instagram and Threads (got ${comment.network})`,
        code: 'hide_not_supported',
      });
      return;
    }

    await Promise.all([
      supabaseAdmin
        .from('social_comments')
        .update({ is_hidden: hidden, status: hidden ? 'hidden' : 'open' })
        .eq('id', comment.id),
      supabaseAdmin.from('social_reply_logs').insert({
        client_id: comment.client_id,
        user_id: req.user!.id,
        reply_kind: 'hide_comment',
        network: comment.network,
        target_id: comment.comment_id,
        outstand_account_id: comment.outstand_account_id,
        body_preview: hidden ? 'hidden' : 'unhidden',
      }),
    ]);

    res.json({ success: true, hidden });
  } catch (err) {
    handleRouteError(res, err, 'Failed to toggle comment visibility', 'comment_moderation');
  }
});

router.delete('/inbox/comments/:id', authMiddleware, socialCommentAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data: comment } = await supabaseAdmin
      .from('social_comments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!comment) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }

    const postKey = comment.outstand_post_id || comment.platform_post_id;
    await outstandClient.deleteComment(postKey, comment.comment_id);

    await Promise.all([
      supabaseAdmin
        .from('social_comments')
        .update({ is_deleted: true, status: 'resolved' })
        .eq('id', comment.id),
      supabaseAdmin.from('social_reply_logs').insert({
        client_id: comment.client_id,
        user_id: req.user!.id,
        reply_kind: 'delete_comment',
        network: comment.network,
        target_id: comment.comment_id,
        outstand_account_id: comment.outstand_account_id,
        body_preview: (comment.text || '').slice(0, 80),
      }),
    ]);

    res.json({ success: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete comment', 'comment_moderation');
  }
});

router.get('/inbox/moderator-stats', authMiddleware, socialLeaderboardAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { since, until } = req.query;
  try {
    const sinceIso = since ? new Date(String(since)).toISOString() : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const untilIso = until ? new Date(String(until)).toISOString() : new Date().toISOString();

    const { data: logs, error } = await supabaseAdmin
      .from('social_reply_logs')
      .select('user_id, reply_kind, created_at, user:profiles(id, name, avatar_url, role)')
      .gte('created_at', sinceIso)
      .lte('created_at', untilIso);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const byUser = new Map<string, any>();
    for (const row of logs || []) {
      const uid = row.user_id || 'unknown';
      const entry = byUser.get(uid) || {
        user: (row as any).user || { id: uid, name: 'Team Member', role: 'moderation' },
        dms_replied: 0,
        comments_replied: 0,
        comment_to_dm: 0,
        total_actions: 0,
      };
      entry.total_actions++;
      if (row.reply_kind === 'dm_reply') entry.dms_replied++;
      else if (row.reply_kind === 'comment_reply') entry.comments_replied++;
      else if (row.reply_kind === 'comment_to_dm') entry.comment_to_dm++;
      byUser.set(uid, entry);
    }

    res.json({ stats: Array.from(byUser.values()) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to fetch moderator stats');
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// MEDIA UPLOAD & POST SCHEDULING LIFECYCLE
// ═══════════════════════════════════════════════════════════════════════════

router.post('/media/upload', authMiddleware, contentSchedulerAccess, mediaUpload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No media file provided' });
      return;
    }
    const uploaded = await outstandClient.uploadMediaBuffer(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype || 'application/octet-stream'
    );
    res.status(201).json(uploaded);
  } catch (err) {
    handleRouteError(res, err, 'Failed to upload media to Outstand');
  }
});

router.post('/posts/publish-content/:contentId', authMiddleware, contentSchedulerAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data: contentRow, error } = await supabaseAdmin
      .from('contents')
      .select('*')
      .eq('id', req.params.contentId)
      .single();

    if (error || !contentRow) {
      res.status(404).json({ error: 'Content item not found' });
      return;
    }

    const result = await submitContentToOutstand({
      ...contentRow,
      ...(req.body?.publish_mode ? { publish_mode: req.body.publish_mode } : {}),
      ...(req.body?.scheduled_date ? { scheduled_date: req.body.scheduled_date } : {}),
    });
    res.json(result);
  } catch (err) {
    handleRouteError(res, err, 'Failed to submit content to Outstand');
  }
});

router.post('/posts/:outstandPostId/cancel', authMiddleware, contentSchedulerAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { outstandPostId } = req.params;
  try {
    await outstandClient.cancelOrDeletePost(String(outstandPostId));
    await Promise.all([
      supabaseAdmin
        .from('contents')
        .update({ publish_status: 'cancelled', outstand_post_id: null, updated_at: new Date().toISOString() })
        .eq('outstand_post_id', outstandPostId),
      supabaseAdmin
        .from('client_social_posts')
        .update({ status: 'deleted' })
        .eq('outstand_post_id', outstandPostId),
    ]);
    res.json({ success: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to cancel scheduled Outstand post');
  }
});

router.delete('/posts/:outstandPostId/remote', authMiddleware, contentSchedulerAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { outstandPostId } = req.params;
  try {
    await outstandClient.deleteRemotePost(String(outstandPostId), req.body);
    await supabaseAdmin
      .from('client_social_posts')
      .update({ status: 'deleted' })
      .eq('outstand_post_id', outstandPostId);
    res.json({ success: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete remote social post');
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// WEBHOOK INGESTION (Mounted before express.json in src/index.ts)
// ═══════════════════════════════════════════════════════════════════════════

async function processOutstandWebhookEvent(eventType: string, data: any) {
  const nowIso = new Date().toISOString();

  switch (eventType) {
    case 'post.published': {
      const postId = data?.postId ? String(data.postId) : null;
      const destinations: any[] = Array.isArray(data?.socialAccounts) ? data.socialAccounts : [];

      if (postId) {
        const { data: contentRow } = await supabaseAdmin
          .from('contents')
          .select('*')
          .eq('outstand_post_id', postId)
          .maybeSingle();

        if (contentRow) {
          await supabaseAdmin
            .from('contents')
            .update({
              publish_status: 'published',
              published_at: nowIso,
              publish_results: destinations,
              updated_at: nowIso,
            })
            .eq('id', contentRow.id);
        }

        for (const dest of destinations) {
          const accId = String(dest.accountId || '');
          const acc = await resolveAccountByIdOrOutstandId(accId);
          const postType = contentRow
            ? classifyPostType({
                contentType: contentRow.content_type,
                networkOptions: contentRow.network_options,
                mediaUrls: contentRow.media_urls,
              })
            : 'post';

          await supabaseAdmin.from('client_social_posts').upsert(
            {
              account_id: accId,
              social_account_uuid: acc?.id || null,
              client_id: contentRow?.client_id || acc?.client_id || null,
              content_id: contentRow?.id || null,
              outstand_post_id: postId,
              post_id: String(dest.platformPostId || `${postId}_${accId}`),
              platform: (dest.network || acc?.platform || 'facebook').toLowerCase(),
              post_type: postType,
              source: 'outstand',
              status: 'published',
              permalink: dest.platformPostUrl || null,
              caption: contentRow?.caption || null,
              media_url: contentRow?.media_urls?.[0] || null,
              posted_at: nowIso,
              story_expires_at:
                postType === 'story' ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
            },
            { onConflict: 'account_id,post_id' }
          );
        }
      }
      break;
    }

    case 'post.error': {
      const postId = data?.postId ? String(data.postId) : null;
      if (postId) {
        await supabaseAdmin
          .from('contents')
          .update({
            publish_status: 'error',
            publish_results: data?.socialAccounts || [],
            updated_at: nowIso,
          })
          .eq('outstand_post_id', postId);
      }
      break;
    }

    case 'post.deleted': {
      const postId = data?.postId ? String(data.postId) : null;
      const accId = data?.socialAccountId ? String(data.socialAccountId) : null;
      if (postId && accId) {
        await supabaseAdmin
          .from('client_social_posts')
          .update({ status: 'deleted' })
          .eq('outstand_post_id', postId)
          .eq('account_id', accId);
      }
      break;
    }

    case 'account.token_expired': {
      const accountId = data?.accountId !== undefined ? String(data.accountId) : null;
      const username = data?.username || null;
      const errMsg = data?.error || 'OAuth token expired — reconnect account';

      if (accountId) {
        await supabaseAdmin
          .from('client_social_accounts')
          .update({ token_status: 'expired', token_error: errMsg, updated_at: nowIso })
          .or(`outstand_account_id.eq.${accountId},account_id.eq.${accountId}`);
      } else if (username) {
        await supabaseAdmin
          .from('client_social_accounts')
          .update({ token_status: 'expired', token_error: errMsg, updated_at: nowIso })
          .eq('username', username);
      }
      break;
    }

    case 'import.completed':
    case 'import.failed': {
      const importId = data?.import_id ? String(data.import_id) : null;
      if (importId) {
        const { data: jobRow } = await supabaseAdmin
          .from('social_import_jobs')
          .update({
            status: data?.status || (eventType === 'import.completed' ? 'completed' : 'failed'),
            imported_count: Number(data?.imported ?? 0),
            skipped_count: Number(data?.skipped ?? 0),
            failed_count: Number(data?.failed ?? 0),
            error: data?.error || null,
            completed_at: nowIso,
          })
          .eq('outstand_import_id', importId)
          .select('*')
          .maybeSingle();

        if (jobRow?.social_account_uuid && jobRow.status !== 'failed') {
          const acc = await resolveAccountByIdOrOutstandId(jobRow.social_account_uuid);
          // Posts, analytics for every new post, then the monthly history (shared with the import dialog).
          if (acc) await syncAfterImport(acc, importId).promise;
        }
      }
      break;
    }

    case 'conversation.started':
    case 'message.received':
    case 'message.sent':
    case 'message.failed': {
      const convData = data?.conversation || {};
      const msgData = data?.message || data || {};
      const outstandConvId = String(
        convData.id || msgData.conversationId || data?.conversationId || ''
      );
      if (!outstandConvId) break;

      const existingConvRes = await supabaseAdmin
        .from('social_conversations')
        .select('*')
        .eq('outstand_conversation_id', outstandConvId)
        .maybeSingle();
      const existingConv = existingConvRes.data;

      const accId = String(
        convData.socialAccountId ||
          data?.socialAccountId ||
          data?.accountId ||
          existingConv?.outstand_account_id ||
          ''
      );
      const localAcc = accId ? await resolveAccountByIdOrOutstandId(accId) : null;
      const network = (
        convData.network ||
        data?.network ||
        existingConv?.network ||
        localAcc?.platform ||
        'instagram'
      ).toLowerCase();

      const direction =
        eventType === 'message.received'
          ? 'inbound'
          : eventType === 'message.sent' || eventType === 'message.failed'
            ? 'outbound'
            : msgData.direction || 'inbound';

      const msgTime =
        msgData.platformSentAt ||
        msgData.sentAt ||
        msgData.createdAt ||
        data?.timestamp ||
        nowIso;

      const convPayload: Record<string, any> = {
        outstand_conversation_id: outstandConvId,
        social_account_uuid: existingConv?.social_account_uuid || localAcc?.id || null,
        outstand_account_id: existingConv?.outstand_account_id || accId || '',
        client_id: existingConv?.client_id || localAcc?.client_id || null,
        network,
        participant_id:
          convData.participantId ||
          convData.participant?.id ||
          data?.participantId ||
          data?.participant?.id ||
          existingConv?.participant_id ||
          null,
        participant_username:
          convData.participantUsername ||
          convData.participant?.username ||
          data?.participant?.username ||
          existingConv?.participant_username ||
          null,
        participant_name:
          convData.participantDisplayName ||
          convData.participantName ||
          convData.participant?.name ||
          data?.participantDisplayName ||
          data?.participant?.name ||
          existingConv?.participant_name ||
          null,
        participant_avatar_url:
          convData.participantProfilePicture ||
          convData.participant?.avatarUrl ||
          data?.participantProfilePicture ||
          data?.participant?.avatarUrl ||
          existingConv?.participant_avatar_url ||
          null,
        status:
          existingConv?.status === 'archived'
            ? 'open'
            : existingConv?.status === 'active' || !existingConv?.status
              ? 'open'
              : existingConv.status,
        last_message_preview:
          msgData.content ||
          (msgData.attachments?.length ? '[Media attachment]' : existingConv?.last_message_preview),
        last_message_at: msgTime,
        updated_at: nowIso,
      };

      if (direction === 'inbound') {
        convPayload.last_inbound_at = msgTime;
        convPayload.unread_count =
          Number(existingConv?.unread_count || 0) +
          (eventType === 'conversation.started' && !msgData.id && !data?.messageId ? 0 : 1);
      }

      const { data: upsertedConv, error: convUpsertErr } = await supabaseAdmin
        .from('social_conversations')
        .upsert(convPayload, { onConflict: 'outstand_conversation_id' })
        .select('*')
        .single();
      if (convUpsertErr) {
        throw new Error(`Failed to save conversation ${outstandConvId}: ${convUpsertErr.message}`);
      }

      const outstandMsgId = msgData.id
        ? String(msgData.id)
        : data?.messageId
          ? String(data.messageId)
          : null;

      if (
        upsertedConv &&
        (outstandMsgId || msgData.content || msgData.attachments?.length || msgData.source === 'native_app')
      ) {
        const attachments: any[] = Array.isArray(msgData.attachments) ? msgData.attachments : [];
        const cachedUrls: string[] = [];

        // Mirror expiring Meta CDN links into Supabase Storage
        if (direction === 'inbound' && attachments.length > 0) {
          for (const att of attachments) {
            if (att?.url && att.type !== 'link') {
              const cached = await cacheExpiringAttachmentToStorage(
                att.url,
                outstandConvId,
                att.type || 'media'
              );
              if (cached) cachedUrls.push(cached);
            }
          }
        }

        const msgStatus =
          eventType === 'message.failed'
            ? 'failed'
            : eventType === 'message.sent'
              ? 'sent'
              : msgData.status || 'received';

        const baseMsg = normalizeRemoteMessage(
          {
            ...msgData,
            id: outstandMsgId || undefined,
            direction,
            status: msgStatus,
            source: msgData.source || (direction === 'inbound' ? 'contact' : 'api'),
            story: msgData.story || data?.story || null,
            error: msgData.error || data?.error || null,
            createdAt: msgTime,
          },
          upsertedConv.id,
          outstandConvId
        );

        const msgRow = {
          ...baseMsg,
          cached_media_urls: cachedUrls,
        };

        const { error: msgWriteErr } = outstandMsgId
          ? await supabaseAdmin
              .from('social_messages')
              .upsert(msgRow, { onConflict: 'outstand_message_id' })
          : await supabaseAdmin.from('social_messages').insert(msgRow);
        if (msgWriteErr) {
          throw new Error(`Failed to save DM message: ${msgWriteErr.message}`);
        }
        // Recount from the stored messages, so a delivery Outstand repeats is not counted twice.
        if (direction === 'inbound') {
          const unread = await countUnreadInboundMessages(upsertedConv.id);
          if (unread !== null) {
            await supabaseAdmin.from('social_conversations').update({ unread_count: unread }).eq('id', upsertedConv.id);
          }
        }
      }

      // If conversation.started omitted account or contact metadata, enrich immediately from Outstand.
      if (!upsertedConv?.social_account_uuid || !upsertedConv?.participant_name) {
        await syncRemoteConversationsAndMessages({
          conversationId: outstandConvId,
          includeMessages: false,
        }).catch(() => {});
      }
      break;
    }

    case 'comment.received': {
      const accountId = String(data?.accountId || '');
      const localAcc = accountId ? await resolveAccountByIdOrOutstandId(accountId) : null;
      // A page reconnected in Outstand has two account records and Outstand sends the comment once
      // per record. Store it under the page's main ID so the second delivery updates the same row.
      const { error: commentErr } = await supabaseAdmin.from('social_comments').upsert(
        {
          outstand_account_id: localAcc?.outstand_account_id || accountId,
          social_account_uuid: localAcc?.id || null,
          client_id: localAcc?.client_id || null,
          network: String(data?.network || localAcc?.platform || 'instagram').toLowerCase(),
          outstand_post_id: data?.postId ? String(data.postId) : null,
          platform_post_id: String(data?.platformPostId || ''),
          comment_id: String(data?.commentId || ''),
          parent_comment_id: data?.parentCommentId ? String(data.parentCommentId) : null,
          is_live: Boolean(data?.isLive),
          author_id: data?.authorId ? String(data.authorId) : null,
          author_username: data?.authorUsername || null,
          author_name: data?.authorName || null,
          text: data?.text || '',
          commented_at: nowIso,
        },
        { onConflict: 'outstand_account_id,comment_id' }
      );
      if (commentErr) {
        throw new Error(`Failed to save comment: ${commentErr.message}`);
      }
      break;
    }

    default:
      break;
  }
}

export async function outstandWebhookHandler(req: Request, res: Response): Promise<void> {
  const rawBody: Buffer = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

  const secret = process.env.OUTSTAND_WEBHOOK_SECRET?.trim();
  if (secret) {
    const signature = req.get('X-Outstand-Signature');
    if (!verifyOutstandSignature(rawBody, signature, secret)) {
      res.status(401).send('Invalid signature');
      return;
    }
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).send('Invalid JSON payload');
    return;
  }

  const eventType = String(parsed?.event || 'unknown');
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  const { error: dupErr } = await supabaseAdmin.from('social_webhook_events').insert({
    event_type: eventType,
    payload_hash: payloadHash,
    payload: parsed,
    processed: false,
  });

  if (dupErr && dupErr.code === '23505') {
    res.status(200).send('OK (duplicate ignored)');
    return;
  }

  // Acknowledge fast per Outstand best practice, then process asynchronously
  res.status(200).send('OK');

  setImmediate(async () => {
    try {
      await processOutstandWebhookEvent(eventType, parsed?.data);
      await supabaseAdmin
        .from('social_webhook_events')
        .update({ processed: true })
        .eq('event_type', eventType)
        .eq('payload_hash', payloadHash);
    } catch (err: any) {
      await supabaseAdmin
        .from('social_webhook_events')
        .update({ processed: false, error: err?.message || 'Webhook processing error' })
        .eq('event_type', eventType)
        .eq('payload_hash', payloadHash);
    }
  });
}

export default router;
