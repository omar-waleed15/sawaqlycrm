import { supabaseAdmin } from '../../lib/supabase';
import { calculateMonthlyDeliverables } from '../../lib/report_deliverables';
import { outstandClient } from '../outstandClient';
import {
  buildMonthWindows,
  buildMonthlyProgressSeries,
  computePctDelta,
  computePostEngagementRate,
  computeFormatPerformance,
  PostRankMetric,
  rankTopPosts,
} from '../socialAnalyticsHelpers';
import { buildPeriodSnapshotFromMetricsAndPosts, syncAccountMetricsAndPosts } from '../socialSyncService';
import { buildDeliverablesList, DeliverableRow, FetchedImageAsset } from './reportData';
import { getReportLabels, ReportLang } from './labels';
import {
  ALL_OUTSTAND_METRIC_IDS,
  formatMetricValue,
  METRIC_CATEGORIES,
  MetricCategoryId,
  OUTSTAND_METRIC_MAP,
  ReportSectionId,
} from './outstandMetricCatalog';

export interface ManualMetricItem {
  label: string;
  value: string;
}

export interface CustomReportConfig {
  clientId: string;
  title?: string;
  lang?: ReportLang;
  since: string;
  until: string;
  reportMonth?: string;
  platformFilter?: string[];
  accountIds?: string[];
  selectedMetrics: string[];
  sections: ReportSectionId[];
  topPostsLimit?: number;
  topPostsSortBy?: PostRankMetric;
  momMonths?: number;
  demographicsBreakdowns?: Array<'country' | 'city' | 'age' | 'gender'>;
  demographicsLimit?: number;
  showLogo?: boolean;
  preparedBy?: string;
  notes?: string;
  manualMetrics?: ManualMetricItem[];
  refreshFromOutstand?: boolean;
}

export interface AssembledMetricItem {
  id: string;
  category: MetricCategoryId;
  label: string;
  rawValue: number | null;
  formattedValue: string;
  platformHint?: string;
}

export interface AssembledMetricGroup {
  category: MetricCategoryId;
  categoryLabel: string;
  items: AssembledMetricItem[];
}

export interface AssembledDemographicAccount {
  accountId: string;
  accountName: string;
  platform: string;
  breakdowns: Array<{
    breakdown: string;
    items: Array<{ label: string; value: number; percentage?: number }>;
  }>;
}

export interface AssembledCustomReport {
  config: CustomReportConfig;
  lang: ReportLang;
  title: string;
  periodLabel: string;
  generatedAtLabel: string;
  preparedBy: string | null;
  client: {
    id: string;
    name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    logo_url: string | null;
  };
  connectedAccounts: Array<{
    id: string;
    outstand_account_id: string;
    account_name: string;
    username: string | null;
    platform: string;
    followers_count: number;
  }>;
  allMetricValues: Record<string, number | null>;
  selectedMetricGroups: AssembledMetricGroup[];
  sections: {
    selectedMetrics: boolean;
    deliverables: boolean;
    platformBreakdown: boolean;
    accountBreakdown: boolean;
    monthlyProgress: boolean;
    formatPerformance: boolean;
    topPosts: boolean;
    demographics: boolean;
    inboxSummary: boolean;
    manualMetrics: boolean;
    notes: boolean;
  };
  deliverables?: {
    rows: DeliverableRow[];
    targetTotal: number;
    publishedTotal: number;
    completionPct: number | null;
  };
  platformBreakdown?: Array<Record<string, any>>;
  accountBreakdown?: Array<Record<string, any>>;
  monthlyProgress?: {
    months: number;
    combined: Array<Record<string, any>>;
  };
  formatPerformance?: Array<Record<string, any>>;
  topPosts?: Array<Record<string, any>>;
  demographics?: AssembledDemographicAccount[];
  inboxSummary?: {
    dm_conversations_total: number;
    dm_unread_conversations: number;
    inbound_messages_count: number;
    outbound_replies_count: number;
    comments_total: number;
    comments_unreplied: number;
  };
  manualMetrics?: ManualMetricItem[];
  notes?: string | null;
  logoAsset?: FetchedImageAsset | null;
}

const DEMOGRAPHIC_META_KEYS = new Set([
  'accountName',
  'platform',
  'total',
  'total_count',
  'followers_count',
  'count',
  'value',
  'percentage',
  'share',
  'available',
  'unavailable_reason',
  'timeframe',
  'breakdown',
  'audience',
  'as_of',
  'network',
  'account_id',
  'fetched_at',
]);

