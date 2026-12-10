import puppeteer from 'puppeteer-core';
import { getChromeExecutablePath } from '../chromeLocator';
import type { AssembledCustomReport } from './customReportAssembler';
import { PdfChromeUnavailableError } from './pdfExporter';
import type { FetchedImageAsset } from './reportData';
import { resolvePostPermalink } from '../socialAnalyticsHelpers';
import { SAWAQLY_LOGO_DATA_URI } from './sawaqlyLogo';

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(val: unknown, lang: 'en' | 'ar' = 'en'): string {
  const n = Number(val || 0);
  if (Number.isNaN(n)) return '0';
  return n.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
}

function fmtSignedNum(val: unknown, lang: 'en' | 'ar' = 'en'): string {
  const n = Number(val || 0);
  if (Number.isNaN(n)) return '0';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}`;
}

/** Handles both live Buffers and JSON-deserialized saved snapshots (`{ type: 'Buffer', data: number[] }`). */
function toDataUri(asset?: FetchedImageAsset | null): string | null {
  if (!asset || !asset.mimeType || !asset.buffer) return null;
  const rawBuf: unknown = asset.buffer;
  let b64: string | null = null;
  if (Buffer.isBuffer(rawBuf)) {
    b64 = rawBuf.toString('base64');
  } else if (
    typeof rawBuf === 'object' &&
    rawBuf !== null &&
    Array.isArray((rawBuf as { data?: unknown }).data)
  ) {
    b64 = Buffer.from((rawBuf as { data: number[] }).data).toString('base64');
  } else if (typeof rawBuf === 'string') {
    b64 = rawBuf;
  }
  return b64 ? `data:${asset.mimeType};base64,${b64}` : null;
}

function padTwo(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatMonthCell(rawKey: unknown, lang: 'en' | 'ar'): string {
  const s = String(rawKey ?? '');
  if (/^\d{4}-\d{2}$/.test(s)) {
    const dt = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, 1));
    return dt.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return s;
}

function formatPlatformLabel(platform: string): string {
  const key = platform.toLowerCase();
  const map: Record<string, string> = {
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
  return map[key] || platform;
}

function formatDemoBreakdownTitle(key: string, isAr: boolean): string {
  const k = key.toLowerCase();
  if (k === 'country') return isAr ? 'الدول' : 'Countries';
  if (k === 'city') return isAr ? 'المدن' : 'Cities';
  if (k === 'age') return isAr ? 'الفئات العمرية' : 'Age Brackets';
  if (k === 'gender') return isAr ? 'النوع' : 'Gender';
  return key;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function renderMonthlyChartSvg(
  rows: Array<Record<string, any>>,
  isAr: boolean
): string {
  if (!rows || rows.length === 0) return '';
  const width = 360;
  const height = 180;
  const padX = 28;
  const plotLeft = padX;
  const plotRight = width - 15;
  const plotWidth = plotRight - plotLeft;
  const baselineY = 140;
  const topY = 20;
  const maxBarH = baselineY - topY;

  const maxViews = Math.max(...rows.map((r) => Number(r.views || 0)), 1);
  const maxEr = Math.max(...rows.map((r) => Number(r.engagement_rate || 0)), 1);

  const count = rows.length;
  const slotW = plotWidth / Math.max(count, 1);
  const barW = Math.min(28, Math.max(12, Math.floor(slotW * 0.48)));

  const points: Array<{ x: number; y: number; er: number; views: number; label: string; isLast: boolean }> = rows.map(
    (r, idx) => {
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
        er,
        views,
        label,
        isLast: idx === count - 1,
      };
    }
  );

  const barsHtml = points
    .map((pt, idx) => {
      const h = pt.views > 0 ? Math.max(4, Math.round((pt.views / maxViews) * (maxBarH - 4))) : 0;
      const y = baselineY - h;
      const opacity = count <= 1 ? 1 : 0.24 + (idx / (count - 1)) * 0.76;
      const x = Math.round((pt.x - barW / 2) * 10) / 10;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="#1D61E7" opacity="${
        pt.isLast ? '1' : opacity.toFixed(2)
      }" />`;
    })
    .join('');

  const polylineHtml =
    points.length > 1
      ? `<polyline fill="none" stroke="#FFD200" stroke-width="2.5" points="${points
          .map((p) => `${p.x},${p.y}`)
          .join(' ')}" />`
      : '';

  const nodesHtml = points
    .map(
      (pt) =>
        `<circle cx="${pt.x}" cy="${pt.y}" r="${pt.isLast ? '4' : '3.2'}" fill="${
          pt.isLast ? '#1D61E7' : '#0F172A'
        }" stroke="#FFD200" stroke-width="${pt.isLast ? '2' : '1.5'}" />`
    )
    .join('');

  const labelsHtml = points
    .map(
      (pt) =>
        `<text x="${pt.x}" y="158" text-anchor="middle" font-size="10" fill="${
          pt.isLast ? '#0F172A' : '#64748B'
        }" font-weight="${pt.isLast ? '700' : '500'}">${esc(pt.label)}</text>`
    )
    .join('');

  return `
    <div class="chart-wrap">
      <div class="chart-title">${isAr ? 'اتجاه المشاهدات ومعدل التفاعل' : 'Views &amp; Engagement Rate Trend'}</div>
      <svg aria-label="Monthly Progress Chart" class="trend-svg" viewBox="0 0 ${width} ${height}">
        <line x1="20" x2="${plotRight}" y1="20" y2="20" stroke="#E2E8F0" stroke-width="1" />
        <line x1="20" x2="${plotRight}" y1="60" y2="60" stroke="#E2E8F0" stroke-width="1" />
        <line x1="20" x2="${plotRight}" y1="100" y2="100" stroke="#E2E8F0" stroke-width="1" />
        <line x1="20" x2="${plotRight}" y1="140" y2="140" stroke="#E2E8F0" stroke-width="1" />
        ${barsHtml}
        ${polylineHtml}
        ${nodesHtml}
        ${labelsHtml}
      </svg>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-bar"></span> ${isAr ? 'إجمالي المشاهدات' : 'Total Views'}</span>
        <span class="legend-item"><span class="legend-line"></span> ${isAr ? 'معدل التفاعل %' : 'Engagement Rate %'}</span>
      </div>
    </div>`;
}

