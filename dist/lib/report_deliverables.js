"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateMonthlyDeliverables = calculateMonthlyDeliverables;
exports.calculateMonthlySocialMetricsSummary = calculateMonthlySocialMetricsSummary;
const supabase_1 = require("./supabase");
const outstandClient_1 = require("../services/outstandClient");
const socialSyncService_1 = require("../services/socialSyncService");
function getMonthBounds(yearMonth) {
    if (!yearMonth)
        return null;
    const [yearStr, monthStr] = yearMonth.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    if (Number.isNaN(year) || Number.isNaN(month))
        return null;
    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month, 1, 0, 0, 0));
    return { startIso: startDate.toISOString(), endIso: endDate.toISOString() };
}
/**
 * Calculates published content counts for a client in YYYY-MM by combining
 * live Outstand-synced posts (`client_social_posts`) and CRM Content Hub items
 * (`contents`), deduplicated via `content_id`.
 */
async function calculateMonthlyDeliverables(clientId, yearMonth) {
    const result = {
        num_posts: 0,
        num_reels: 0,
        num_stories: 0,
        num_photos: 0,
    };
    if (!clientId || !yearMonth)
        return result;
    const bounds = getMonthBounds(yearMonth);
    if (!bounds)
        return result;
    try {
        const [{ data: contents }, { data: socialPosts }] = await Promise.all([
            supabase_1.supabaseAdmin
                .from('contents')
                .select('id, content_type, published_at, scheduled_date, created_at, publish_status')
                .eq('client_id', clientId),
            supabase_1.supabaseAdmin
                .from('client_social_posts')
                .select('id, content_id, post_type, status, posted_at')
                .eq('client_id', clientId)
                .gte('posted_at', bounds.startIso)
                .lt('posted_at', bounds.endIso),
        ]);
        const seenContentIds = new Set();
        for (const sp of socialPosts || []) {
            if (sp.status === 'deleted' || sp.status === 'error' || sp.status === 'duplicate')
                continue;
            if (sp.content_id)
                seenContentIds.add(sp.content_id);
            const t = (sp.post_type || 'post').toLowerCase();
            if (t === 'reel')
                result.num_reels++;
            else if (t === 'story')
                result.num_stories++;
            else if (t === 'photo')
                result.num_photos++;
            else
                result.num_posts++;
        }
        for (const item of contents || []) {
            if (seenContentIds.has(item.id))
                continue;
            const dateRef = item.published_at || item.scheduled_date || item.created_at;
            if (!dateRef || dateRef < bounds.startIso || dateRef >= bounds.endIso)
                continue;
            const type = (item.content_type || '').toLowerCase();
            if (type === 'post')
                result.num_posts++;
            else if (type === 'reel')
                result.num_reels++;
            else if (type === 'story')
                result.num_stories++;
            else if (type === 'photo' || type === 'photos')
                result.num_photos++;
        }
        return result;
    }
    catch (err) {
        console.error('Failed to calculate monthly deliverables:', err);
        return result;
    }
}
/**
 * Queries Outstand live metrics + DB daily snapshots + inbox inbound messages
 * to build a complete Monthly Report summary for `clientId` in `yearMonth`.
 */
async function calculateMonthlySocialMetricsSummary(clientId, yearMonth, refreshFromOutstand = true) {
    const counts = await calculateMonthlyDeliverables(clientId, yearMonth);
    const summary = {
        ...counts,
        views: 0,
        interactions: 0,
        messages: 0,
        reach: 0,
        likes: 0,
        comments_count: 0,
        shares_count: 0,
        saves_count: 0,
        followers_total: 0,
        follower_growth: 0,
    };
    const bounds = getMonthBounds(yearMonth);
    if (!bounds)
        return summary;
    const { data: accounts } = await supabase_1.supabaseAdmin
        .from('client_social_accounts')
        .select('*')
        .eq('client_id', clientId);
    const sinceUnix = Math.floor(Date.parse(bounds.startIso) / 1000);
    const untilUnix = Math.min(Math.floor(Date.parse(bounds.endIso) / 1000), Math.floor(Date.now() / 1000));
    for (const acc of accounts || []) {
        if (!acc.outstand_account_id)
            continue;
        if (refreshFromOutstand) {
            try {
                await (0, socialSyncService_1.syncAccountMetricsAndPosts)(acc, bounds.startIso, new Date(untilUnix * 1000).toISOString());
            }
            catch {
                // Best-effort live sync
            }
            try {
                const resp = await outstandClient_1.outstandClient.getAccountMetrics(acc.outstand_account_id, {
                    since: sinceUnix,
                    until: untilUnix,
                });
                const m = resp?.data || resp || {};
                const eng = m.engagement || {};
                const fg = m.follower_growth || {};
                summary.followers_total += Number(m.followers_count || 0);
                summary.follower_growth += Number(fg.net_follower_change || 0);
                summary.views += Number(eng.views ?? eng.impressions ?? 0);
                summary.reach += Number(eng.reach ?? 0);
                summary.likes += Number(eng.likes ?? 0);
                summary.comments_count += Number(eng.comments ?? 0);
                summary.shares_count += Number(eng.shares ?? 0);
                summary.saves_count += Number(eng.saves ?? 0);
                summary.interactions += Number(eng.total_interactions ??
                    eng.post_engagements ??
                    (Number(eng.likes || 0) + Number(eng.comments || 0) + Number(eng.shares || 0) + Number(eng.saves || 0)));
            }
            catch {
                // Fallback below if live call errors
            }
        }
    }
    // Recalculate post/reel/story counts after sync
    const refreshedCounts = await calculateMonthlyDeliverables(clientId, yearMonth);
    summary.num_posts = refreshedCounts.num_posts;
    summary.num_reels = refreshedCounts.num_reels;
    summary.num_stories = refreshedCounts.num_stories;
    summary.num_photos = refreshedCounts.num_photos;
    // Count inbound DMs received in the target month
    const { data: convRows } = await supabase_1.supabaseAdmin
        .from('social_conversations')
        .select('outstand_conversation_id')
        .eq('client_id', clientId);
    const convIds = (convRows || []).map((c) => c.outstand_conversation_id).filter(Boolean);
    if (convIds.length > 0) {
        const { count: dmCount } = await supabase_1.supabaseAdmin
            .from('social_messages')
            .select('id', { count: 'exact', head: true })
            .in('outstand_conversation_id', convIds)
            .eq('direction', 'inbound')
            .gte('created_at', bounds.startIso)
            .lt('created_at', bounds.endIso);
        summary.messages = dmCount || 0;
    }
    return summary;
}