export function parseDemographicsForReport(
  raw: Record<string, any>,
  allowedBreakdowns: string[],
  limitPerBreakdown = 5
): Array<{ breakdown: string; items: Array<{ label: string; value: number; percentage?: number }> }> {
  const allowed = new Set(allowedBreakdowns.map((b) => b.toLowerCase()));
  const output: Array<{ breakdown: string; items: Array<{ label: string; value: number; percentage?: number }> }> = [];

  for (const bKey of ['country', 'city', 'age', 'gender']) {
    if (allowed.size > 0 && !allowed.has(bKey)) continue;
    const node = raw?.[bKey];
    if (!node || typeof node !== 'object') continue;

    const rawItems: Array<{ label: string; value: number; percentage?: number }> = [];
    if (Array.isArray(node.items)) {
      for (const entry of node.items) {
        if (!entry || typeof entry !== 'object') continue;
        const label = String(entry.key ?? entry.label ?? entry.name ?? entry.country ?? entry.city ?? '').trim();
        const value = Number(entry.value ?? entry.count ?? NaN);
        const pct = typeof entry.percentage === 'number' && !Number.isNaN(entry.percentage) ? entry.percentage : undefined;
        if (label && !DEMOGRAPHIC_META_KEYS.has(label) && !Number.isNaN(value) && value > 0) {
          rawItems.push({ label, value, percentage: pct });
        }
      }
    } else {
      for (const [k, v] of Object.entries(node)) {
        if (DEMOGRAPHIC_META_KEYS.has(k)) continue;
        if (typeof v === 'number' && !Number.isNaN(v) && v > 0) {
          rawItems.push({ label: k, value: v });
        }
      }
    }

    if (rawItems.length > 0) {
      output.push({
        breakdown: bKey,
        items: rawItems.sort((a, b) => b.value - a.value).slice(0, limitPerBreakdown),
      });
    }
  }
  return output;
}

/** Pure helper extracting detailed post/video/story numbers from synced Outstand post rows. */
export function aggregateDetailedPostMetrics(posts: any[]) {
  let totalPlays = 0;
  let replays = 0;
  let videoFollowersGained = 0;
  let totalWatchTimeMs = 0;
  let avgWatchWeightedSum = 0;
  let avgWatchWeight = 0;
  let skipRateSum = 0;
  let skipRateCount = 0;
  let completionRateSum = 0;
  let completionRateCount = 0;
  let erSum = 0;
  let erCount = 0;
  let postClicks = 0;
  let postReactionsTotal = 0;

  let storyReplies = 0;
  let storyProfileVisits = 0;
  let storyFollows = 0;
  let storyLinkClicks = 0;
  let storyTapForward = 0;
  let storyTapBack = 0;
  let storyTapExit = 0;
  let storySwipeForward = 0;

  for (const p of posts || []) {
    if (!p || ['deleted', 'error', 'duplicate'].includes(String(p.status || ''))) continue;

    const m = p.analytics_json?.metrics || {};
    const ps = m.platform_specific || {};
    const insights = ps.insights || {};
    const nav = m.navigation || ps.navigation || {};

    const plays = Number(p.total_plays ?? m.total_plays ?? 0);
    const rep = Number(p.replays ?? m.replays ?? 0);
    const vfg = Number(p.followers_gained ?? m.followers_gained ?? 0);
    const twt = Number(p.total_watch_time_ms ?? m.total_watch_time_ms ?? 0);
    const awt = Number(p.avg_watch_time_ms ?? m.average_watch_time_ms ?? 0);

    totalPlays += plays;
    replays += rep;
    videoFollowersGained += vfg;
    totalWatchTimeMs += twt;
    if (awt > 0) {
      const weight = plays > 0 ? plays : Number(p.views_count || 1);
      avgWatchWeightedSum += awt * weight;
      avgWatchWeight += weight;
    }

    if (m.skip_rate !== null && m.skip_rate !== undefined && !Number.isNaN(Number(m.skip_rate))) {
      skipRateSum += Number(m.skip_rate);
      skipRateCount += 1;
    }
    if (
      m.approx_completion_rate !== null &&
      m.approx_completion_rate !== undefined &&
      !Number.isNaN(Number(m.approx_completion_rate))
    ) {
      completionRateSum += Number(m.approx_completion_rate);
      completionRateCount += 1;
    }

    const er = computePostEngagementRate(p);
    if (er > 0 || Number(p.views_count || 0) > 0 || Number(p.reach || 0) > 0) {
      erSum += er;
      erCount += 1;
    }

    const isStory = String(p.post_type || '').toLowerCase() === 'story';
    if (!isStory) {
      postClicks += Number(insights.post_clicks ?? m.link_clicks ?? 0);
    }
    postReactionsTotal += Number(ps.reactions_total ?? p.like_count ?? 0);

    if (isStory) {
      storyReplies += Number(m.replies ?? 0);
      storyProfileVisits += Number(m.profile_visits ?? 0);
      storyFollows += Number(m.follows ?? 0);
      storyLinkClicks += Number(m.link_clicks ?? 0);
      storyTapForward += Number(nav.tap_forward ?? 0);
      storyTapBack += Number(nav.tap_back ?? 0);
      storyTapExit += Number(nav.tap_exit ?? 0);
      storySwipeForward += Number(nav.swipe_forward ?? 0);
    }
  }

  return {
    total_plays: totalPlays,
    replays,
    video_followers_gained: videoFollowersGained,
    total_watch_time_ms: totalWatchTimeMs,
    avg_watch_time_ms: avgWatchWeight > 0 ? Math.round(avgWatchWeightedSum / avgWatchWeight) : 0,
    avg_skip_rate: skipRateCount > 0 ? Math.round((skipRateSum / skipRateCount) * 100) / 100 : 0,
    avg_completion_rate:
      completionRateCount > 0 ? Math.round((completionRateSum / completionRateCount) * 100) / 100 : 0,
    avg_post_engagement_rate: erCount > 0 ? Math.round((erSum / erCount) * 100) / 100 : 0,
    post_clicks: postClicks,
    post_reactions_total: postReactionsTotal,
    story_replies: storyReplies,
    story_profile_visits: storyProfileVisits,
    story_follows: storyFollows,
    story_link_clicks: storyLinkClicks,
    story_tap_forward: storyTapForward,
    story_tap_back: storyTapBack,
    story_tap_exit: storyTapExit,
    story_swipe_forward: storySwipeForward,
  };
}

