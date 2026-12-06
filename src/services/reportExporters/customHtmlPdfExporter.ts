import puppeteer from 'puppeteer-core';
import { getChromeExecutablePath } from '../chromeLocator';
import type { AssembledCustomReport } from './customReportAssembler';
import { PdfChromeUnavailableError } from './pdfExporter';

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(val: unknown): string {
  const n = Number(val || 0);
  return Number.isNaN(n) ? '0' : n.toLocaleString();
}

export function renderCustomReportHtml(report: AssembledCustomReport): string {
  const isAr = report.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const alignStart = isAr ? 'right' : 'left';
  const logoSrc = report.logoAsset
    ? `data:${report.logoAsset.mimeType};base64,${report.logoAsset.buffer.toString('base64')}`
    : null;

  const sectionsHtml: string[] = [];

  // 1. Selected Outstand KPIs
  if (report.sections.selectedMetrics && report.selectedMetricGroups.length > 0) {
    const groupsHtml = report.selectedMetricGroups
      .map(
        (grp) => `
        <div class="group-block">
          <div class="group-title">${esc(grp.categoryLabel)}</div>
          <div class="kpi-grid">
            ${grp.items
              .map(
                (it) => `
              <div class="kpi-card">
                <div class="kpi-label">${esc(it.label)}${it.platformHint ? ` <span class="hint">${esc(it.platformHint)}</span>` : ''}</div>
                <div class="kpi-val">${esc(it.formattedValue)}</div>
              </div>`
              )
              .join('')}
          </div>
        </div>`
      )
      .join('');
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'مؤشرات الأداء المختارة' : 'Selected Performance Metrics'}</h2>
        ${groupsHtml}
      </section>`);
  }

  // 2. CRM Deliverables vs Target
  if (report.sections.deliverables && report.deliverables) {
    const delRows = report.deliverables.rows
      .map(
        (d) => `
      <tr>
        <td class="bold">${esc(d.label)}</td>
        <td class="center">${d.target}</td>
        <td class="center bold">${d.published}</td>
        <td class="center">${d.variance > 0 ? `+${d.variance}` : d.variance}</td>
        <td class="center">${d.completionPct !== null ? `${d.completionPct}%` : '—'}</td>
      </tr>`
      )
      .join('');
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'التسليمات الشهرية مقابل المستهدف' : 'Monthly Deliverables vs Targets'}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'النوع' : 'Type'}</th>
              <th class="center">${isAr ? 'المستهدف' : 'Target'}</th>
              <th class="center">${isAr ? 'المنشور' : 'Published'}</th>
              <th class="center">${isAr ? 'الفرق' : 'Variance'}</th>
              <th class="center">${isAr ? 'النسبة' : 'Completion'}</th>
            </tr>
          </thead>
          <tbody>
            ${delRows}
            <tr class="total-row">
              <td>${isAr ? 'الإجمالي' : 'Total'}</td>
              <td class="center">${report.deliverables.targetTotal}</td>
              <td class="center">${report.deliverables.publishedTotal}</td>
              <td class="center">${report.deliverables.publishedTotal - report.deliverables.targetTotal}</td>
              <td class="center">${report.deliverables.completionPct !== null ? `${report.deliverables.completionPct}%` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </section>`);
  }

  // 3. Per-Platform Comparison
  if (report.sections.platformBreakdown && report.platformBreakdown && report.platformBreakdown.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'مقارنة المنصات' : 'Platform Comparison'}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'المنصة' : 'Platform'}</th>
              <th class="center">${isAr ? 'الحسابات' : 'Accounts'}</th>
              <th class="center">${isAr ? 'المتابعون' : 'Followers'}</th>
              <th class="center">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="center">${isAr ? 'الوصول' : 'Reach'}</th>
              <th class="center">${isAr ? 'التفاعل' : 'Interactions'}</th>
              <th class="center">${isAr ? 'معدل التفاعل' : 'ER %'}</th>
              <th class="center">${isAr ? 'الحصة %' : 'Share %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.platformBreakdown
              .map(
                (p) => `
              <tr>
                <td class="bold cap">${esc(p.platform)}</td>
                <td class="center">${fmtNum(p.account_count)}</td>
                <td class="center">${fmtNum(p.followers_count)}</td>
                <td class="center bold">${fmtNum(p.views)}</td>
                <td class="center">${fmtNum(p.reach)}</td>
                <td class="center">${fmtNum(p.total_interactions)}</td>
                <td class="center">${esc(p.engagement_rate)}%</td>
                <td class="center">${esc(p.share_of_views_pct)}%</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`);
  }

  // 4. Per-Account Breakdown
  if (report.sections.accountBreakdown && report.accountBreakdown && report.accountBreakdown.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'تفصيل الحسابات' : 'Per-Account Breakdown'}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'الحساب' : 'Account'}</th>
              <th class="center">${isAr ? 'المنصة' : 'Platform'}</th>
              <th class="center">${isAr ? 'المتابعون' : 'Followers'}</th>
              <th class="center">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="center">${isAr ? 'الوصول' : 'Reach'}</th>
              <th class="center">${isAr ? 'التفاعل' : 'Interactions'}</th>
              <th class="center">${isAr ? 'المحتوى' : 'Posts'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.accountBreakdown
              .map(
                (a) => `
              <tr>
                <td class="bold">${esc(a.account_name)}</td>
                <td class="center cap">${esc(a.platform)}</td>
                <td class="center">${fmtNum(a.followers_count)}</td>
                <td class="center bold">${fmtNum(a.views)}</td>
                <td class="center">${fmtNum(a.reach)}</td>
                <td class="center">${fmtNum(a.total_interactions)}</td>
                <td class="center">${fmtNum(a.output_total)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`);
  }

  // 5. Month-to-Month Progress
  if (report.sections.monthlyProgress && report.monthlyProgress && report.monthlyProgress.combined.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? `تطور الأداء (${report.monthlyProgress.months} أشهر)` : `Month-to-Month Progress (${report.monthlyProgress.months}M)`}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'الشهر' : 'Month'}</th>
              <th class="center">${isAr ? 'المتابعون' : 'Followers'}</th>
              <th class="center">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="center">${isAr ? 'الوصول' : 'Reach'}</th>
              <th class="center">${isAr ? 'التفاعل' : 'Interactions'}</th>
              <th class="center">${isAr ? 'معدل التفاعل' : 'ER %'}</th>
              <th class="center">${isAr ? 'الإنتاج' : 'Output'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.monthlyProgress.combined
              .map(
                (m) => `
              <tr>
                <td class="bold">${esc(m.month_key)}</td>
                <td class="center">${fmtNum(m.followers_count)}</td>
                <td class="center bold">${fmtNum(m.views)}</td>
                <td class="center">${fmtNum(m.reach)}</td>
                <td class="center">${fmtNum(m.total_interactions)}</td>
                <td class="center">${esc(m.engagement_rate)}%</td>
                <td class="center">${fmtNum(m.output_total)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`);
  }

  // 6. Content Format Performance
  if (report.sections.formatPerformance && report.formatPerformance && report.formatPerformance.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'أداء أنواع المحتوى' : 'Content Format Performance'}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'النوع' : 'Format'}</th>
              <th class="center">${isAr ? 'العدد' : 'Count'}</th>
              <th class="center">${isAr ? 'إجمالي المشاهدات' : 'Total Views'}</th>
              <th class="center">${isAr ? 'متوسط المشاهدات' : 'Avg Views'}</th>
              <th class="center">${isAr ? 'متوسط التفاعل' : 'Avg Interactions'}</th>
              <th class="center">${isAr ? 'متوسط ER %' : 'Avg ER %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.formatPerformance
              .map(
                (f) => `
              <tr>
                <td class="bold cap">${esc(f.post_type)}</td>
                <td class="center">${fmtNum(f.count)}</td>
                <td class="center">${fmtNum(f.total_views)}</td>
                <td class="center bold">${fmtNum(f.avg_views)}</td>
                <td class="center">${fmtNum(f.avg_interactions)}</td>
                <td class="center">${esc(f.avg_engagement_rate)}%</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`);
  }

  // 7. Top Performing Posts
  if (report.sections.topPosts && report.topPosts && report.topPosts.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'أفضل المنشورات والريلز أداءً' : 'Top Performing Posts'}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:${alignStart}">${isAr ? 'المنشور' : 'Caption / Post'}</th>
              <th class="center">${isAr ? 'المنصة' : 'Platform'}</th>
              <th class="center">${isAr ? 'النوع' : 'Type'}</th>
              <th class="center">${isAr ? 'المشاهدات' : 'Views'}</th>
              <th class="center">${isAr ? 'التفاعلات' : 'Engagements'}</th>
              <th class="center">${isAr ? 'معدل التفاعل' : 'ER %'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.topPosts
              .map((p) => {
                const cap = String(p.caption || '(No caption)').slice(0, 90);
                return `
              <tr>
                <td>${esc(cap)}${String(p.caption || '').length > 90 ? '…' : ''}</td>
                <td class="center cap">${esc(p.platform)}</td>
                <td class="center cap">${esc(p.post_type)}</td>
                <td class="center bold">${fmtNum(p.views_count || p.total_plays)}</td>
                <td class="center">${fmtNum(p.total_interactions)}</td>
                <td class="center">${esc(p.computed_engagement_rate || 0)}%</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>`);
  }

  // 8. Audience Demographics
  if (report.sections.demographics && report.demographics && report.demographics.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'التركيبة الديموغرافية للجمهور' : 'Audience Demographics'}</h2>
        ${report.demographics
          .map(
            (acc) => `
          <div class="group-block">
            <div class="group-title">${esc(acc.accountName)} (${esc(acc.platform)})</div>
            <div class="demo-grid">
              ${acc.breakdowns
                .map(
                  (b) => `
                <div class="demo-box">
                  <div class="demo-title">${esc(b.breakdown)}</div>
                  ${b.items
                    .map(
                      (it) => `
                    <div class="demo-row">
                      <span>${esc(it.label)}</span>
                      <span class="bold">${fmtNum(it.value)}${it.percentage != null ? ` (${it.percentage}%)` : ''}</span>
                    </div>`
                    )
                    .join('')}
                </div>`
                )
                .join('')}
            </div>
          </div>`
          )
          .join('')}
      </section>`);
  }

  // 9. Inbox Summary
  if (report.sections.inboxSummary && report.inboxSummary) {
    const ib = report.inboxSummary;
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'ملخص الرسائل والتعليقات' : 'Unified Inbox & Community Summary'}</h2>
        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-label">${isAr ? 'المحادثات' : 'Total Conversations'}</div><div class="kpi-val">${fmtNum(ib.dm_conversations_total)}</div></div>
          <div class="kpi-card"><div class="kpi-label">${isAr ? 'الرسائل الواردة' : 'Inbound Messages'}</div><div class="kpi-val">${fmtNum(ib.inbound_messages_count)}</div></div>
          <div class="kpi-card"><div class="kpi-label">${isAr ? 'ردود الفريق' : 'Team Replies'}</div><div class="kpi-val">${fmtNum(ib.outbound_replies_count)}</div></div>
          <div class="kpi-card"><div class="kpi-label">${isAr ? 'التعليقات' : 'Comments'}</div><div class="kpi-val">${fmtNum(ib.comments_total)}</div></div>
        </div>
      </section>`);
  }

  // 10. Manual Metrics
  if (report.sections.manualMetrics && report.manualMetrics && report.manualMetrics.length > 0) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'مؤشرات إضافية مخصصة' : 'Custom Metrics'}</h2>
        <div class="kpi-grid">
          ${report.manualMetrics
            .map(
              (m) => `
            <div class="kpi-card">
              <div class="kpi-label">${esc(m.label)}</div>
              <div class="kpi-val">${esc(m.value)}</div>
            </div>`
            )
            .join('')}
        </div>
      </section>`);
  }

  // 11. Executive Notes
  if (report.sections.notes && report.notes) {
    sectionsHtml.push(`
      <section class="section">
        <h2>${isAr ? 'الملخص التنفيذي والملاحظات' : 'Executive Summary & Notes'}</h2>
        <div class="notes-box">${esc(report.notes)}</div>
      </section>`);
  }

  return `<!DOCTYPE html>
