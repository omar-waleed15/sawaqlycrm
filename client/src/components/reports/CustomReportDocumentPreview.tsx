'use client';

import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import type { AssembledCustomReport } from '@/types';

interface CustomReportDocumentPreviewProps {
  preview: AssembledCustomReport;
  loadingPreview: boolean;
  showLogo: boolean;
  hasAnySelection: boolean;
  emptySelectionMessage: string;
}

const PLATFORM_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok Business',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  x: 'X',
  threads: 'Threads',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  google_business: 'Google Business',
};

function formatMonthCell(rawKey: unknown, isAr: boolean): string {
  const s = String(rawKey ?? '');
  if (/^\d{4}-\d{2}$/.test(s)) {
    const dt = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, 1));
    return dt.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return s;
}

function formatPlatformLabel(platform: string): string {
  const key = (platform || '').toLowerCase();
  return PLATFORM_LABELS[key] || platform;
}

function formatDemoTitle(key: string, isAr: boolean): string {
  const k = key.toLowerCase();
  if (k === 'country') return isAr ? 'الدول' : 'Countries';
  if (k === 'city') return isAr ? 'المدن' : 'Cities';
  if (k === 'age') return isAr ? 'الفئات العمرية' : 'Age Brackets';
  if (k === 'gender') return isAr ? 'النوع' : 'Gender';
  return key;
}