/** Group selected Outstand metric IDs by category using calculated values. */
export function buildSelectedMetricGroups(
  selectedMetricIds: string[],
  allMetricValues: Record<string, number | null>,
  lang: ReportLang
): AssembledMetricGroup[] {
  const validSet = new Set(
    (selectedMetricIds.length > 0 ? selectedMetricIds : ALL_OUTSTAND_METRIC_IDS).filter((id) =>
      OUTSTAND_METRIC_MAP.has(id)
    )
  );

  const groups: AssembledMetricGroup[] = [];
  for (const cat of METRIC_CATEGORIES) {
    const items: AssembledMetricItem[] = [];
    for (const id of validSet) {
      const def = OUTSTAND_METRIC_MAP.get(id);
      if (!def || def.category !== cat.id) continue;
      const rawValue = allMetricValues[id] ?? 0;
      items.push({
        id: def.id,
        category: def.category,
        label: lang === 'ar' ? def.labelAr : def.labelEn,
        rawValue,
        formattedValue: formatMetricValue(rawValue, def.format, lang),
        platformHint: def.platformHint,
      });
    }
    if (items.length > 0) {
      groups.push({
        category: cat.id,
        categoryLabel: lang === 'ar' ? cat.labelAr : cat.labelEn,
        items,
      });
    }
  }
  return groups;
}

async function fetchLogoAsset(url?: string | null): Promise<FetchedImageAsset | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 5 * 1024 * 1024) return null;
    const m = contentType.toLowerCase();
    const docxType = m.includes('png')
      ? 'png'
      : m.includes('jpeg') || m.includes('jpg')
        ? 'jpg'
        : m.includes('gif')
          ? 'gif'
          : null;
    return {
      buffer: Buffer.from(buf),
      mimeType: contentType.split(';')[0].trim(),
      docxType,
      url,
    };
  } catch {
    return null;
  }
}