export function renderCustomReportHtml(report: AssembledCustomReport): string {
  const isAr = report.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const showClientLogo = report.config?.showLogo !== false;
  const clientLogoSrc = showClientLogo ? toDataUri(report.logoAsset) : null;

  const channelSummary = (report.connectedAccounts || [])
    .slice(0, 6)
    .map((acc) => {
      const handle = acc.username ? `@${String(acc.username).replace(/^@/, '')}` : acc.account_name;
      return `${formatPlatformLabel(acc.platform)} ${handle}`;
    })
    .join(', ');

  const sectionBlocks: Array<{ title: string; subtitle?: string; bodyHtml: string }> = [];

  // 1. Selected Outstand KPIs (flat 4-column hairline bands, no cards)
  if (report.sections.selectedMetrics && report.selectedMetricGroups.length > 0) {
    const groupsHtml = report.selectedMetricGroups
      .map((grp, gIdx) => {
        const rows = chunkArray(grp.items, 4);
        const rowsHtml = rows
          .map(
            (chunk, rIdx) => `
          <div class="kpi-strip${rIdx > 0 ? ' kpi-strip-cont' : ''}">
            ${chunk
              .map((it) => {
                const raw = Number(it.rawValue ?? 0);
                const valClass =
                  it.id === 'engagement_rate' || it.id === 'avg_post_engagement_rate'
                    ? 'kpi-val kpi-val-blue'
                    : it.id === 'followers_lost' && raw > 0
                      ? 'kpi-val kpi-val-red'
                      : (it.id.includes('_pct_delta') || it.id === 'net_follower_change' || it.id === 'followers_gained') &&
                          raw > 0
                        ? 'kpi-val kpi-val-green'
                        : it.id.includes('_pct_delta') || it.id === 'net_follower_change'
                          ? raw < 0
                            ? 'kpi-val kpi-val-red'
                            : 'kpi-val'
                          : 'kpi-val';
                return `
              <div class="kpi-cell">
                <div class="kpi-label">${esc(it.label)}${
                  it.platformHint ? ` <span class="hint">${esc(it.platformHint)}</span>` : ''
                }</div>
                <div class="${valClass}"><bdi dir="ltr">${esc(it.formattedValue)}</bdi></div>
              </div>`;
              })
              .join('')}
          </div>`
          )
          .join('');
        return `
        <div class="group-block${gIdx > 0 ? ' group-divider' : ''}">
          <div class="subcat-title">${esc(grp.categoryLabel)}</div>
          ${rowsHtml}
        </div>`;
      })
      .join('');

    sectionBlocks.push({
      title: isAr ? 'ملخص مؤشرات الأداء المختارة' : 'Executive KPI Summary',
      subtitle: isAr ? 'الأداء الموحد عبر القنوات' : 'Consolidated Cross-Channel Performance',
      bodyHtml: groupsHtml,
    });
  }

  // 2. CRM Deliverables vs Target
  if (report.sections.deliverables && report.deliverables) {
    const delRows = report.deliverables.rows
      .map((d, idx) => {
        const pctWidth = d.completionPct !== null ? Math.min(100, Math.max(0, d.completionPct)) : 0;
        const varClass = d.variance > 0 ? 'val-green' : d.variance < 0 ? 'val-red' : 'val-muted';
        const pctClass = d.completionPct !== null && d.completionPct >= 100 ? 'val-green bold' : 'bold';
        return `
      <tr class="${idx % 2 === 1 ? 'row-alt' : ''}">
        <td class="bold">${esc(d.label)}</td>
        <td class="num">${fmtNum(d.published, report.lang)} / ${fmtNum(d.target, report.lang)}</td>
        <td class="num ${varClass}"><bdi dir="ltr">${d.variance > 0 ? `+${d.variance}` : d.variance}</bdi></td>
        <td class="num ${pctClass}">${d.completionPct !== null ? `${d.completionPct}%` : '—'}</td>
        <td class="prog-col">
          <div class="prog-track"><div class="prog-fill" style="width:${pctWidth}%"></div></div>
        </td>
      </tr>`;
      })
      .join('');

    const totVar = report.deliverables.publishedTotal - report.deliverables.targetTotal;
    const totPct = report.deliverables.completionPct;
    const totPctWidth = totPct !== null ? Math.min(100, Math.max(0, totPct)) : 0;

    sectionBlocks.push({
      title: isAr ? 'التسليمات الشهرية مقابل المستهدف' : 'CRM Deliverables vs Monthly Targets',
      subtitle:
        totPct !== null
          ? isAr
            ? `نسبة إنجاز النطاق الكلي ${totPct}%`
            : `${totPct}% Overall Scope Fulfillment`
          : undefined,
      bodyHtml: `
        <table>
          <thead>
            <tr>
              <th class="col-start">${isAr ? 'نوع التسليم' : 'Deliverable Type'}</th>
              <th class="num">${isAr ? 'المنفذ / المستهدف' : 'Delivered / Target'}</th>
              <th class="num">${isAr ? 'الفرق' : 'Variance'}</th>
              <th class="num">${isAr ? 'الإنجاز %' : 'Completion %'}</th>
              <th class="prog-col col-start">${isAr ? 'التقدم' : 'Progress'}</th>
            </tr>
          </thead>
          <tbody>
            ${delRows}
            <tr class="total-row">
              <td>${isAr ? 'الإجمالي' : 'Total'}</td>
              <td class="num">${fmtNum(report.deliverables.publishedTotal, report.lang)} / ${fmtNum(report.deliverables.targetTotal, report.lang)}</td>
              <td class="num ${totVar > 0 ? 'val-green' : totVar < 0 ? 'val-red' : 'val-muted'}"><bdi dir="ltr">${totVar > 0 ? `+${totVar}` : totVar}</bdi></td>
              <td class="num val-blue">${totPct !== null ? `${totPct}%` : '—'}</td>
              <td class="prog-col">
                <div class="prog-track"><div class="prog-fill" style="width:${totPctWidth}%"></div></div>
              </td>
            </tr>
          </tbody>
        </table>`,
    });
  }

  // 3. Per-Platform Comparison + Account Breakdown (can appear together or individually)
  const hasPlatforms = Boolean(
    report.sections.platformBreakdown && report.platformBreakdown && report.platformBreakdown.length > 0
  );
  const hasAccounts = Boolean(
    report.sections.accountBreakdown && report.accountBreakdown && report.accountBreakdown.length > 0
  );
  if (hasPlatforms || hasAccounts) {
    const parts: string[] = [];
    if (hasPlatforms) {
      parts.push(`
        <div class="subtable-label">${isAr ? 'مقارنة حسب المنصة' : 'Per-Platform Comparison'}</div>
        <table class="${hasAccounts ? 'mb-space' : ''}">
          <thead>
            <tr>
              <th class="col-start">${isAr ? 'المنصة' : 'Platform'}</th>
              <th class="num">${isAr ? 'الحسابات' : 'Accounts'}</th>
              <th class="num">${isAr ? 'المتابعون' : 'Followers'}</th>
              <th class="num">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="num">${isAr ? 'الوصول' : 'Reach'}</th>
              <th class="num">${isAr ? 'التفاعل' : 'Interactions'}</th>
              <th class="num">${isAr ? 'معدل التفاعل' : 'ER %'}</th>
              <th class="num">${isAr ? 'الحصة %' : 'Share %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.platformBreakdown!
              .map(
                (p, idx) => `
              <tr class="${idx % 2 === 1 ? 'row-alt' : ''}">
                <td class="bold">${esc(formatPlatformLabel(String(p.platform)))}</td>
                <td class="num">${fmtNum(p.account_count, report.lang)}</td>
                <td class="num">${fmtNum(p.followers_count, report.lang)}</td>
                <td class="num">${fmtNum(p.views, report.lang)}</td>
                <td class="num">${fmtNum(p.reach, report.lang)}</td>
                <td class="num">${fmtNum(p.total_interactions, report.lang)}</td>
                <td class="num val-blue bold">${esc(p.engagement_rate ?? 0)}%</td>
                <td class="num">${esc(p.share_of_views_pct ?? 0)}%</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`);
    }
    if (hasAccounts) {
      parts.push(`
        <div class="subtable-label">${isAr ? 'تفصيل الحسابات المربوطة' : 'Per-Account Breakdown'}</div>
        <table>
          <thead>
            <tr class="thead-navy">
              <th class="col-start">${isAr ? 'الحساب / الصفحة' : 'Account Handle / Name'}</th>
              <th class="col-start">${isAr ? 'المنصة' : 'Platform'}</th>
              <th class="num">${isAr ? 'المتابعون' : 'Followers'}</th>
              <th class="num">${isAr ? 'صافي النمو' : 'Net Growth'}</th>
              <th class="num">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="num">${isAr ? 'التفاعل' : 'Interactions'}</th>
              <th class="num">${isAr ? 'معدل التفاعل' : 'ER %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.accountBreakdown!
              .map((a, idx) => {
                const net = Number(a.net_follower_change || 0);
                const netClass = net > 0 ? 'val-green bold' : net < 0 ? 'val-red bold' : 'val-muted';
                return `
              <tr class="${idx % 2 === 1 ? 'row-alt' : ''}">
                <td class="bold"><bdi dir="ltr">${esc(a.account_name)}</bdi></td>
                <td class="val-muted">${esc(formatPlatformLabel(String(a.platform)))}</td>
                <td class="num">${fmtNum(a.followers_count, report.lang)}</td>
                <td class="num ${netClass}"><bdi dir="ltr">${fmtSignedNum(net, report.lang)}</bdi></td>
                <td class="num">${fmtNum(a.views, report.lang)}</td>
                <td class="num">${fmtNum(a.total_interactions, report.lang)}</td>
                <td class="num bold">${esc(a.engagement_rate ?? 0)}%</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>`);
    }
    sectionBlocks.push({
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
      bodyHtml: parts.join(''),
    });
  }

  // 4. Month-to-Month Historical Progress (Table + Flat SVG Chart)
  if (report.sections.monthlyProgress && report.monthlyProgress && report.monthlyProgress.combined.length > 0) {
    const momRows = report.monthlyProgress.combined;
    const momRowsHtml = momRows
      .map((m, idx) => {
        const isLast = idx === momRows.length - 1;
        return `
      <tr class="${idx % 2 === 1 ? 'row-alt' : ''}${isLast ? ' bold' : ''}">
        <td class="nowrap ${isLast ? 'val-blue bold' : 'medium'}">${esc(formatMonthCell(m.month_key, report.lang))}</td>
        <td class="num">${fmtNum(m.followers_count, report.lang)}</td>
        <td class="num">${fmtNum(m.views, report.lang)}</td>
        <td class="num">${fmtNum(m.reach, report.lang)}</td>
        <td class="num">${fmtNum(m.total_interactions, report.lang)}</td>
        <td class="num ${isLast ? 'val-blue bold' : ''}">${esc(m.engagement_rate ?? 0)}%</td>
      </tr>`;
      })
      .join('');

    sectionBlocks.push({
      title: isAr
        ? `تطور الأداء شهر بشهر (${report.monthlyProgress.months} أشهر)`
        : `Month-to-Month Historical Progress (${report.monthlyProgress.months}M)`,
      subtitle: isAr ? `مسار ${report.monthlyProgress.months} أشهر` : `${report.monthlyProgress.months}-Month Trajectory`,
      bodyHtml: `
        <div class="mom-grid">
          <div class="mom-table-col">
            <table class="table-compact">
              <thead>
                <tr>
                  <th class="col-start">${isAr ? 'الشهر' : 'Month'}</th>
                  <th class="num">${isAr ? 'المتابعون' : 'Followers'}</th>
                  <th class="num">${isAr ? 'المشاهدات' : 'Views'}</th>
                  <th class="num">${isAr ? 'الوصول' : 'Reach'}</th>
                  <th class="num">${isAr ? 'التفاعل' : 'Interactions'}</th>
                  <th class="num">ER %</th>
                </tr>
              </thead>
              <tbody>
                ${momRowsHtml}
              </tbody>
            </table>
          </div>
          <div class="mom-chart-col">
            ${renderMonthlyChartSvg(momRows, isAr)}
          </div>
        </div>`,
    });
  }

  // 5. Content Format Performance + Top Performing Posts
  const hasFormats = Boolean(
    report.sections.formatPerformance && report.formatPerformance && report.formatPerformance.length > 0
  );
  const hasTopPosts = Boolean(report.sections.topPosts && report.topPosts && report.topPosts.length > 0);
  if (hasFormats || hasTopPosts) {
    const parts: string[] = [];
    if (hasFormats) {
      parts.push(`
        <table class="${hasTopPosts ? 'mb-space' : ''}">
          <thead>
            <tr>
              <th class="col-start">${isAr ? 'النوع' : 'Format'}</th>
              <th class="num">${isAr ? 'العدد' : 'Count'}</th>
              <th class="num">${isAr ? 'متوسط المشاهدات' : 'Avg Views'}</th>
              <th class="num">${isAr ? 'متوسط الوصول' : 'Avg Reach'}</th>
              <th class="num">${isAr ? 'إجمالي التفاعل' : 'Interactions'}</th>
              <th class="num">${isAr ? 'متوسط ER %' : 'ER %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.formatPerformance!
              .map(
                (f, idx) => `
              <tr class="${idx % 2 === 1 ? 'row-alt' : ''}">
                <td class="bold cap">${esc(f.post_type)}</td>
                <td class="num">${fmtNum(f.count, report.lang)}</td>
                <td class="num">${fmtNum(f.avg_views, report.lang)}</td>
                <td class="num">${fmtNum(f.avg_reach, report.lang)}</td>
                <td class="num">${fmtNum(f.total_interactions, report.lang)}</td>
                <td class="num val-blue bold">${esc(f.avg_engagement_rate ?? 0)}%</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`);
    }
    if (hasTopPosts) {
      const topRowsHtml = report.topPosts!
        .map((p, idx) => {
          const cap = String(p.caption || (isAr ? '(بدون وصف)' : '(No caption)')).replace(/\s+/g, ' ').trim();
          const trimmedCap = cap.length > 95 ? `${cap.slice(0, 95)}…` : cap;
          const platRaw = String(p.platform || '').toLowerCase();
          const isIg = platRaw === 'instagram';
          const url = resolvePostPermalink(p);
          const viewsVal = Number(p.views_count || p.total_plays || 0);
          const engVal = Number(p.total_interactions || 0);
          const captionHtml = url
            ? `<a class="post-caption post-caption-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">&ldquo;${esc(trimmedCap)}&rdquo;</a>`
            : `<span class="post-caption">&ldquo;${esc(trimmedCap)}&rdquo;</span>`;
          const directUrlHtml = url
            ? `<a class="post-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><bdi dir="ltr">${esc(url)}</bdi></a>`
            : '';
          return `
        <div class="post-row${idx % 2 === 1 ? ' row-alt' : ''}">
          <div class="post-main">
            <span class="post-rank">#${idx + 1}</span>
            <span class="plat-tag ${isIg ? 'plat-tag-yellow' : 'plat-tag-slate'}">${esc(formatPlatformLabel(platRaw))}</span>
            <div class="post-body">
              ${captionHtml}
              ${directUrlHtml}
            </div>
          </div>
          <div class="post-stats">
            <span><strong>${fmtNum(viewsVal, report.lang)}</strong> <span class="val-muted">${isAr ? 'مشاهدة' : 'views'}</span></span>
            <span><strong>${fmtNum(engVal, report.lang)}</strong> <span class="val-muted">${isAr ? 'تفاعل' : 'eng.'}</span></span>
            <span class="val-blue bold">${esc(p.computed_engagement_rate || 0)}%</span>
            ${
              url
                ? `<a class="post-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${
                    isAr ? 'عرض المنشور ↗' : 'View Post ↗'
                  }</a>`
                : ''
            }
          </div>
        </div>`;
        })
        .join('');
      parts.push(`
        <div class="subtable-label">${
          isAr ? `أفضل المنشورات (#1 – #${report.topPosts!.length})` : `Top Performing Posts (#1 – #${report.topPosts!.length})`
        }</div>
        <div class="posts-list">${topRowsHtml}</div>`);
    }
    sectionBlocks.push({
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
      bodyHtml: parts.join(''),
    });
  }

  // 6. Audience Demographics (4-col hairline bars, no boxes)
  if (report.sections.demographics && report.demographics && report.demographics.length > 0) {
    const accountsHtml = report.demographics
      .map((acc, aIdx) => {
        const colsHtml = acc.breakdowns
          .map((b) => {
            const totalSum = b.items.reduce((s, x) => s + Number(x.value || 0), 0);
            const itemsHtml = b.items
              .map((it, itIdx) => {
                const computedPct =
                  it.percentage != null
                    ? Math.round(it.percentage * 10) / 10
                    : totalSum > 0
                      ? Math.round((Number(it.value || 0) / totalSum) * 1000) / 10
                      : 0;
                const barWidth = Math.min(100, Math.max(2, computedPct));
                const isSecondGender = b.breakdown.toLowerCase() === 'gender' && itIdx === 1;
                return `
              <div class="demo-bar-item">
                <div class="demo-bar-top">
                  <span class="demo-lbl">${esc(it.label)}</span>
                  <span class="bold">${it.percentage != null ? `${computedPct}%` : fmtNum(it.value, report.lang)}</span>
                </div>
                <div class="prog-track">
                  <div class="${isSecondGender ? 'prog-fill-navy' : 'prog-fill'}" style="width:${barWidth}%"></div>
                </div>
              </div>`;
              })
              .join('');
            return `
            <div class="demo-col">
              <div class="subcat-title">${esc(formatDemoBreakdownTitle(b.breakdown, isAr))}</div>
              <div class="demo-bars-list">${itemsHtml}</div>
            </div>`;
          })
          .join('');
        return `
        <div class="group-block${aIdx > 0 ? ' group-divider' : ''}">
          ${
            report.demographics!.length > 1
              ? `<div class="demo-acct-header">${esc(acc.accountName)} <span class="val-muted">· ${esc(
                  formatPlatformLabel(acc.platform)
                )}</span></div>`
              : ''
          }
          <div class="demo-grid">
            ${colsHtml}
          </div>
        </div>`;
      })
      .join('');

    sectionBlocks.push({
      title: isAr ? 'التركيبة الديموغرافية للجمهور' : 'Audience Demographics',
      subtitle: isAr ? 'توزيع المتابعين' : 'Follower Composition',
      bodyHtml: accountsHtml,
    });
  }

  // 7. Unified Inbox Summary & Custom Paid Media KPIs (flat hairline strips)
  const hasInbox = Boolean(report.sections.inboxSummary && report.inboxSummary);
  const hasManual = Boolean(report.sections.manualMetrics && report.manualMetrics && report.manualMetrics.length > 0);
  if (hasInbox || hasManual) {
    const parts: string[] = [];
    if (hasInbox && report.inboxSummary) {
      const ib = report.inboxSummary;
      parts.push(`
        <div class="group-block">
          <div class="subcat-title">${isAr ? 'ملخص صندوق الرسائل والتعليقات' : 'Unified Inbox Summary'}</div>
          <div class="kpi-strip" style="grid-template-columns: repeat(5, minmax(0, 1fr));">
            <div class="kpi-cell">
              <div class="kpi-label">${isAr ? 'محادثات الرسائل' : 'DM Conversations'}</div>
              <div class="kpi-val-md">${fmtNum(ib.dm_conversations_total, report.lang)}</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-label">${isAr ? 'غير مقروءة' : 'Unread'}</div>
              <div class="kpi-val-md">${fmtNum(ib.dm_unread_conversations, report.lang)}</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-label">${isAr ? 'الرسائل الواردة' : 'Inbound DMs'}</div>
              <div class="kpi-val-md">${fmtNum(ib.inbound_messages_count, report.lang)}</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-label">${isAr ? 'ردود الفريق' : 'Team Replies'}</div>
              <div class="kpi-val-md kpi-val-green">${fmtNum(ib.outbound_replies_count, report.lang)}</div>
            </div>
            <div class="kpi-cell">
              <div class="kpi-label">${isAr ? 'التعليقات' : 'Comments'}</div>
              <div class="kpi-val-md">${fmtNum(ib.comments_total, report.lang)}</div>
            </div>
          </div>
        </div>`);
    }
    if (hasManual && report.manualMetrics) {
      const chunks = chunkArray(report.manualMetrics, 4);
      const manualRows = chunks
        .map(
          (chunk, cIdx) => `
          <div class="kpi-strip${cIdx > 0 ? ' kpi-strip-cont' : ''}">
            ${chunk
              .map((m) => {
                const lblLower = m.label.toLowerCase();
                const cls = lblLower.includes('roas')
                  ? 'kpi-val-md kpi-val-blue'
                  : lblLower.includes('lead') || lblLower.includes('revenue') || lblLower.includes('sales')
                    ? 'kpi-val-md kpi-val-green'
                    : 'kpi-val-md';
                return `
              <div class="kpi-cell">
                <div class="kpi-label">${esc(m.label)}</div>
                <div class="${cls}">${esc(m.value)}</div>
              </div>`;
              })
              .join('')}
          </div>`
        )
        .join('');
      parts.push(`
        <div class="group-block${hasInbox ? ' group-divider' : ''}">
          <div class="subcat-title">${isAr ? 'مؤشرات إضافية مخصصة' : 'Custom Metrics &amp; Paid Media KPIs'}</div>
          ${manualRows}
        </div>`);
    }
    sectionBlocks.push({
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
      bodyHtml: parts.join(''),
    });
  }

  // 8. Executive Summary & Notes (open editorial block, no box)
  if (report.sections.notes && report.notes) {
    sectionBlocks.push({
      title: isAr ? 'الملخص التنفيذي والملاحظات' : 'Executive Summary & Strategic Notes',
      subtitle: report.periodLabel,
      bodyHtml: `<div class="notes-editorial">${esc(report.notes)}</div>`,
    });
  }

  const sectionsHtml = sectionBlocks
    .map((sec, idx) => {
      const accentClass = idx % 2 === 0 ? 'sec-title-blue' : 'sec-title-yellow';
      const isLast = idx === sectionBlocks.length - 1;
      return `
      <section class="section${isLast ? ' section-last' : ''}">
        <div class="sec-head">
          <h2 class="sec-title ${accentClass}">${padTwo(idx + 1)}. ${sec.title}</h2>
          ${sec.subtitle ? `<span class="sec-sub">${sec.subtitle}</span>` : ''}
        </div>
        ${sec.bodyHtml}
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${report.lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(report.title)} | Sawaqly Marketing Agency</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&amp;family=Noto+Sans+Arabic:wght@400;500;600;700;800&amp;display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    @page { size: A4; margin: 12mm; }
    body {
      margin: 0;
      padding: 0;
      background-color: #FFFFFF;
      color: #0F172A;
      font-family: 'Inter', 'Noto Sans Arabic', -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, sans-serif;
      font-size: 12px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .page-container {
      max-width: 960px;
      margin: 0 auto;
      padding: 40px 48px;
      background: #FFFFFF;
    }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .bold { font-weight: 700; }
    .medium { font-weight: 500; }
    .cap { text-transform: capitalize; }
    .val-muted { color: #64748B; }
    .val-blue { color: #1D61E7; }
    .val-green { color: #15803D; }
    .val-red { color: #BE123C; }
    .mb-space { margin-bottom: 24px; }

    /* Header */
    .report-header {
      padding-bottom: 24px;
      border-bottom: 1px solid #E2E8F0;
    }
    .brand-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }
    .brand-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .brand-wordmark {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #0F172A;
    }
    .brand-dot { color: #1D61E7; margin: 0 4px; }
    .client-right {
      display: flex;
      align-items: center;
      gap: 10px;
      text-align: end;
    }
    .client-kicker {
      display: block;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #64748B;
      margin-bottom: 2px;
    }
    .client-name {
      display: block;
      font-size: 13px;
      font-weight: 700;
      color: #0F172A;
    }
    .client-logo {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      object-fit: cover;
      border: 1px solid #E2E8F0;
      flex-shrink: 0;
    }
    .title-block { margin-bottom: 16px; }
    .accent-rule {
      width: 48px;
      height: 4px;
      background-color: #FFD200;
      margin-bottom: 10px;
    }
    .report-title {
      margin: 0;
      font-size: 26px;
      line-height: 1.2;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #0F172A;
    }
    .meta-strip {
      padding-top: 14px;
      border-top: 1px solid #E2E8F0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 18px;
      font-size: 11px;
      color: #64748B;
    }
    .meta-sep { color: #E2E8F0; }
    .meta-key { font-weight: 600; color: #0F172A; }

    /* Sections */
    .section {
      padding: 24px 0;
      border-bottom: 1px solid #E2E8F0;
    }
    .section-last { border-bottom: 0; padding-bottom: 16px; }
    .sec-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .sec-title {
      margin: 0;
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #0F172A;
      padding-inline-start: 10px;
    }
    .sec-title-blue { border-inline-start: 2.5px solid #1D61E7; }
    .sec-title-yellow { border-inline-start: 2.5px solid #FFD200; }
    .sec-sub { font-size: 11px; color: #64748B; }

    /* Flat KPI Hairline Strips */
    .group-block {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .group-divider {
      border-top: 1px solid #E2E8F0;
      margin-top: 18px;
      padding-top: 18px;
    }
    .subcat-title {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #1D61E7;
      margin-bottom: 10px;
    }
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      font-variant-numeric: tabular-nums;
    }
    .kpi-strip-cont {
      margin-top: 14px;
      padding-top: 14px;
      border-top: 1px solid #F1F5F9;
    }
    .kpi-cell {
      padding-inline-start: 14px;
      padding-inline-end: 14px;
      border-inline-end: 1px solid #E2E8F0;
    }
    .kpi-cell:first-child { padding-inline-start: 0; }
    .kpi-cell:last-child { border-inline-end: 0; padding-inline-end: 0; }
    .kpi-label {
      font-size: 11px;
      color: #64748B;
      margin-bottom: 4px;
    }
    .kpi-val {
      font-size: 21px;
      font-weight: 700;
      line-height: 1.2;
      color: #0F172A;
    }
    .kpi-val-md {
      font-size: 18px;
      font-weight: 700;
      line-height: 1.2;
      color: #0F172A;
    }
    .kpi-val-blue { color: #1D61E7; }
    .kpi-val-green { color: #15803D; }
    .kpi-val-red { color: #BE123C; }
    .hint {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      color: #1D61E7;
      margin-inline-start: 4px;
    }

    /* Tables */
    .subtable-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #64748B;
      margin-bottom: 8px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .table-compact { font-size: 11px; }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
      border-bottom: 1px solid #E2E8F0;
    }
    thead tr {
      background-color: #1D61E7;
      color: #FFFFFF;
      border-bottom: 0;
    }
    thead tr.thead-navy { background-color: #0F172A; }
    th {
      padding: 9px 12px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      white-space: nowrap;
    }
    .table-compact th { padding: 7px 9px; }
    td { padding: 9px 12px; color: #0F172A; }
    .table-compact td { padding: 7px 9px; }
    th.col-start, td.col-start { text-align: start; }
    th.num, td.num { text-align: end; white-space: nowrap; }
    tr.row-alt { background-color: #F8FAFC; }
    tr.total-row {
      background-color: #FFFFFF;
      border-top: 2px solid #0F172A;
      border-bottom: 1px solid #E2E8F0;
      font-weight: 700;
    }
    .prog-col { width: 140px; }
    .prog-track {
      width: 100%;
      height: 6px;
      background-color: #E2E8F0;
      overflow: hidden;
    }
    .prog-fill { height: 6px; background-color: #1D61E7; }
    .prog-fill-navy { height: 6px; background-color: #0F172A; }

    /* MoM Grid & Chart */
    .mom-grid {
      display: grid;
      grid-template-columns: 7fr 5fr;
      gap: 24px;
      align-items: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .chart-title {
      font-size: 11px;
      font-weight: 700;
      color: #0F172A;
      margin-bottom: 8px;
    }
    .trend-svg { width: 100%; height: auto; display: block; overflow: visible; }
    .chart-legend {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-top: 8px;
      font-size: 10px;
      color: #64748B;
    }
    .legend-item { display: inline-flex; align-items: center; gap: 6px; }
    .legend-bar { width: 10px; height: 10px; background: #1D61E7; display: inline-block; }
    .legend-line { width: 12px; height: 2px; background: #FFD200; display: inline-block; }

    /* Top Performing Posts List (flat hairlines) */
    .posts-list {
      border-top: 1px solid #E2E8F0;
      border-bottom: 1px solid #E2E8F0;
    }
    .post-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 10px 8px;
      border-bottom: 1px solid #E2E8F0;
      font-size: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .post-row:last-child { border-bottom: 0; }
    .post-main {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .post-rank { font-size: 11px; font-weight: 700; color: #1D61E7; width: 22px; flex-shrink: 0; }
    .plat-tag {
      padding: 2px 7px;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      flex-shrink: 0;
    }
    .plat-tag-yellow { background-color: #FFD200; color: #0F172A; }
    .plat-tag-slate { background-color: #E2E8F0; color: #0F172A; }
    .post-body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }
    .post-caption {
      color: #0F172A;
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: block;
    }
    .post-caption-link {
      text-decoration: none;
    }
    .post-caption-link:hover {
      color: #1D61E7;
      text-decoration: underline;
    }
    .post-url {
      font-size: 10px;
      color: #1D61E7;
      text-decoration: underline;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: block;
    }
    .post-stats {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-shrink: 0;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .post-link {
      color: #1D61E7;
      font-weight: 600;
      text-decoration: none;
    }
    .post-link:hover { text-decoration: underline; }

    /* Audience Demographics */
    .demo-acct-header {
      font-size: 11px;
      font-weight: 700;
      color: #0F172A;
      margin-bottom: 12px;
    }
    .demo-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0;
      font-variant-numeric: tabular-nums;
    }
    .demo-col {
      padding-inline-start: 16px;
      padding-inline-end: 16px;
      border-inline-end: 1px solid #E2E8F0;
    }
    .demo-col:first-child { padding-inline-start: 0; }
    .demo-col:last-child { border-inline-end: 0; padding-inline-end: 0; }
    .demo-bars-list { display: flex; flex-direction: column; gap: 10px; font-size: 11px; }
    .demo-bar-top { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
    .demo-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Editorial Notes */
    .notes-editorial {
      white-space: pre-wrap;
      font-size: 13px;
      line-height: 1.7;
      color: #334155;
      padding-inline-start: 14px;
      border-inline-start: 2px solid #FFD200;
    }

    /* Footer */
    .report-footer {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid #E2E8F0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      font-size: 10px;
      color: #64748B;
    }
    .footer-meta { white-space: nowrap; }
    .footer-brand { text-align: end; }

    @media print {
      .page-container { max-width: 100%; padding: 0; margin: 0; }
      a { color: #1D61E7; }
    }
  </style>
</head>
<body>
  <div class="page-container">
    <header class="report-header">
      <div class="brand-row">
        <div class="brand-left">
          <img class="brand-logo" src="${SAWAQLY_LOGO_DATA_URI}" alt="Sawaqly Marketing Agency" />
          <span class="brand-wordmark">SAWAQLY <span class="brand-dot">&middot;</span> ${
            isAr ? 'وكالة التسويق' : 'Marketing Agency'
          }</span>
        </div>
        <div class="client-right">
          <div>
            <span class="client-kicker">${isAr ? 'حساب العميل' : 'Client Account'}</span>
            <span class="client-name">${esc(report.client.name)}${
              report.client.company ? ` — ${esc(report.client.company)}` : ''
            }</span>
          </div>
          ${clientLogoSrc ? `<img class="client-logo" src="${clientLogoSrc}" alt="${esc(report.client.name)}" />` : ''}
        </div>
      </div>

      <div class="title-block">
        <div class="accent-rule"></div>
        <h1 class="report-title">${esc(report.title)}</h1>
      </div>

      <div class="meta-strip">
        <div><span class="meta-key">${isAr ? 'الفترة:' : 'Period:'}</span> ${esc(report.periodLabel)}</div>
        ${
          report.preparedBy
            ? `<span class="meta-sep">|</span><div><span class="meta-key">${
                isAr ? 'إعداد:' : 'Prepared by:'
              }</span> ${esc(report.preparedBy)}</div>`
            : ''
        }
        <span class="meta-sep">|</span>
        <div><span class="meta-key">${isAr ? 'اللغة:' : 'Language:'}</span> ${report.lang.toUpperCase()}</div>
        ${
          channelSummary
            ? `<span class="meta-sep">|</span><div><span class="meta-key">${
                isAr ? 'القنوات:' : 'Channels:'
              }</span> <bdi dir="ltr">${esc(channelSummary)}</bdi></div>`
            : ''
        }
      </div>
    </header>

    ${sectionsHtml}

    <footer class="report-footer">
      <div class="footer-meta">Sawaqly CRM &middot; ${isAr ? 'تاريخ التصدير:' : 'Generated:'} ${esc(report.generatedAtLabel)}</div>
      <div class="footer-brand">${
        isAr
          ? `سوقلي للتسويق الرقمي — تقرير أداء العميل | ${esc(report.client.name)}`
          : `Sawaqly Marketing Agency — Client Performance Report | ${esc(report.client.name)}`
      }</div>
    </footer>
  </div>
</body>
</html>`;
}

export async function generateCustomReportPdf(report: AssembledCustomReport): Promise<Buffer> {
  const chromePath = getChromeExecutablePath();
  if (!chromePath) {
    throw new PdfChromeUnavailableError();
  }
  const html = renderCustomReportHtml(report);
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    const buf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
    });
    return Buffer.from(buf);
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
