import type { AssembledCustomReport } from './customReportAssembler';
import { resolvePostPermalink } from '../socialAnalyticsHelpers';

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateCustomReportCsv(report: AssembledCustomReport): Buffer {
  const lines: string[] = [];
  const pushRow = (cols: unknown[]) => lines.push(cols.map(csvCell).join(','));

  pushRow(['Report Title', report.title]);
  pushRow(['Client', report.client.name]);
  pushRow(['Period', report.periodLabel]);
  pushRow(['Generated At', report.generatedAtLabel]);
  lines.push('');

  if (report.sections.selectedMetrics && report.selectedMetricGroups.length > 0) {
    pushRow(['Section', 'Selected Outstand Metrics']);
    pushRow(['Category', 'Metric', 'Formatted Value', 'Raw Value']);
    for (const grp of report.selectedMetricGroups) {
      for (const it of grp.items) {
        pushRow([grp.categoryLabel, it.label, it.formattedValue, it.rawValue ?? 0]);
      }
    }
    lines.push('');
  }

  if (report.sections.deliverables && report.deliverables) {
    pushRow(['Section', 'Deliverables vs Targets']);
    pushRow(['Type', 'Target', 'Published', 'Variance', 'Completion %']);
    for (const d of report.deliverables.rows) {
      pushRow([d.label, d.target, d.published, d.variance, d.completionPct ?? '']);
    }
    lines.push('');
  }

  if (report.sections.platformBreakdown && report.platformBreakdown?.length) {
    pushRow(['Section', 'Platform Comparison']);
    pushRow(['Platform', 'Accounts', 'Followers', 'Views', 'Reach', 'Interactions', 'ER %', 'Share %']);
    for (const p of report.platformBreakdown) {
      pushRow([p.platform, p.account_count, p.followers_count, p.views, p.reach, p.total_interactions, p.engagement_rate, p.share_of_views_pct]);
    }
    lines.push('');
  }

  if (report.sections.accountBreakdown && report.accountBreakdown?.length) {
    pushRow(['Section', 'Per-Account Breakdown']);
    pushRow(['Account', 'Platform', 'Followers', 'Views', 'Reach', 'Interactions', 'Output']);
    for (const a of report.accountBreakdown) {
      pushRow([a.account_name, a.platform, a.followers_count, a.views, a.reach, a.total_interactions, a.output_total]);
    }
    lines.push('');
  }

  if (report.sections.monthlyProgress && report.monthlyProgress?.combined.length) {
    pushRow(['Section', 'Month-to-Month Progress']);
    pushRow(['Month', 'Followers', 'Views', 'Reach', 'Interactions', 'ER %', 'Output']);
    for (const m of report.monthlyProgress.combined) {
      pushRow([m.month_key, m.followers_count, m.views, m.reach, m.total_interactions, m.engagement_rate, m.output_total]);
    }
    lines.push('');
  }

  if (report.sections.formatPerformance && report.formatPerformance?.length) {
    pushRow(['Section', 'Format Performance']);
    pushRow(['Format', 'Count', 'Total Views', 'Avg Views', 'Avg Interactions', 'Avg ER %']);
    for (const f of report.formatPerformance) {
      pushRow([f.post_type, f.count, f.total_views, f.avg_views, f.avg_interactions, f.avg_engagement_rate]);
    }
    lines.push('');
  }

  if (report.sections.topPosts && report.topPosts?.length) {
    pushRow(['Section', 'Top Performing Posts']);
    pushRow(['Caption', 'Platform', 'Type', 'Views', 'Engagements', 'ER %', 'URL']);
    for (const p of report.topPosts) {
      pushRow([p.caption || '', p.platform, p.post_type, p.views_count || p.total_plays || 0, p.total_interactions || 0, p.computed_engagement_rate || 0, resolvePostPermalink(p) || '']);
    }
    lines.push('');
  }

  if (report.sections.demographics && report.demographics?.length) {
    pushRow(['Section', 'Audience Demographics']);
    pushRow(['Account', 'Platform', 'Breakdown', 'Segment', 'Value', 'Percentage']);
    for (const acc of report.demographics) {
      for (const b of acc.breakdowns) {
        for (const it of b.items) {
          pushRow([acc.accountName, acc.platform, b.breakdown, it.label, it.value, it.percentage ?? '']);
        }
      }
    }
    lines.push('');
  }

  if (report.sections.inboxSummary && report.inboxSummary) {
    const ib = report.inboxSummary;
    pushRow(['Section', 'Inbox Summary']);
    pushRow(['Total Conversations', ib.dm_conversations_total]);
    pushRow(['Unread Threads', ib.dm_unread_conversations]);
    pushRow(['Inbound Messages', ib.inbound_messages_count]);
    pushRow(['Team Replies', ib.outbound_replies_count]);
    pushRow(['Synced Comments', ib.comments_total]);
    pushRow(['Unreplied Comments', ib.comments_unreplied]);
    lines.push('');
  }

  if (report.sections.manualMetrics && report.manualMetrics?.length) {
    pushRow(['Section', 'Custom Metrics']);
    for (const m of report.manualMetrics) {
      pushRow([m.label, m.value]);
    }
    lines.push('');
  }

  if (report.sections.notes && report.notes) {
    pushRow(['Section', 'Executive Notes']);
    pushRow([report.notes]);
  }

  // Add UTF-8 BOM so Excel renders Arabic & English cleanly on double-click
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}