export async function assembleCustomReport(rawConfig: CustomReportConfig): Promise<AssembledCustomReport> {
  const lang: ReportLang = rawConfig.lang === 'ar' ? 'ar' : 'en';
  const labels = getReportLabels(lang);

  const untilDate = rawConfig.until ? new Date(rawConfig.until) : new Date();
  const sinceDate = rawConfig.since
    ? new Date(rawConfig.since)
    : new Date(untilDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  const spanMs = Math.max(24 * 60 * 60 * 1000, untilDate.getTime() - sinceDate.getTime());
  const prevUntilDate = new Date(sinceDate.getTime() - 1000);
  const prevSinceDate = new Date(prevUntilDate.getTime() - spanMs);

  const sinceUnix = Math.floor(sinceDate.getTime() / 1000);
  const untilUnix = Math.floor(untilDate.getTime() / 1000);
  const prevSinceUnix = Math.floor(prevSinceDate.getTime() / 1000);
  const prevUntilUnix = Math.floor(prevUntilDate.getTime() / 1000);

  const { data: client, error: clientErr } = await supabaseAdmin
    .from('clients')
    .select('id, name, company, email, phone, logo_url, num_posts, num_reels, num_stories, num_photos')
    .eq('id', rawConfig.clientId)
    .single();

  if (clientErr || !client) {
    throw new Error('Client not found');
  }

  const { data: allAccountsRaw } = await supabaseAdmin
    .from('client_social_accounts')
    .select('*')
    .eq('client_id', rawConfig.clientId)
    .order('account_name', { ascending: true });

  const allAccounts = allAccountsRaw || [];
  const platFilterSet = new Set((rawConfig.platformFilter || []).map((p) => p.toLowerCase()));
  const accFilterSet = new Set(rawConfig.accountIds || []);

  const targetAccounts = allAccounts.filter((acc: any) => {
    const plat = String(acc.platform || '').toLowerCase();
    const oid = String(acc.outstand_account_id || acc.account_id || '');
    if (platFilterSet.size > 0 && !platFilterSet.has(plat)) return false;
    if (accFilterSet.size > 0 && !accFilterSet.has(acc.id) && !accFilterSet.has(oid)) return false;
    return true;
  });

  const outstandIds = targetAccounts
    .map((a: any) => a.outstand_account_id || a.account_id)
    .filter(Boolean);

  if (rawConfig.refreshFromOutstand && targetAccounts.length > 0) {
    await Promise.all(
      targetAccounts.map((acc: any) =>
        syncAccountMetricsAndPosts(acc, sinceDate.toISOString(), untilDate.toISOString()).catch(() => undefined)
      )
    );
  }

  const momMonths = Math.max(3, Math.min(12, Number(rawConfig.momMonths || 6)));
  const monthWindows = buildMonthWindows(momMonths, untilDate);
  const monthKeys = monthWindows.map((w) => w.monthKey);
  const earliestHistIso = monthWindows[0]?.sinceIso || prevSinceDate.toISOString();
  const minFetchIso =
    earliestHistIso < prevSinceDate.toISOString() ? earliestHistIso : prevSinceDate.toISOString();

  let dailyRows: any[] = [];
  let historyPosts: any[] = [];
  let monthlyRows: any[] = [];
  const liveAccountMetrics: Record<string, any> = {};
  const livePrevMetrics: Record<string, any> = {};

  if (outstandIds.length > 0) {
    const [{ data: dailyData }, { data: allPostsData }, monthlyRes] = await Promise.all([
      supabaseAdmin
        .from('client_social_analytics_daily')
        .select('*')
        .in('account_id', outstandIds)
        .gte('record_date', sinceDate.toISOString().slice(0, 10))
        .lte('record_date', untilDate.toISOString().slice(0, 10))
        .order('record_date', { ascending: true }),
      supabaseAdmin
        .from('client_social_posts')
        .select('*')
        .in('account_id', outstandIds)
        .gte('posted_at', minFetchIso)
        .lte('posted_at', untilDate.toISOString())
        .order('posted_at', { ascending: false }),
      supabaseAdmin
        .from('client_social_monthly_metrics')
        .select('*')
        .in('account_id', outstandIds)
        .in('month_key', monthKeys),
    ]);

    dailyRows = dailyData || [];
    historyPosts = allPostsData || [];
    if (!monthlyRes?.error) {
      monthlyRows = monthlyRes?.data || [];
    }

    await Promise.all(
      targetAccounts.map(async (acc: any) => {
        const oid = acc.outstand_account_id || acc.account_id;
        if (!oid) return;
        const [curR, prevR] = await Promise.allSettled([
          outstandClient.getAccountMetrics(oid, { since: sinceUnix, until: untilUnix }),
          outstandClient.getAccountMetrics(oid, { since: prevSinceUnix, until: prevUntilUnix }),
        ]);
        if (curR.status === 'fulfilled') liveAccountMetrics[oid] = (curR.value as any)?.data || curR.value;
        if (prevR.status === 'fulfilled') livePrevMetrics[oid] = (prevR.value as any)?.data || prevR.value;
      })
    );
  }

  const sinceMs = sinceDate.getTime();
  const untilMs = untilDate.getTime();
  const prevSinceMs = prevSinceDate.getTime();
  const prevUntilMs = prevUntilDate.getTime();

  const periodPosts = historyPosts.filter((p) => {
    const ts = Date.parse(p.posted_at || '');
    return ts >= sinceMs && ts <= untilMs;
  });
  const prevPeriodPosts = historyPosts.filter((p) => {
    const ts = Date.parse(p.posted_at || '');
    return ts >= prevSinceMs && ts <= prevUntilMs;
  });

  const dailyByAccountLatest = new Map<string, any>();
  for (const d of dailyRows) {
    dailyByAccountLatest.set(d.account_id, d);
  }

  // Fallback latest daily snapshot even if outside exact range (for demographics/fan_count)
  let fallbackLatestSnaps: Record<string, any> = {};
  if (outstandIds.length > 0) {
    const { data: latestAny } = await supabaseAdmin
      .from('client_social_analytics_daily')
      .select('*')
      .in('account_id', outstandIds)
      .order('record_date', { ascending: false })
      .limit(Math.max(outstandIds.length * 3, 10));
    for (const row of latestAny || []) {
      if (!fallbackLatestSnaps[row.account_id]) fallbackLatestSnaps[row.account_id] = row;
    }
  }

  // Totals accumulators
  const totals = {
    followers_count: 0,
    following_count: 0,
    followers_gained: 0,
    followers_lost: 0,
    net_follower_change: 0,
    fan_count: 0,
    views: 0,
    impressions: 0,
    reach: 0,
    accounts_engaged: 0,
    page_media_view: 0,
    page_total_media_view_unique: 0,
    total_interactions: 0,
    likes: 0,
    reactions_total: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    page_post_engagements: 0,
    posts_count_reported: 0,
    posts_count: 0,
    reels_count: 0,
    videos_count: 0,
    carousels_count: 0,
    stories_count: 0,
    story_views: 0,
    story_interactions: 0,
    output_total: 0,
  };
  const prevTotals = {
    followers_count: 0,
    views: 0,
    reach: 0,
    total_interactions: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    output_total: 0,
  };

  const accountRows: Array<Record<string, any>> = [];
  const platformAgg = new Map<string, any>();
  const demographicsList: AssembledDemographicAccount[] = [];
  const demoBreakdowns = rawConfig.demographicsBreakdowns?.length
    ? rawConfig.demographicsBreakdowns
    : ['country', 'city', 'age', 'gender'];
  const demoLimit = Math.max(3, Math.min(15, Number(rawConfig.demographicsLimit || 5)));

  for (const acc of targetAccounts) {
    const oid = acc.outstand_account_id || acc.account_id;
    const plat = String(acc.platform || '').toLowerCase();
    const live = liveAccountMetrics[oid];
    const livePrev = livePrevMetrics[oid];
    const latestSnap = dailyByAccountLatest.get(oid) || fallbackLatestSnaps[oid];

    const accPosts = periodPosts.filter(
      (p) => p.account_id === oid && !['deleted', 'error', 'duplicate'].includes(String(p.status || ''))
    );
    const accPrevPosts = prevPeriodPosts.filter(
      (p) => p.account_id === oid && !['deleted', 'error', 'duplicate'].includes(String(p.status || ''))
    );

    const curSnap = live
      ? buildPeriodSnapshotFromMetricsAndPosts(live, accPosts)
      : latestSnap
        ? {
            ...buildPeriodSnapshotFromMetricsAndPosts({}, accPosts),
            followersCount: Number(latestSnap.followers_count || 0),
            followingCount: Number(latestSnap.following_count || 0),
            acctViews: Number(latestSnap.views || 0),
            acctImpressions: Number(latestSnap.impressions || 0),
            acctReach: Number(latestSnap.reach || 0),
            acctLikes: Number(latestSnap.likes || 0),
            acctComments: Number(latestSnap.comments_count || 0),
            acctShares: Number(latestSnap.shares || 0),
            acctSaves: Number(latestSnap.saves || 0),
            acctInteractions: Number(latestSnap.total_interactions || 0),
            accountsEngaged: Number(latestSnap.accounts_engaged || 0),
            storyViews: Number(latestSnap.story_views || 0),
            storyInteractions: Number(latestSnap.story_interactions || 0),
            followersGained: Number(latestSnap.followers_gained || 0),
            followersLost: Number(latestSnap.followers_lost || 0),
            netFollowerChange: Number(latestSnap.net_follower_change || 0),
          }
        : buildPeriodSnapshotFromMetricsAndPosts({}, accPosts);

    const prevSnap = livePrev
      ? buildPeriodSnapshotFromMetricsAndPosts(livePrev, accPrevPosts)
      : buildPeriodSnapshotFromMetricsAndPosts({}, accPrevPosts);

    const ps = live?.platform_specific || latestSnap?.platform_specific_json || {};
    const psInsights = ps?.insights || {};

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

    totals.followers_count += curSnap.followersCount;
    totals.following_count += curSnap.followingCount;
    totals.followers_gained += curSnap.followersGained;
    totals.followers_lost += curSnap.followersLost;
    totals.net_follower_change += curSnap.netFollowerChange;
    totals.fan_count += Number(ps.fan_count || 0);
    totals.views += curSnap.acctViews;
    totals.impressions += curSnap.acctImpressions;
    totals.reach += curSnap.acctReach;
    totals.accounts_engaged += curSnap.accountsEngaged;
    totals.page_media_view += Number(psInsights.page_media_view || 0);
    totals.page_total_media_view_unique += Number(psInsights.page_total_media_view_unique || 0);
    totals.total_interactions += curSnap.acctInteractions;
    totals.likes += curSnap.acctLikes;
    totals.comments += curSnap.acctComments;
    totals.shares += curSnap.acctShares;
    totals.saves += curSnap.acctSaves;
    totals.page_post_engagements += Number(psInsights.page_post_engagements || 0);
    totals.posts_count_reported += Number(live?.posts_count || curOutput);
    totals.posts_count += curSnap.purePostsCount;
    totals.reels_count += curSnap.reelsCount;
    totals.videos_count += curSnap.videosCount;
    totals.carousels_count += curSnap.carouselsCount;
    totals.stories_count += curSnap.storiesCount;
    totals.story_views += curSnap.storyViews;
    totals.story_interactions += curSnap.storyInteractions;
    totals.output_total += curOutput;

    prevTotals.followers_count += prevSnap.followersCount;
    prevTotals.views += prevSnap.acctViews;
    prevTotals.reach += prevSnap.acctReach;
    prevTotals.total_interactions += prevSnap.acctInteractions;
    prevTotals.likes += prevSnap.acctLikes;
    prevTotals.comments += prevSnap.acctComments;
    prevTotals.shares += prevSnap.acctShares;
    prevTotals.saves += prevSnap.acctSaves;
    prevTotals.output_total += prevOutput;

    accountRows.push({
      id: acc.id,
      outstand_account_id: oid,
      account_name: acc.account_name || acc.username || oid,
      username: acc.username || null,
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
      output_total: curOutput,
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
      output_total: 0,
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
    pCur.output_total += curOutput;
    platformAgg.set(plat, pCur);

    if (latestSnap?.demographics_json) {
      const breakdowns = parseDemographicsForReport(latestSnap.demographics_json, demoBreakdowns, demoLimit);
      if (breakdowns.length > 0) {
        demographicsList.push({
          accountId: oid,
          accountName: acc.account_name || acc.username || oid,
          platform: plat,
          breakdowns,
        });
      }
    }
  }

  const postStats = aggregateDetailedPostMetrics(periodPosts);
  const totalDenom = totals.reach || totals.views || totals.impressions;
  const accountEr =
    totalDenom > 0 ? Math.round((totals.total_interactions / totalDenom) * 10000) / 100 : 0;

  // Unified Inbox stats
  let dmConversationsTotal = 0;
  let dmUnreadConversations = 0;
  let inboundMessagesCount = 0;
  let outboundRepliesCount = 0;
  let commentsTotal = 0;
  let commentsUnreplied = 0;

  const { data: convRows } = await supabaseAdmin
    .from('social_conversations')
    .select('outstand_conversation_id, unread_count, outstand_account_id')
    .eq('client_id', rawConfig.clientId);

  const filteredConvs =
    outstandIds.length > 0 && targetAccounts.length < allAccounts.length
      ? (convRows || []).filter((c: any) => outstandIds.includes(c.outstand_account_id))
      : convRows || [];

  dmConversationsTotal = filteredConvs.length;
  dmUnreadConversations = filteredConvs.filter((c: any) => Number(c.unread_count || 0) > 0).length;

  const convIds = filteredConvs.map((c: any) => c.outstand_conversation_id).filter(Boolean);
  if (convIds.length > 0) {
    const [{ count: inCnt }, { count: outCnt }] = await Promise.all([
      supabaseAdmin
        .from('social_messages')
        .select('id', { count: 'exact', head: true })
        .in('outstand_conversation_id', convIds)
        .eq('direction', 'inbound')
        .gte('created_at', sinceDate.toISOString())
        .lte('created_at', untilDate.toISOString()),
      supabaseAdmin
        .from('social_messages')
        .select('id', { count: 'exact', head: true })
        .in('outstand_conversation_id', convIds)
        .eq('direction', 'outbound')
        .gte('created_at', sinceDate.toISOString())
        .lte('created_at', untilDate.toISOString()),
    ]);
    inboundMessagesCount = inCnt || 0;
    outboundRepliesCount = outCnt || 0;
  }

  let commentsQuery = supabaseAdmin
    .from('social_comments')
    .select('id, reply_status, outstand_account_id')
    .eq('client_id', rawConfig.clientId)
    .gte('commented_at', sinceDate.toISOString())
    .lte('commented_at', untilDate.toISOString());
  if (outstandIds.length > 0 && targetAccounts.length < allAccounts.length) {
    commentsQuery = commentsQuery.in('outstand_account_id', outstandIds);
  }
  const { data: commentRows } = await commentsQuery;
  commentsTotal = (commentRows || []).length;
  commentsUnreplied = (commentRows || []).filter((c: any) => c.reply_status !== 'replied').length;

  // Complete Outstand Metrics Dictionary
  const allMetricValues: Record<string, number | null> = {
    followers_count: totals.followers_count,
    following_count: totals.following_count,
    followers_gained: totals.followers_gained,
    followers_lost: totals.followers_lost,
    net_follower_change: totals.net_follower_change,
    followers_pct_delta: computePctDelta(totals.followers_count, prevTotals.followers_count),
    fan_count: totals.fan_count,

    views: totals.views,
    impressions: totals.impressions,
    reach: totals.reach,
    accounts_engaged: totals.accounts_engaged,
    page_media_view: totals.page_media_view,
    page_total_media_view_unique: totals.page_total_media_view_unique,
    views_pct_delta: computePctDelta(totals.views, prevTotals.views),
    reach_pct_delta: computePctDelta(totals.reach, prevTotals.reach),

    total_interactions: totals.total_interactions,
    engagement_rate: accountEr,
    likes: totals.likes,
    reactions_total: postStats.post_reactions_total || totals.likes,
    comments: totals.comments,
    shares: totals.shares,
    saves: totals.saves,
    page_post_engagements: totals.page_post_engagements,
    post_clicks: postStats.post_clicks,
    interactions_pct_delta: computePctDelta(totals.total_interactions, prevTotals.total_interactions),
    likes_pct_delta: computePctDelta(totals.likes, prevTotals.likes),
    comments_pct_delta: computePctDelta(totals.comments, prevTotals.comments),
    shares_pct_delta: computePctDelta(totals.shares, prevTotals.shares),
    saves_pct_delta: computePctDelta(totals.saves, prevTotals.saves),

    total_plays: postStats.total_plays,
    replays: postStats.replays,
    video_followers_gained: postStats.video_followers_gained,
    total_watch_time_ms: postStats.total_watch_time_ms,
    avg_watch_time_ms: postStats.avg_watch_time_ms,
    avg_skip_rate: postStats.avg_skip_rate,
    avg_completion_rate: postStats.avg_completion_rate,
    avg_post_engagement_rate: postStats.avg_post_engagement_rate,

    stories_count: totals.stories_count,
    story_views: totals.story_views,
    story_interactions: totals.story_interactions,
    story_replies: postStats.story_replies,
    story_profile_visits: postStats.story_profile_visits,
    story_follows: postStats.story_follows,
    story_link_clicks: postStats.story_link_clicks,
    story_tap_forward: postStats.story_tap_forward,
    story_tap_back: postStats.story_tap_back,
    story_tap_exit: postStats.story_tap_exit,
    story_swipe_forward: postStats.story_swipe_forward,

    output_total: totals.output_total,
    posts_count_reported: totals.posts_count_reported,
    posts_count: totals.posts_count,
    reels_count: totals.reels_count,
    videos_count: totals.videos_count,
    carousels_count: totals.carousels_count,
    output_pct_delta: computePctDelta(totals.output_total, prevTotals.output_total),

    dm_conversations_total: dmConversationsTotal,
    dm_unread_conversations: dmUnreadConversations,
    inbound_messages_count: inboundMessagesCount,
    outbound_replies_count: outboundRepliesCount,
    comments_total: commentsTotal,
    comments_unreplied: commentsUnreplied,
  };

  const sectionSet = new Set<ReportSectionId>(rawConfig.sections || ['selectedMetrics']);
  const sections = {
    selectedMetrics: sectionSet.has('selectedMetrics'),
    deliverables: sectionSet.has('deliverables'),
    platformBreakdown: sectionSet.has('platformBreakdown'),
    accountBreakdown: sectionSet.has('accountBreakdown'),
    monthlyProgress: sectionSet.has('monthlyProgress'),
    formatPerformance: sectionSet.has('formatPerformance'),
    topPosts: sectionSet.has('topPosts'),
    demographics: sectionSet.has('demographics'),
    inboxSummary: sectionSet.has('inboxSummary'),
    manualMetrics: sectionSet.has('manualMetrics'),
    notes: sectionSet.has('notes'),
  };

  const ymForDeliverables =
    rawConfig.reportMonth?.substring(0, 7) || untilDate.toISOString().substring(0, 7);

  let deliverablesData: AssembledCustomReport['deliverables'];
  if (sections.deliverables) {
    const autoCounts = await calculateMonthlyDeliverables(rawConfig.clientId, ymForDeliverables);
    const rows = buildDeliverablesList(client, autoCounts, labels);
    const targetTotal = rows.reduce((s, r) => s + r.target, 0);
    const publishedTotal = rows.reduce((s, r) => s + r.published, 0);
    deliverablesData = {
      rows,
      targetTotal,
      publishedTotal,
      completionPct: targetTotal > 0 ? Math.round((publishedTotal / targetTotal) * 100) : null,
    };
  }

  const platformBreakdown = sections.platformBreakdown
    ? Array.from(platformAgg.values())
        .map((p) => {
          const d = p.reach || p.views || p.impressions;
          return {
            ...p,
            engagement_rate: d > 0 ? Math.round((p.total_interactions / d) * 10000) / 100 : 0,
            share_of_views_pct:
              totals.views > 0 ? Math.round((p.views / totals.views) * 1000) / 10 : 0,
          };
        })
        .sort((a, b) => b.views - a.views)
    : undefined;

  const monthlyProgress = sections.monthlyProgress
    ? {
        months: momMonths,
        combined: buildMonthlyProgressSeries(monthKeys, monthlyRows, historyPosts, targetAccounts).combined,
      }
    : undefined;

  const formatPerformance = sections.formatPerformance
    ? computeFormatPerformance(periodPosts)
    : undefined;

  const topPostsLimit = Math.max(1, Math.min(20, Number(rawConfig.topPostsLimit || 5)));
  const topPosts = sections.topPosts
    ? rankTopPosts(periodPosts, rawConfig.topPostsSortBy || 'views', 3, topPostsLimit).topCombined
    : undefined;

  const logoAsset = rawConfig.showLogo !== false ? await fetchLogoAsset(client.logo_url) : null;

  const dateFmt = lang === 'ar' ? 'ar-EG' : 'en-US';
  const periodLabel = `${sinceDate.toLocaleDateString(dateFmt, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })} – ${untilDate.toLocaleDateString(dateFmt, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;

  return {
    config: rawConfig,
    lang,
    title:
      rawConfig.title?.trim() ||
      (lang === 'ar' ? `تقرير أداء ${client.name}` : `${client.name} — Performance Report`),
    periodLabel,
    generatedAtLabel: new Date().toLocaleDateString(dateFmt, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    preparedBy: rawConfig.preparedBy?.trim() || null,
    client: {
      id: client.id,
      name: client.name,
      company: client.company || null,
      email: client.email || null,
      phone: client.phone || null,
      logo_url: client.logo_url || null,
    },
    connectedAccounts: targetAccounts.map((a: any) => ({
      id: a.id,
      outstand_account_id: a.outstand_account_id || a.account_id,
      account_name: a.account_name || a.username || a.platform,
      username: a.username || null,
      platform: String(a.platform || '').toLowerCase(),
      followers_count:
        accountRows.find((r) => r.id === a.id)?.followers_count ?? 0,
    })),
    allMetricValues,
    selectedMetricGroups: sections.selectedMetrics
      ? buildSelectedMetricGroups(rawConfig.selectedMetrics || [], allMetricValues, lang)
      : [],
    sections,
    deliverables: deliverablesData,
    platformBreakdown,
    accountBreakdown: sections.accountBreakdown ? accountRows : undefined,
    monthlyProgress,
    formatPerformance,
    topPosts,
    demographics: sections.demographics ? demographicsList : undefined,
    inboxSummary: sections.inboxSummary
      ? {
          dm_conversations_total: dmConversationsTotal,
          dm_unread_conversations: dmUnreadConversations,
          inbound_messages_count: inboundMessagesCount,
          outbound_replies_count: outboundRepliesCount,
          comments_total: commentsTotal,
          comments_unreplied: commentsUnreplied,
        }
      : undefined,
    manualMetrics: sections.manualMetrics ? (rawConfig.manualMetrics || []).filter((m) => m.label.trim()) : undefined,
    notes: sections.notes ? rawConfig.notes?.trim() || null : undefined,
    logoAsset,
  };
}
