export type PostRankMetric =
  | 'views'
  | 'reach'
  | 'engagements'
  | 'engagement_rate'
  | 'shares_saves'
  | 'watch_time';

export interface MonthWindow {
  monthKey: string; // 'YYYY-MM'
  monthStart: string; // 'YYYY-MM-01'
  monthEnd: string; // 'YYYY-MM-DD'
  sinceIso: string;
  untilIso: string;
  sinceUnix: number;
  untilUnix: number;
  isCompleted: boolean;
}

/** Build the last N UTC calendar month windows ordered oldest -> current. */
export function buildMonthWindows(months = 6, now: Date = new Date()): MonthWindow[] {
  const count = Math.max(1, Math.min(24, Math.floor(months)));
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth(); // 0-indexed
  const currentKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

  const windows: MonthWindow[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const startDate = new Date(Date.UTC(currentYear, currentMonth - i, 1, 0, 0, 0, 0));
    const y = startDate.getUTCFullYear();
    const m = startDate.getUTCMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const lastDayDate = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
    const isCompleted = monthKey < currentKey;
    const effectiveUntil = isCompleted ? lastDayDate : now;

    const mm = String(m + 1).padStart(2, '0');
    const ddEnd = String(lastDayDate.getUTCDate()).padStart(2, '0');

    windows.push({
      monthKey,
      monthStart: `${y}-${mm}-01`,
      monthEnd: `${y}-${mm}-${ddEnd}`,
      sinceIso: startDate.toISOString(),
      untilIso: effectiveUntil.toISOString(),
      sinceUnix: Math.floor(startDate.getTime() / 1000),
      untilUnix: Math.floor(effectiveUntil.getTime() / 1000),
      isCompleted,
    });
  }
  return windows;
}