<html lang="${report.lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${esc(report.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 18px 22px;
      border-radius: 14px;
      background: linear-gradient(135deg, #1D61E7 0%, #1545B3 100%);
      color: #FFFFFF;
      margin-bottom: 20px;
    }
    .header h1 { margin: 0 0 4px 0; font-size: 19px; font-weight: 800; }
    .header .meta { font-size: 11px; opacity: 0.9; }
    .logo { width: 52px; height: 52px; border-radius: 10px; object-fit: cover; background: rgba(255,255,255,0.2); }
    .section { margin-bottom: 20px; page-break-inside: avoid; }
    h2 {
      font-size: 13px;
      font-weight: 800;
      color: #1E293B;
      border-bottom: 2px solid #E2E8F0;
      padding-bottom: 5px;
      margin: 0 0 12px 0;
    }
    .group-block { margin-bottom: 12px; }
    .group-title { font-size: 11px; font-weight: 700; color: #1D61E7; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.4px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .kpi-card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 9px; padding: 9px 11px; }
    .kpi-label { font-size: 10px; color: #64748B; font-weight: 600; }
    .kpi-val { font-size: 15px; font-weight: 800; color: #0F172A; margin-top: 3px; }
    .hint { font-size: 9px; color: #1D61E7; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; border: 1px solid #E2E8F0; }
    th { background: #1D61E7; color: #FFFFFF; padding: 7px 8px; font-weight: 700; }
    td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .cap { text-transform: capitalize; }
    .total-row { background: #EFF6FF; font-weight: 800; }
    .demo-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .demo-box { border: 1px solid #E2E8F0; border-radius: 8px; padding: 9px 11px; background: #F8FAFC; }
    .demo-title { font-size: 10px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 5px; }
    .demo-row { display: flex; justify-content: space-between; font-size: 11px; padding: 2px 0; border-bottom: 1px dashed #E2E8F0; }
    .demo-row:last-child { border-bottom: 0; }
    .notes-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px; white-space: pre-wrap; color: #334155; }
    .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #E2E8F0; font-size: 10px; color: #64748B; display: flex; justify-content: space-between; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${esc(report.title)}</h1>
      <div class="meta">
        ${esc(report.client.name)}${report.client.company ? ` · ${esc(report.client.company)}` : ''} · ${esc(report.periodLabel)}
        ${report.preparedBy ? ` · ${isAr ? 'إعداد:' : 'Prepared by:'} ${esc(report.preparedBy)}` : ''}
      </div>
    </div>
    ${logoSrc ? `<img class="logo" src="${logoSrc}" alt="Logo" />` : ''}
  </div>

  ${sectionsHtml.join('\n')}

  <div class="footer">
    <span>Sawaqly CRM</span>
    <span>${isAr ? 'تاريخ التصدير:' : 'Generated:'} ${esc(report.generatedAtLabel)}</span>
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