function resolvePostUrl(post: Record<string, unknown>): string | null {
  const analytics = post.analytics_json as Record<string, unknown> | undefined;
  const analyticsMetrics = analytics?.metrics as Record<string, unknown> | undefined;
  const candidates = [
    post.permalink,
    post.platformPostUrl,
    post.platform_post_url,
    post.url,
    analytics?.platform_post_url,
    analytics?.permalink,
    analytics?.url,
    analyticsMetrics?.platform_post_url,
  ];
  for (const c of candidates) {
    const raw = String(c ?? '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
  }
  const plat = String(post.platform ?? '').toLowerCase();
  const postId = String(post.post_id ?? '').trim();
  if (plat === 'facebook' && postId && /^\d[\d_]*$/.test(postId)) {
    return `https://www.facebook.com/${postId}`;
  }
  return null;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function padTwo(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function MonthlyProgressSvgChart({
  rows,
  isAr,
}: {
  rows: Array<Record<string, unknown>>;
  isAr: boolean;
}) {
  if (!rows || rows.length === 0) return null;
  const width = 360;
  const height = 180;
  const plotLeft = 24;
  const plotRight = width - 14;
  const plotWidth = plotRight - plotLeft;
  const baselineY = 140;
  const topY = 20;
  const maxBarH = baselineY - topY;

  const maxViews = Math.max(...rows.map((r) => Number(r.views || 0)), 1);
  const maxEr = Math.max(...rows.map((r) => Number(r.engagement_rate || 0)), 1);
  const count = rows.length;
  const slotW = plotWidth / Math.max(count, 1);
  const barW = Math.min(28, Math.max(12, Math.floor(slotW * 0.48)));

  const points = rows.map((r, idx) => {
    const cx = plotLeft + slotW * idx + slotW / 2;
    const views = Number(r.views || 0);
    const er = Number(r.engagement_rate || 0);
    const erY = maxEr > 0 ? baselineY - (er / maxEr) * (maxBarH - 8) : baselineY;
    const rawKey = String(r.month_key || '');
    const label = /^\d{4}-\d{2}$/.test(rawKey)
      ? new Date(Date.UTC(Number(rawKey.slice(0, 4)), Number(rawKey.slice(5, 7)) - 1, 1)).toLocaleDateString(
          isAr ? 'ar-EG' : 'en-US',
          { month: 'short', timeZone: 'UTC' }
        )
      : rawKey.slice(-2);
    return {
      x: Math.round(cx * 10) / 10,
      y: Math.round(erY * 10) / 10,
      views,
      label,
      isLast: idx === count - 1,
    };
  });

  return (
    <div>
      <div className="text-[11px] font-bold text-[#0F172A] mb-2">
        {isAr ? 'اتجاه المشاهدات ومعدل التفاعل' : 'Views & Engagement Rate Trend'}
      </div>
      <svg
        aria-label="Monthly Views and ER Chart"
        className="w-full h-auto block overflow-visible"
        viewBox={`0 0 ${width} ${height}`}
      >
        <line stroke="#E2E8F0" strokeWidth="1" x1="18" x2={plotRight} y1="20" y2="20" />
        <line stroke="#E2E8F0" strokeWidth="1" x1="18" x2={plotRight} y1="60" y2="60" />
        <line stroke="#E2E8F0" strokeWidth="1" x1="18" x2={plotRight} y1="100" y2="100" />
        <line stroke="#E2E8F0" strokeWidth="1" x1="18" x2={plotRight} y1="140" y2="140" />

        {points.map((pt, idx) => {
          const h = pt.views > 0 ? Math.max(4, Math.round((pt.views / maxViews) * (maxBarH - 4))) : 0;
          const y = baselineY - h;
          const opacity = count <= 1 ? 1 : 0.24 + (idx / (count - 1)) * 0.76;
          return (
            <rect
              key={`bar-${idx}`}
              fill="#1D61E7"
              height={h}
              opacity={pt.isLast ? 1 : Number(opacity.toFixed(2))}
              width={barW}
              x={Math.round((pt.x - barW / 2) * 10) / 10}
              y={y}
            />
          );
        })}

        {points.length > 1 && (
          <polyline
            fill="none"
            points={points.map((p) => `${p.x},${p.y}`).join(' ')}
            stroke="#FFD200"
            strokeWidth="2.5"
          />
        )}

        {points.map((pt, idx) => (
          <circle
            key={`pt-${idx}`}
            cx={pt.x}
            cy={pt.y}
            fill={pt.isLast ? '#1D61E7' : '#0F172A'}
            r={pt.isLast ? 4 : 3.2}
            stroke="#FFD200"
            strokeWidth={pt.isLast ? 2 : 1.5}
          />
        ))}

        {points.map((pt, idx) => (
          <text
            key={`lbl-${idx}`}
            fill={pt.isLast ? '#0F172A' : '#64748B'}
            fontSize="10"
            fontWeight={pt.isLast ? '700' : '500'}
            textAnchor="middle"
            x={pt.x}
            y="158"
          >
            {pt.label}
          </text>
        ))}
      </svg>
      <div className="flex items-center gap-4 mt-2 text-[10px] text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-[#1D61E7] inline-block" />
          {isAr ? 'إجمالي المشاهدات' : 'Total Views'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-[#FFD200] inline-block" />
          {isAr ? 'معدل التفاعل %' : 'Engagement Rate %'}
        </span>
      </div>
    </div>
  );
}

export default function CustomReportDocumentPreview({
  preview,
  loadingPreview,
  showLogo,
  hasAnySelection,
  emptySelectionMessage,
}: CustomReportDocumentPreviewProps) {
  const isAr = preview.lang === 'ar';
  const localeStr = isAr ? 'ar-EG' : 'en-US';
  const channelSummary = (preview.connectedAccounts || [])
    .slice(0, 6)
    .map((acc) => {
      const handle = acc.username ? `@${String(acc.username).replace(/^@/, '')}` : acc.account_name;
      return `${formatPlatformLabel(acc.platform)} ${handle}`;
    })
    .join(', ');

  const sectionBlocks: Array<{ key: string; title: string; subtitle?: string; content: ReactNode }> = [];

  // 1. Selected Outstand KPIs
  if (preview.sections.selectedMetrics && preview.selectedMetricGroups.length > 0) {
    sectionBlocks.push({
      key: 'selectedMetrics',
      title: isAr ? 'ملخص مؤشرات الأداء المختارة' : 'Executive KPI Summary',
      subtitle: isAr ? 'الأداء الموحد عبر القنوات' : 'Consolidated Cross-Channel Performance',
      content: (
        <div>
          {preview.selectedMetricGroups.map((grp, gIdx) => (
            <div key={grp.category} className={gIdx > 0 ? 'mt-5 pt-5 border-t border-[#E2E8F0]' : ''}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D61E7] mb-2.5">
                {grp.categoryLabel}
              </div>
              {chunkArray(grp.items, 4).map((rowChunk, rIdx) => (
                <div
                  key={`${grp.category}-r-${rIdx}`}
                  className={`grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-0 sm:divide-x sm:divide-[#E2E8F0] rtl:sm:divide-x-reverse tabular-nums ${
                    rIdx > 0 ? 'mt-4 pt-4 border-t border-[#F1F5F9]' : ''
                  }`}
                >
                  {rowChunk.map((it) => {
                    const raw = Number(it.rawValue ?? 0);
                    const colorCls =
                      it.id === 'engagement_rate' || it.id === 'avg_post_engagement_rate'
                        ? 'text-[#1D61E7]'
                        : it.id === 'followers_lost' && raw > 0
                          ? 'text-[#BE123C]'
                          : (it.id.includes('_pct_delta') ||
                              it.id === 'net_follower_change' ||
                              it.id === 'followers_gained') &&
                              raw > 0
                            ? 'text-[#15803D]'
                            : raw < 0 && (it.id.includes('_pct_delta') || it.id === 'net_follower_change')
                              ? 'text-[#BE123C]'
                              : 'text-[#0F172A]';
                    return (
                      <div key={it.id} className="sm:px-3.5 first:sm:ps-0 last:sm:pe-0 min-w-0">
                        <div className="text-[11px] text-[#64748B] mb-1 truncate">
                          {it.label}
                          {it.platformHint && (
                            <span className="ms-1 text-[9px] font-bold uppercase text-[#1D61E7]">
                              {it.platformHint}
                            </span>
                          )}
                        </div>
                        <div className={`text-xl font-bold leading-tight ${colorCls}`}>
                          <bdi dir="ltr">{it.formattedValue}</bdi>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      ),
    });
  }

  // 2. Deliverables vs Targets
  if (preview.sections.deliverables && preview.deliverables) {
    const del = preview.deliverables;
    const totVar = del.publishedTotal - del.targetTotal;
    const totPct = del.completionPct;
    sectionBlocks.push({
      key: 'deliverables',
      title: isAr ? 'التسليمات الشهرية مقابل المستهدف' : 'CRM Deliverables vs Monthly Targets',
      subtitle:
        totPct !== null
          ? isAr
            ? `نسبة إنجاز النطاق الكلي ${totPct}%`
            : `${totPct}% Overall Scope Fulfillment`
          : undefined,
      content: (
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-[#1D61E7] text-white text-[10px] uppercase tracking-wider">
                <th className="py-2 px-3 font-semibold text-start">
                  {isAr ? 'نوع التسليم' : 'Deliverable Type'}
                </th>
                <th className="py-2 px-3 font-semibold text-end">
                  {isAr ? 'المنفذ / المستهدف' : 'Delivered / Target'}
                </th>
                <th className="py-2 px-3 font-semibold text-end">{isAr ? 'الفرق' : 'Variance'}</th>
                <th className="py-2 px-3 font-semibold text-end">{isAr ? 'الإنجاز %' : 'Completion %'}</th>
                <th className="py-2 px-3 font-semibold text-start w-32">{isAr ? 'التقدم' : 'Progress'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {del.rows.map((d, idx) => {
                const pctWidth = d.completionPct !== null ? Math.min(100, Math.max(0, d.completionPct)) : 0;
                return (
                  <tr key={d.key} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                    <td className="py-2.5 px-3 font-semibold text-[#0F172A]">{d.label}</td>
                    <td className="py-2.5 px-3 text-end text-[#0F172A]">
                      {d.published.toLocaleString(localeStr)} / {d.target.toLocaleString(localeStr)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-end font-semibold ${
                        d.variance > 0 ? 'text-[#15803D]' : d.variance < 0 ? 'text-[#BE123C]' : 'text-[#64748B]'
                      }`}
                    >
                      <bdi dir="ltr">{d.variance > 0 ? `+${d.variance}` : d.variance}</bdi>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-end font-semibold ${
                        d.completionPct !== null && d.completionPct >= 100 ? 'text-[#15803D]' : 'text-[#0F172A]'
                      }`}
                    >
                      {d.completionPct !== null ? `${d.completionPct}%` : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="w-full bg-[#E2E8F0] h-1.5 overflow-hidden">
                        <div className="bg-[#1D61E7] h-1.5" style={{ width: `${pctWidth}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-white font-bold border-t-2 border-[#0F172A]">
                <td className="py-2.5 px-3 text-[#0F172A]">{isAr ? 'الإجمالي' : 'Total'}</td>
                <td className="py-2.5 px-3 text-end text-[#0F172A]">
                  {del.publishedTotal.toLocaleString(localeStr)} / {del.targetTotal.toLocaleString(localeStr)}
                </td>
                <td
                  className={`py-2.5 px-3 text-end ${
                    totVar > 0 ? 'text-[#15803D]' : totVar < 0 ? 'text-[#BE123C]' : 'text-[#64748B]'
                  }`}
                >
                  <bdi dir="ltr">{totVar > 0 ? `+${totVar}` : totVar}</bdi>
                </td>
                <td className="py-2.5 px-3 text-end text-[#1D61E7]">
                  {totPct !== null ? `${totPct}%` : '—'}
                </td>
                <td className="py-2.5 px-3">
                  <div className="w-full bg-[#E2E8F0] h-1.5 overflow-hidden">
                    <div
                      className="bg-[#1D61E7] h-1.5"
                      style={{ width: `${totPct !== null ? Math.min(100, Math.max(0, totPct)) : 0}%` }}
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ),
    });
  }

  // 3. Per-Platform Comparison & Per-Account Breakdown
  const hasPlatforms = Boolean(
    preview.sections.platformBreakdown && preview.platformBreakdown && preview.platformBreakdown.length > 0
  );
  const hasAccounts = Boolean(
    preview.sections.accountBreakdown && preview.accountBreakdown && preview.accountBreakdown.length > 0
  );
  if (hasPlatforms || hasAccounts) {
    sectionBlocks.push({
      key: 'platformAccount',
      title:
        hasPlatforms && hasAccounts
          ? isAr
            ? 'مقارنة المنصات وتفصيل الحسابات'
            : 'Per-Platform Comparison & Account Breakdown'
          : hasPlatforms
            ? isAr
              ? 'مقارنة المنصات'
              : 'Per-Platform Comparison'
            : isAr
              ? 'تفصيل الحسابات'
              : 'Per-Account Breakdown',
      subtitle: isAr ? 'تحليل توزيع القنوات' : 'Channel Attribution',
      content: (
        <div className="space-y-6">
          {hasPlatforms && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
                {isAr ? 'مقارنة حسب المنصة' : 'Per-Platform Comparison'}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#1D61E7] text-white text-[10px] uppercase tracking-wider">
                      <th className="py-2 px-3 font-semibold text-start">{isAr ? 'المنصة' : 'Platform'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'الحسابات' : 'Accounts'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'المتابعون' : 'Followers'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'المشاهدات' : 'Views'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'الوصول' : 'Reach'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'التفاعل' : 'Interactions'}</th>
                      <th className="py-2 px-3 font-semibold text-end">ER %</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'الحصة %' : 'Share %'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {preview.platformBreakdown!.map((p, idx) => (
                      <tr key={`${String(p.platform)}-${idx}`} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                        <td className="py-2.5 px-3 font-semibold text-[#0F172A]">
                          {formatPlatformLabel(String(p.platform))}
                        </td>
                        <td className="py-2.5 px-3 text-end">{Number(p.account_count || 0).toLocaleString(localeStr)}</td>
                        <td className="py-2.5 px-3 text-end">{Number(p.followers_count || 0).toLocaleString(localeStr)}</td>
                        <td className="py-2.5 px-3 text-end">{Number(p.views || 0).toLocaleString(localeStr)}</td>
                        <td className="py-2.5 px-3 text-end">{Number(p.reach || 0).toLocaleString(localeStr)}</td>
                        <td className="py-2.5 px-3 text-end">
                          {Number(p.total_interactions || 0).toLocaleString(localeStr)}
                        </td>
                        <td className="py-2.5 px-3 text-end font-semibold text-[#1D61E7]">
                          {String(p.engagement_rate ?? 0)}%
                        </td>
                        <td className="py-2.5 px-3 text-end">{String(p.share_of_views_pct ?? 0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {hasAccounts && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
                {isAr ? 'تفصيل الحسابات المربوطة' : 'Per-Account Breakdown'}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#0F172A] text-white text-[10px] uppercase tracking-wider">
                      <th className="py-2 px-3 font-semibold text-start">
                        {isAr ? 'الحساب / الصفحة' : 'Account Handle / Name'}
                      </th>
                      <th className="py-2 px-3 font-semibold text-start">{isAr ? 'المنصة' : 'Platform'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'المتابعون' : 'Followers'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'صافي النمو' : 'Net Growth'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'المشاهدات' : 'Views'}</th>
                      <th className="py-2 px-3 font-semibold text-end">{isAr ? 'التفاعل' : 'Interactions'}</th>
                      <th className="py-2 px-3 font-semibold text-end">ER %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {preview.accountBreakdown!.map((a, idx) => {
                      const net = Number(a.net_follower_change || 0);
                      return (
                        <tr
                          key={`${String(a.outstand_account_id || a.account_name)}-${idx}`}
                          className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}
                        >
                          <td className="py-2.5 px-3 font-semibold text-[#0F172A]">
                            <bdi dir="ltr">{String(a.account_name)}</bdi>
                          </td>
                          <td className="py-2.5 px-3 text-[#64748B]">{formatPlatformLabel(String(a.platform))}</td>
                          <td className="py-2.5 px-3 text-end">
                            {Number(a.followers_count || 0).toLocaleString(localeStr)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-end font-semibold ${
                              net > 0 ? 'text-[#15803D]' : net < 0 ? 'text-[#BE123C]' : 'text-[#64748B]'
                            }`}
                          >
                            <bdi dir="ltr">
                              {net > 0 ? `+${net.toLocaleString(localeStr)}` : net.toLocaleString(localeStr)}
                            </bdi>
                          </td>
                          <td className="py-2.5 px-3 text-end">{Number(a.views || 0).toLocaleString(localeStr)}</td>
                          <td className="py-2.5 px-3 text-end">
                            {Number(a.total_interactions || 0).toLocaleString(localeStr)}
                          </td>
                          <td className="py-2.5 px-3 text-end font-semibold">{String(a.engagement_rate ?? 0)}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ),
    });
  }

  // 4. Month-to-Month Historical Progress
  if (preview.sections.monthlyProgress && preview.monthlyProgress && preview.monthlyProgress.combined.length > 0) {
    const momRows = preview.monthlyProgress.combined;
    sectionBlocks.push({
      key: 'monthlyProgress',
      title: isAr
        ? `تطور الأداء شهر بشهر (${preview.monthlyProgress.months} أشهر)`
        : `Month-to-Month Historical Progress (${preview.monthlyProgress.months}M)`,
      subtitle: isAr
        ? `مسار ${preview.monthlyProgress.months} أشهر`
        : `${preview.monthlyProgress.months}-Month Trajectory`,
      content: (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 overflow-x-auto">
            <table className="w-full text-start border-collapse text-[11px] tabular-nums">
              <thead>
                <tr className="bg-[#1D61E7] text-white text-[10px] uppercase tracking-wider">
                  <th className="py-2 px-2.5 font-semibold text-start">{isAr ? 'الشهر' : 'Month'}</th>
                  <th className="py-2 px-2.5 font-semibold text-end">{isAr ? 'المتابعون' : 'Followers'}</th>
                  <th className="py-2 px-2.5 font-semibold text-end">{isAr ? 'المشاهدات' : 'Views'}</th>
                  <th className="py-2 px-2.5 font-semibold text-end">{isAr ? 'الوصول' : 'Reach'}</th>
                  <th className="py-2 px-2.5 font-semibold text-end">{isAr ? 'التفاعل' : 'Interactions'}</th>
                  <th className="py-2 px-2.5 font-semibold text-end">ER %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {momRows.map((m, idx) => {
                  const isLast = idx === momRows.length - 1;
                  return (
                    <tr
                      key={String(m.month_key)}
                      className={`${idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'} ${isLast ? 'font-bold' : ''}`}
                    >
                      <td className={`py-2 px-2.5 whitespace-nowrap ${isLast ? 'text-[#1D61E7]' : 'font-medium text-[#0F172A]'}`}>
                        {formatMonthCell(m.month_key, isAr)}
                      </td>
                      <td className="py-2 px-2.5 text-end">
                        {Number(m.followers_count || 0).toLocaleString(localeStr)}
                      </td>
                      <td className="py-2 px-2.5 text-end">{Number(m.views || 0).toLocaleString(localeStr)}</td>
                      <td className="py-2 px-2.5 text-end">{Number(m.reach || 0).toLocaleString(localeStr)}</td>
                      <td className="py-2 px-2.5 text-end">
                        {Number(m.total_interactions || 0).toLocaleString(localeStr)}
                      </td>
                      <td className={`py-2 px-2.5 text-end ${isLast ? 'text-[#1D61E7]' : ''}`}>
                        {String(m.engagement_rate ?? 0)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-5">
            <MonthlyProgressSvgChart rows={momRows} isAr={isAr} />
          </div>
        </div>
      ),
    });
  }

  // 5. Content Format Performance & Top Performing Posts
  const hasFormats = Boolean(
    preview.sections.formatPerformance && preview.formatPerformance && preview.formatPerformance.length > 0
  );
  const hasTopPosts = Boolean(preview.sections.topPosts && preview.topPosts && preview.topPosts.length > 0);
  if (hasFormats || hasTopPosts) {
    sectionBlocks.push({
      key: 'formatsAndTopPosts',
      title:
        hasFormats && hasTopPosts
          ? isAr
            ? 'أداء أنواع المحتوى وأفضل المنشورات'
            : 'Content Format Performance & Top Performing Posts'
          : hasFormats
            ? isAr
              ? 'أداء أنواع المحتوى'
              : 'Content Format Performance'
            : isAr
              ? 'أفضل المنشورات والريلز أداءً'
              : 'Top Performing Posts & Reels',
      subtitle: isAr ? 'تفاعل المحتوى والإبداع' : 'Creative Resonance',
      content: (
        <div className="space-y-6">
          {hasFormats && (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#1D61E7] text-white text-[10px] uppercase tracking-wider">
                    <th className="py-2 px-3 font-semibold text-start">{isAr ? 'النوع' : 'Format'}</th>
                    <th className="py-2 px-3 font-semibold text-end">{isAr ? 'العدد' : 'Count'}</th>
                    <th className="py-2 px-3 font-semibold text-end">{isAr ? 'متوسط المشاهدات' : 'Avg Views'}</th>
                    <th className="py-2 px-3 font-semibold text-end">{isAr ? 'متوسط الوصول' : 'Avg Reach'}</th>
                    <th className="py-2 px-3 font-semibold text-end">{isAr ? 'التفاعل' : 'Interactions'}</th>
                    <th className="py-2 px-3 font-semibold text-end">ER %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {preview.formatPerformance!.map((f, idx) => (
                    <tr
                      key={`${String(f.post_type)}-${idx}`}
                      className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}
                    >
                      <td className="py-2.5 px-3 font-semibold capitalize text-[#0F172A]">
                        {String(f.post_type)}
                      </td>
                      <td className="py-2.5 px-3 text-end">{Number(f.count || 0).toLocaleString(localeStr)}</td>
                      <td className="py-2.5 px-3 text-end">{Number(f.avg_views || 0).toLocaleString(localeStr)}</td>
                      <td className="py-2.5 px-3 text-end">{Number(f.avg_reach || 0).toLocaleString(localeStr)}</td>
                      <td className="py-2.5 px-3 text-end">
                        {Number(f.total_interactions || 0).toLocaleString(localeStr)}
                      </td>
                      <td className="py-2.5 px-3 text-end font-semibold text-[#1D61E7]">
                        {String(f.avg_engagement_rate ?? 0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasTopPosts && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
                {isAr
                  ? `أفضل المنشورات (#1 – #${preview.topPosts!.length})`
                  : `Top Performing Posts (#1 – #${preview.topPosts!.length})`}
              </div>
              <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
                {preview.topPosts!.map((p, idx) => {
                  const plat = String(p.platform || '').toLowerCase();
                  const isIg = plat === 'instagram';
                  const url = resolvePostUrl(p);
                  const caption = String(p.caption || (isAr ? '(بدون وصف)' : '(No caption)')).trim();
                  return (
                    <div
                      key={`${String(p.id || p.post_id)}-${idx}`}
                      className={`py-2.5 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                        idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-[11px] font-bold text-[#1D61E7] w-5 shrink-0 pt-0.5 sm:pt-0">#{idx + 1}</span>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                            isIg ? 'bg-[#FFD200] text-[#0F172A]' : 'bg-[#E2E8F0] text-[#0F172A]'
                          }`}
                        >
                          {formatPlatformLabel(plat)}
                        </span>
                        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                          {url ? (
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate font-medium text-[#0F172A] hover:text-[#1D61E7] hover:underline"
                            >
                              &ldquo;{caption}&rdquo;
                            </a>
                          ) : (
                            <span className="truncate font-medium text-[#0F172A]">&ldquo;{caption}&rdquo;</span>
                          )}
                          {url && (
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate text-[10px] text-[#1D61E7] underline"
                            >
                              <bdi dir="ltr">{url}</bdi>
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 tabular-nums text-[11px] ps-7 sm:ps-0">
                        <span>
                          <strong className="text-[#0F172A]">
                            {Number(p.views_count || p.total_plays || 0).toLocaleString(localeStr)}
                          </strong>{' '}
                          <span className="text-[#64748B]">{isAr ? 'مشاهدة' : 'views'}</span>
                        </span>
                        <span>
                          <strong className="text-[#0F172A]">
                            {Number(p.total_interactions || 0).toLocaleString(localeStr)}
                          </strong>{' '}
                          <span className="text-[#64748B]">{isAr ? 'تفاعل' : 'eng.'}</span>
                        </span>
                        <span className="font-bold text-[#1D61E7]">{String(p.computed_engagement_rate || 0)}%</span>
                        {url && (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#1D61E7] font-semibold hover:underline"
                          >
                            {isAr ? 'عرض المنشور ↗' : 'View Post ↗'}
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ),
    });
  }

  // 6. Audience Demographics (4-column flat hairline layout, zero cards)
  if (preview.sections.demographics && preview.demographics && preview.demographics.length > 0) {
    sectionBlocks.push({
      key: 'demographics',
      title: isAr ? 'التركيبة الديموغرافية للجمهور' : 'Audience Demographics',
      subtitle: isAr ? 'توزيع المتابعين' : 'Follower Composition',
      content: (
        <div className="space-y-6">
          {preview.demographics.map((acc, aIdx) => (
            <div key={acc.accountId} className={aIdx > 0 ? 'pt-5 border-t border-[#E2E8F0]' : ''}>
              {preview.demographics!.length > 1 && (
                <div className="text-[11px] font-bold text-[#0F172A] mb-3">
                  {acc.accountName}{' '}
                  <span className="text-[#64748B] font-medium">· {formatPlatformLabel(acc.platform)}</span>
                </div>
              )}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-0 lg:divide-x lg:divide-[#E2E8F0] rtl:lg:divide-x-reverse tabular-nums">
                {acc.breakdowns.map((b) => {
                  const totalSum = b.items.reduce((s, x) => s + Number(x.value || 0), 0);
                  return (
                    <div key={`${acc.accountId}-${b.breakdown}`} className="lg:px-4 first:lg:ps-0 last:lg:pe-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D61E7] mb-2.5">
                        {formatDemoTitle(b.breakdown, isAr)}
                      </div>
                      <div className="space-y-2.5 text-[11px]">
                        {b.items.map((it, itIdx) => {
                          const computedPct =
                            it.percentage != null
                              ? Math.round(it.percentage * 10) / 10
                              : totalSum > 0
                                ? Math.round((Number(it.value || 0) / totalSum) * 1000) / 10
                                : 0;
                          const barW = Math.min(100, Math.max(2, computedPct));
                          const isSecondGender = b.breakdown.toLowerCase() === 'gender' && itIdx === 1;
                          return (
                            <div key={`${acc.accountId}-${b.breakdown}-${itIdx}`}>
                              <div className="flex justify-between gap-2 mb-1">
                                <span className="truncate text-[#0F172A]">{it.label}</span>
                                <span className="font-bold text-[#0F172A] shrink-0">
                                  {it.percentage != null ? `${computedPct}%` : it.value.toLocaleString(localeStr)}
                                </span>
                              </div>
                              <div className="w-full bg-[#E2E8F0] h-1.5 overflow-hidden">
                                <div
                                  className={`${isSecondGender ? 'bg-[#0F172A]' : 'bg-[#1D61E7]'} h-1.5`}
                                  style={{ width: `${barW}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ),
    });
  }

  // 7. Unified Inbox Summary & Custom Manual KPIs (flat hairline strips)
  const hasInbox = Boolean(preview.sections.inboxSummary && preview.inboxSummary);
  const hasManual = Boolean(preview.sections.manualMetrics && preview.manualMetrics && preview.manualMetrics.length > 0);
  if (hasInbox || hasManual) {
    sectionBlocks.push({
      key: 'inboxAndManual',
      title:
        hasInbox && hasManual
          ? isAr
            ? 'صندوق الرسائل والمؤشرات المخصصة'
            : 'Unified Inbox Summary & Custom KPIs'
          : hasInbox
            ? isAr
              ? 'ملخص الرسائل والتعليقات'
              : 'Unified Inbox Summary'
            : isAr
              ? 'مؤشرات إضافية مخصصة'
              : 'Custom Paid Media & Manual KPIs',
      subtitle: isAr ? 'التواصل والأداء المدفوع' : 'Community & Performance Marketing',
      content: (
        <div>
          {hasInbox && preview.inboxSummary && (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D61E7] mb-2.5">
                {isAr ? 'ملخص صندوق الرسائل والتعليقات' : 'Unified Inbox Summary'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 sm:gap-0 sm:divide-x sm:divide-[#E2E8F0] rtl:sm:divide-x-reverse tabular-nums">
                <div className="sm:pe-3.5">
                  <div className="text-[11px] text-[#64748B] mb-1">
                    {isAr ? 'محادثات الرسائل' : 'DM Conversations'}
                  </div>
                  <div className="text-lg font-bold text-[#0F172A]">
                    {preview.inboxSummary.dm_conversations_total.toLocaleString(localeStr)}
                  </div>
                </div>
                <div className="sm:px-3.5">
                  <div className="text-[11px] text-[#64748B] mb-1">{isAr ? 'غير مقروءة' : 'Unread'}</div>
                  <div className="text-lg font-bold text-[#0F172A]">
                    {preview.inboxSummary.dm_unread_conversations.toLocaleString(localeStr)}
                  </div>
                </div>
                <div className="sm:px-3.5">
                  <div className="text-[11px] text-[#64748B] mb-1">{isAr ? 'الرسائل الواردة' : 'Inbound DMs'}</div>
                  <div className="text-lg font-bold text-[#0F172A]">
                    {preview.inboxSummary.inbound_messages_count.toLocaleString(localeStr)}
                  </div>
                </div>
                <div className="sm:px-3.5">
                  <div className="text-[11px] text-[#64748B] mb-1">{isAr ? 'ردود الفريق' : 'Team Replies'}</div>
                  <div className="text-lg font-bold text-[#15803D]">
                    {preview.inboxSummary.outbound_replies_count.toLocaleString(localeStr)}
                  </div>
                </div>
                <div className="sm:ps-3.5">
                  <div className="text-[11px] text-[#64748B] mb-1">{isAr ? 'التعليقات' : 'Comments'}</div>
                  <div className="text-lg font-bold text-[#0F172A]">
                    {preview.inboxSummary.comments_total.toLocaleString(localeStr)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {hasManual && preview.manualMetrics && (
            <div className={hasInbox ? 'mt-5 pt-5 border-t border-[#E2E8F0]' : ''}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D61E7] mb-2.5">
                {isAr ? 'مؤشرات إضافية مخصصة' : 'Custom Metrics & Paid Media KPIs'}
              </div>
              {chunkArray(preview.manualMetrics, 4).map((rowChunk, rIdx) => (
                <div
                  key={`manual-r-${rIdx}`}
                  className={`grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-0 sm:divide-x sm:divide-[#E2E8F0] rtl:sm:divide-x-reverse tabular-nums ${
                    rIdx > 0 ? 'mt-4 pt-4 border-t border-[#F1F5F9]' : ''
                  }`}
                >
                  {rowChunk.map((m, idx) => {
                    const lower = m.label.toLowerCase();
                    const colorCls = lower.includes('roas')
                      ? 'text-[#1D61E7]'
                      : lower.includes('lead') || lower.includes('revenue') || lower.includes('sales')
                        ? 'text-[#15803D]'
                        : 'text-[#0F172A]';
                    return (
                      <div key={`${m.label}-${idx}`} className="sm:px-3.5 first:sm:ps-0 last:sm:pe-0">
                        <div className="text-[11px] text-[#64748B] mb-1">{m.label}</div>
                        <div className={`text-lg font-bold ${colorCls}`}>{m.value}</div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      ),
    });
  }

  // 8. Executive Summary & Notes (open prose with yellow accent border, zero cards)
  if (preview.sections.notes && preview.notes) {
    sectionBlocks.push({
      key: 'notes',
      title: isAr ? 'الملخص التنفيذي والملاحظات' : 'Executive Summary & Strategic Notes',
      subtitle: preview.periodLabel,
      content: (
        <p className="text-xs sm:text-[13px] text-[#334155] whitespace-pre-wrap leading-relaxed ps-3.5 border-s-2 border-[#FFD200]">
          {preview.notes}
        </p>
      ),
    });
  }

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="bg-white text-[#0F172A] border border-[#E2E8F0] shadow-xs px-6 sm:px-9 py-7 sm:py-8 antialiased"
    >
      {/* REPORT HEADER — Option 1 Open White Editorial Masthead */}
      <header className="pb-6 border-b border-[#E2E8F0]">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Sawaqly Marketing Agency"
              className="size-8 sm:size-9 object-contain shrink-0"
            />
            <span className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#0F172A]">
              SAWAQLY <span className="text-[#1D61E7] mx-1">·</span>{' '}
              {isAr ? 'وكالة التسويق' : 'Marketing Agency'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-end">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                {isAr ? 'حساب العميل' : 'Client Account'}
              </span>
              <span className="text-xs sm:text-sm font-bold text-[#0F172A]">
                {preview.client.name}
                {preview.client.company ? ` — ${preview.client.company}` : ''}
              </span>
            </div>
            {showLogo && preview.client.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview.client.logo_url}
                alt={preview.client.name}
                className="size-8 rounded-full object-cover border border-[#E2E8F0] shrink-0"
              />
            )}
          </div>
        </div>

        <div className="mb-4">
          <div className="w-12 h-1 bg-[#FFD200] mb-2.5" />
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F172A]">
              {preview.title}
            </h2>
            {loadingPreview && <Loader2 className="size-4 animate-spin text-[#1D61E7] shrink-0" />}
          </div>
        </div>

        <div className="pt-3.5 border-t border-[#E2E8F0] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#64748B]">
          <div>
            <span className="font-semibold text-[#0F172A]">{isAr ? 'الفترة:' : 'Period:'}</span>{' '}
            {preview.periodLabel}
          </div>
          {preview.preparedBy && (
            <>
              <span className="text-[#E2E8F0]">|</span>
              <div>
                <span className="font-semibold text-[#0F172A]">{isAr ? 'إعداد:' : 'Prepared by:'}</span>{' '}
                {preview.preparedBy}
              </div>
            </>
          )}
          <span className="text-[#E2E8F0]">|</span>
          <div>
            <span className="font-semibold text-[#0F172A]">{isAr ? 'اللغة:' : 'Language:'}</span>{' '}
            {preview.lang.toUpperCase()}
          </div>
          {channelSummary && (
            <>
              <span className="text-[#E2E8F0]">|</span>
              <div className="truncate max-w-full">
                <span className="font-semibold text-[#0F172A]">{isAr ? 'القنوات:' : 'Channels:'}</span>{' '}
                <bdi dir="ltr">{channelSummary}</bdi>
              </div>
            </>
          )}
        </div>
      </header>

      {/* BODY SECTIONS (No Nested Cards) */}
      <div>
        {sectionBlocks.map((sec, idx) => {
          const isEven = idx % 2 === 0;
          const isLast = idx === sectionBlocks.length - 1;
          return (
            <section
              key={sec.key}
              className={`py-6 ${isLast ? 'pb-4' : 'border-b border-[#E2E8F0]'}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3
                  className={`text-xs font-bold uppercase tracking-wider text-[#0F172A] border-s-2 ps-2.5 ${
                    isEven ? 'border-[#1D61E7]' : 'border-[#FFD200]'
                  }`}
                >
                  {padTwo(idx + 1)}. {sec.title}
                </h3>
                {sec.subtitle && <span className="text-[11px] text-[#64748B]">{sec.subtitle}</span>}
              </div>
              {sec.content}
            </section>
          );
        })}

        {!hasAnySelection && (
          <div className="py-12 text-center text-xs text-[#64748B]">{emptySelectionMessage}</div>
        )}
      </div>

      {/* DOCUMENT FOOTER */}
      <footer className="mt-4 pt-3.5 border-t border-[#E2E8F0] flex flex-wrap justify-between items-center gap-2 text-[10px] text-[#64748B]">
        <div>
          Sawaqly CRM · {isAr ? 'تاريخ التصدير:' : 'Generated:'} {preview.generatedAtLabel}
        </div>
        <div className="text-end">
          {isAr
            ? `سوقلي للتسويق الرقمي — تقرير أداء العميل | ${preview.client.name}`
            : `Sawaqly Marketing Agency — Client Performance Report | ${preview.client.name}`}
        </div>
      </footer>
    </div>
  );
}