/** Compute 1-decimal percentage change between current and previous values cleanly. */
export function computePctDelta(current: number, previous?: number | null): number | null {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

/** Compute normalized engagement rate (%) for a published post. */
export function computePostEngagementRate(post: {
  engagement_rate?: number | null;
  like_count?: number | null;
  comments_count?: number | null;
  shares_count?: number | null;
  saves_count?: number | null;
  reach?: number | null;
  views_count?: number | null;
  impressions?: number | null;
}): number {
  const stored = post.engagement_rate;
  if (stored !== null && stored !== undefined && Number.isFinite(Number(stored)) && Number(stored) > 0) {
    // Outstand occasionally stores fractional rates (0.045) or percentages (4.5); normalize rates < 1 when denominator confirms.
    const raw = Number(stored);
    return Math.round(raw * 100) / 100;
  }
  const interactions =
    Number(post.like_count || 0) +
    Number(post.comments_count || 0) +
    Number(post.shares_count || 0) +
    Number(post.saves_count || 0);
  const denom =
    Number(post.reach || 0) ||
    Number(post.views_count || 0) ||
    Number(post.impressions || 0);
  if (denom <= 0 || interactions <= 0) return 0;
  return Math.round((interactions / denom) * 10000) / 100;
}

function getPostScoreByMetric(post: any, sortBy: PostRankMetric): number {
  if (sortBy === 'reach') return Number(post.reach || 0);
  if (sortBy === 'engagements') return Number(post.total_interactions || 0);
  if (sortBy === 'engagement_rate') return Number(post.computed_engagement_rate || 0);
  if (sortBy === 'shares_saves') return Number(post.shares_plus_saves || 0);
  if (sortBy === 'watch_time') return Number(post.avg_watch_time_ms || 0) || Number(post.total_plays || 0);
  return Number(post.views_count || 0) || Number(post.total_plays || 0) || Number(post.impressions || 0);
}

/** Resolve a safe https/http permalink from any post row shape or nested analytics payload. */
export function resolvePostPermalink(post: Record<string, any> | null | undefined): string | null {
  if (!post || typeof post !== 'object') return null;
  const analytics = post.analytics_json as Record<string, any> | undefined;
  const candidates = [
    post.permalink,
    post.platformPostUrl,
    post.platform_post_url,
    post.url,
    analytics?.platform_post_url,
    analytics?.permalink,
    analytics?.url,
    analytics?.metrics?.platform_post_url,
  ];
  for (const c of candidates) {
    const raw = String(c ?? '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
  }
  const plat = String(post.platform || '').toLowerCase();
  const postId = String(post.post_id || '').trim();
  if (plat === 'facebook' && postId && /^\d[\d_]*$/.test(postId)) {
    return `https://www.facebook.com/${postId}`;
  }
  return null;
}

/** Enrich valid posts with ER% and engagement totals, returning combined + per-account top winners. */
export function rankTopPosts(
  posts: any[],
  sortBy: PostRankMetric = 'views',
  limitPerAccount = 3,
  limitCombined = 6
) {
  const valid = (posts || [])
    .filter((p) => p && !['deleted', 'error', 'duplicate'].includes(String(p.status || '')))
    .map((p) => {
      const interactions =
        Number(p.like_count || 0) +
        Number(p.comments_count || 0) +
        Number(p.shares_count || 0) +
        Number(p.saves_count || 0);
      return {
        ...p,
        permalink: resolvePostPermalink(p),
        total_interactions: interactions,
        shares_plus_saves: Number(p.shares_count || 0) + Number(p.saves_count || 0),
        computed_engagement_rate: computePostEngagementRate(p),
      };
    });

  const compare = (a: any, b: any) => {
    const diff = getPostScoreByMetric(b, sortBy) - getPostScoreByMetric(a, sortBy);
    if (diff !== 0) return diff;
    return String(b.posted_at || '').localeCompare(String(a.posted_at || ''));
  };

  const rankedAll = [...valid].sort(compare);
  const topByAccount: Record<string, any[]> = {};
  for (const post of rankedAll) {
    const accKey = String(post.account_id || '');
    if (!accKey) continue;
    if (!topByAccount[accKey]) topByAccount[accKey] = [];
    if (topByAccount[accKey].length < limitPerAccount) {
      topByAccount[accKey].push(post);
    }
  }

  return {
    rankedPosts: rankedAll,
    topCombined: rankedAll.slice(0, limitCombined),
    topByAccount,
  };
}

/** Benchmark average views, reach, interactions, and ER% by content format (post/reel/carousel/video/story). */
export function computeFormatPerformance(posts: any[]) {
  const valid = (posts || []).filter(
    (p) => p && !['deleted', 'error', 'duplicate'].includes(String(p.status || ''))
  );
  const groups = new Map<string, any>();

  for (const p of valid) {
    const fmt = String(p.post_type || 'post').toLowerCase();
    const cur = groups.get(fmt) || {
      post_type: fmt,
      count: 0,
      total_views: 0,
      total_reach: 0,
      total_interactions: 0,
      er_sum: 0,
    };
    const er = computePostEngagementRate(p);
    const interactions =
      Number(p.like_count || 0) +
      Number(p.comments_count || 0) +
      Number(p.shares_count || 0) +
      Number(p.saves_count || 0);
    cur.count += 1;
    cur.total_views += Number(p.views_count || 0);
    cur.total_reach += Number(p.reach || 0);
    cur.total_interactions += interactions;
    cur.er_sum += er;
    groups.set(fmt, cur);
  }

  return Array.from(groups.values())
    .map((g) => ({
      post_type: g.post_type,
      count: g.count,
      total_views: g.total_views,
      total_reach: g.total_reach,
      total_interactions: g.total_interactions,
      avg_views: g.count > 0 ? Math.round(g.total_views / g.count) : 0,
      avg_reach: g.count > 0 ? Math.round(g.total_reach / g.count) : 0,
      avg_interactions: g.count > 0 ? Math.round(g.total_interactions / g.count) : 0,
      avg_engagement_rate: g.count > 0 ? Math.round((g.er_sum / g.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.avg_views - a.avg_views);
}

export interface MonthlyBucket {
  month_key: string;
  followers_count: number;
  net_follower_change: number;
  views: number;
  impressions: number;
  reach: number;
  total_interactions: number;
  likes: number;
  comments_count: number;
  shares: number;
  saves: number;
  posts_count: number;
  reels_count: number;
  stories_count: number;
  carousels_count: number;
  videos_count: number;
  output_total: number;
  engagement_rate: number;
  mom: {
    followers_pct: number | null;
    views_pct: number | null;
    reach_pct: number | null;
    interactions_pct: number | null;
    output_pct: number | null;
  };
}

function emptyMonthlyBucket(monthKey: string): MonthlyBucket {
  return {
    month_key: monthKey,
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
    carousels_count: 0,
    videos_count: 0,
    output_total: 0,
    engagement_rate: 0,
    mom: {
      followers_pct: null,
      views_pct: null,
      reach_pct: null,
      interactions_pct: null,
      output_pct: null,
    },
  };
}

function finalizeMoMSeries(bucketsByMonth: Map<string, MonthlyBucket>, monthKeys: string[]): MonthlyBucket[] {
  const ordered = monthKeys.map((k) => {
    const b = bucketsByMonth.get(k) || emptyMonthlyBucket(k);
    b.output_total = b.posts_count + b.reels_count + b.stories_count + b.carousels_count + b.videos_count;
    const denom = b.reach || b.views || b.impressions;
    b.engagement_rate = denom > 0 ? Math.round((b.total_interactions / denom) * 10000) / 100 : 0;
    return b;
  });

  for (let i = 1; i < ordered.length; i++) {
    const cur = ordered[i];
    const prev = ordered[i - 1];
    cur.mom = {
      followers_pct: computePctDelta(cur.followers_count, prev.followers_count),
      views_pct: computePctDelta(cur.views, prev.views),
      reach_pct: computePctDelta(cur.reach, prev.reach),
      interactions_pct: computePctDelta(cur.total_interactions, prev.total_interactions),
      output_pct: computePctDelta(cur.output_total, prev.output_total),
    };
  }
  return ordered;
}

/** Merge persisted monthly metric rows with post-level fallback per month for combined, platform, and account views. */
export function buildMonthlyProgressSeries(
  monthKeys: string[],
  monthlyRows: any[],
  postsFallback: any[],
  targetAccounts: any[]
) {
  const combinedMap = new Map<string, MonthlyBucket>();
  const byPlatformMaps = new Map<string, Map<string, MonthlyBucket>>();
  const byAccountMaps = new Map<string, Map<string, MonthlyBucket>>();

  const addRow = (targetMap: Map<string, MonthlyBucket>, monthKey: string, r: any) => {
    const cur = targetMap.get(monthKey) || emptyMonthlyBucket(monthKey);
    cur.followers_count += Number(r.followers_count || 0);
    cur.net_follower_change += Number(r.net_follower_change || 0);
    cur.views += Number(r.views || 0) || Number(r.impressions || 0);
    cur.impressions += Number(r.impressions || 0) || Number(r.views || 0);
    cur.reach += Number(r.reach || 0);
    cur.total_interactions += Number(r.total_interactions || 0);
    cur.likes += Number(r.likes || 0);
    cur.comments_count += Number(r.comments_count || 0);
    cur.shares += Number(r.shares || 0);
    cur.saves += Number(r.saves || 0);
    cur.posts_count += Number(r.posts_count || 0);
    cur.reels_count += Number(r.reels_count || 0);
    cur.stories_count += Number(r.stories_count || 0);
    cur.carousels_count += Number(r.carousels_count || 0);
    cur.videos_count += Number(r.videos_count || 0);
    targetMap.set(monthKey, cur);
  };

  // Track which (account_id, month_key) pairs already have full account-level snapshots
  const coveredPairs = new Set<string>();
  for (const r of monthlyRows || []) {
    const mk = String(r.month_key || '');
    if (!monthKeys.includes(mk)) continue;
    const accId = String(r.account_id || '');
    const plat = String(r.platform || '').toLowerCase();
    coveredPairs.add(`${accId}::${mk}`);
    addRow(combinedMap, mk, r);
    if (plat) {
      if (!byPlatformMaps.has(plat)) byPlatformMaps.set(plat, new Map());
      addRow(byPlatformMaps.get(plat)!, mk, r);
    }
    if (accId) {
      if (!byAccountMaps.has(accId)) byAccountMaps.set(accId, new Map());
      addRow(byAccountMaps.get(accId)!, mk, r);
    }
  }

  // Fallback for (account, month) pairs not yet backfilled into client_social_monthly_metrics: aggregate from posts
  for (const p of postsFallback || []) {
    if (!p || ['deleted', 'error', 'duplicate'].includes(String(p.status || ''))) continue;
    const mk = String(p.posted_at || '').slice(0, 7);
    if (!monthKeys.includes(mk)) continue;
    const accId = String(p.account_id || '');
    const plat = String(p.platform || '').toLowerCase();
    if (coveredPairs.has(`${accId}::${mk}`)) continue;

    const pt = String(p.post_type || 'post').toLowerCase();
    const interactions =
      Number(p.like_count || 0) +
      Number(p.comments_count || 0) +
      Number(p.shares_count || 0) +
      Number(p.saves_count || 0);

    const fallbackRow = {
      views: Number(p.views_count || 0) || Number(p.impressions || 0),
      impressions: Number(p.impressions || 0) || Number(p.views_count || 0),
      reach: Number(p.reach || 0),
      likes: Number(p.like_count || 0),
      comments_count: Number(p.comments_count || 0),
      shares: Number(p.shares_count || 0),
      saves: Number(p.saves_count || 0),
      total_interactions: interactions,
      posts_count: pt === 'post' || pt === 'photo' ? 1 : 0,
      reels_count: pt === 'reel' ? 1 : 0,
      stories_count: pt === 'story' ? 1 : 0,
      carousels_count: pt === 'carousel' ? 1 : 0,
      videos_count: pt === 'video' ? 1 : 0,
    };

    addRow(combinedMap, mk, fallbackRow);
    if (plat) {
      if (!byPlatformMaps.has(plat)) byPlatformMaps.set(plat, new Map());
      addRow(byPlatformMaps.get(plat)!, mk, fallbackRow);
    }
    if (accId) {
      if (!byAccountMaps.has(accId)) byAccountMaps.set(accId, new Map());
      addRow(byAccountMaps.get(accId)!, mk, fallbackRow);
    }
  }

  // Ensure every connected platform and account gets an entry even with 0 rows
  for (const acc of targetAccounts || []) {
    const plat = String(acc.platform || '').toLowerCase();
    const accId = String(acc.outstand_account_id || acc.account_id || '');
    if (plat && !byPlatformMaps.has(plat)) byPlatformMaps.set(plat, new Map());
    if (accId && !byAccountMaps.has(accId)) byAccountMaps.set(accId, new Map());
  }

  const byPlatform: Record<string, MonthlyBucket[]> = {};
  for (const [plat, map] of byPlatformMaps.entries()) {
    byPlatform[plat] = finalizeMoMSeries(map, monthKeys);
  }

  const byAccount: Record<string, MonthlyBucket[]> = {};
  for (const [accId, map] of byAccountMaps.entries()) {
    byAccount[accId] = finalizeMoMSeries(map, monthKeys);
  }

  return {
    combined: finalizeMoMSeries(combinedMap, monthKeys),
    byPlatform,
    byAccount,
  };
}

function toNullableNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Map one account entry of Outstand's post analytics to client_social_posts metric columns.
 * Metrics the platform does not report are stored as null ("not available"), never as 0:
 *  - fields Outstand lists in platform_specific.unavailable_fields (e.g. Facebook shares);
 *  - reach of 0 on a post that has views: Meta returns 0 unique viewers for many Facebook posts.
 * Facebook "likes" counts only the Like reaction, so reactions_total is used there instead.
 */
export function mapPostAnalyticsToColumns(item: any) {
  const m = item?.metrics || item || {};
  const ps = m?.platform_specific || {};
  const network = String(item?.social_account?.network || '').toLowerCase();
  const unavailable = new Set(
    (Array.isArray(ps.unavailable_fields) ? ps.unavailable_fields : []).map((f: unknown) => String(f))
  );

  const views = Number(m.views || 0) || Number(m.total_plays || 0) || Number(m.impressions || 0);
  const impressions = Number(m.impressions || 0) || Number(m.views || 0) || Number(m.total_plays || 0);

  let reach = unavailable.has('reach') ? null : toNullableNumber(m.reach);
  if (reach === 0 && (views > 0 || impressions > 0)) reach = null;

  const reactions = toNullableNumber(ps.reactions_total);
  const likes =
    network === 'facebook' && reactions !== null && !unavailable.has('reactions')
      ? reactions
      : toNullableNumber(m.likes) ?? 0;

  return {
    views_count: views,
    impressions,
    reach,
    like_count: likes,
    comments_count: toNullableNumber(m.comments) ?? 0,
    shares_count: unavailable.has('shares') ? null : toNullableNumber(m.shares),
    saves_count: unavailable.has('saves') ? null : toNullableNumber(m.saves),
    engagement_rate: toNullableNumber(m.engagement_rate),
    total_plays: toNullableNumber(m.total_plays),
    replays: toNullableNumber(m.replays),
    avg_watch_time_ms: toNullableNumber(m.average_watch_time_ms),
    total_watch_time_ms: toNullableNumber(m.total_watch_time_ms),
    followers_gained: toNullableNumber(m.followers_gained),
  };
}
