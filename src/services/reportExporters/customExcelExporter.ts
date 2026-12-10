import ExcelJS from 'exceljs';
import { resolvePostPermalink } from '../socialAnalyticsHelpers';
import type { AssembledCustomReport } from './customReportAssembler';

function styleHeaderRow(row: ExcelJS.Row, colCount: number, bg = '1D61E7') {
  for (let i = 1; i <= colCount; i++) {
    const cell = row.getCell(i);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: i === 1 ? 'left' : 'center' };
  }
  row.height = 24;
}

export async function generateCustomReportExcel(report: AssembledCustomReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawaqly CRM';
  wb.created = new Date();
  const isAr = report.lang === 'ar';

  // Sheet 1: Overview & Selected KPIs
  const overviewWs = wb.addWorksheet(isAr ? 'الملخص والمؤشرات' : 'Summary & KPIs', {
    views: [{ rightToLeft: isAr }],
  });
  overviewWs.columns = [{ width: 34 }, { width: 22 }, { width: 24 }, { width: 18 }];

  overviewWs.mergeCells('A1:D1');
  const titleCell = overviewWs.getCell('A1');
  titleCell.value = report.title;
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1D61E7' } };
  titleCell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 13 };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  overviewWs.getRow(1).height = 30;

  overviewWs.addRow([isAr ? 'العميل' : 'Client', report.client.name]);
  if (report.client.company) overviewWs.addRow([isAr ? 'الشركة' : 'Company', report.client.company]);
  overviewWs.addRow([isAr ? 'الفترة' : 'Period', report.periodLabel]);
  overviewWs.addRow([isAr ? 'تاريخ التصدير' : 'Generated At', report.generatedAtLabel]);
  if (report.preparedBy) overviewWs.addRow([isAr ? 'إعداد' : 'Prepared By', report.preparedBy]);
  overviewWs.addRow([]);

  if (report.sections.selectedMetrics && report.selectedMetricGroups.length > 0) {
    const hdr = overviewWs.addRow([
      isAr ? 'التصنيف' : 'Category',
      isAr ? 'المؤشر' : 'Metric',
      isAr ? 'القيمة' : 'Value',
      isAr ? 'الرقم الخام' : 'Raw Number',
    ]);
    styleHeaderRow(hdr, 4);

    for (const grp of report.selectedMetricGroups) {
      for (const it of grp.items) {
        overviewWs.addRow([grp.categoryLabel, it.label, it.formattedValue, it.rawValue ?? 0]);
      }
    }
    overviewWs.addRow([]);
  }

  if (report.sections.manualMetrics && report.manualMetrics && report.manualMetrics.length > 0) {
    const hdr = overviewWs.addRow([isAr ? 'مؤشرات مخصصة' : 'Custom Metrics', isAr ? 'القيمة' : 'Value']);
    styleHeaderRow(hdr, 2);
    for (const m of report.manualMetrics) {
      overviewWs.addRow([m.label, m.value]);
    }
    overviewWs.addRow([]);
  }

  if (report.sections.notes && report.notes) {
    overviewWs.addRow([isAr ? 'الملخص والملاحظات' : 'Executive Notes', report.notes]);
  }

  // Conditional Sheets for Enabled Sections
  if (report.sections.deliverables && report.deliverables) {
    const ws = wb.addWorksheet(isAr ? 'التسليمات' : 'Deliverables', { views: [{ rightToLeft: isAr }] });
    ws.columns = [{ width: 22 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 16 }];
    const hdr = ws.addRow([
      isAr ? 'النوع' : 'Type',
      isAr ? 'المستهدف' : 'Target',
      isAr ? 'المنشور' : 'Published',
      isAr ? 'الفرق' : 'Variance',
      isAr ? 'النسبة %' : 'Completion %',
    ]);
    styleHeaderRow(hdr, 5);
    for (const d of report.deliverables.rows) {
      ws.addRow([d.label, d.target, d.published, d.variance, d.completionPct ?? '—']);
    }
    ws.addRow([
      isAr ? 'الإجمالي' : 'Total',
      report.deliverables.targetTotal,
      report.deliverables.publishedTotal,
      report.deliverables.publishedTotal - report.deliverables.targetTotal,
      report.deliverables.completionPct ?? '—',
    ]);
  }

  if (report.sections.platformBreakdown && report.platformBreakdown && report.platformBreakdown.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'المنصات' : 'Platforms', { views: [{ rightToLeft: isAr }] });
    ws.columns = Array(8).fill({ width: 16 });
    const hdr = ws.addRow([
      isAr ? 'المنصة' : 'Platform',
      isAr ? 'الحسابات' : 'Accounts',
      isAr ? 'المتابعون' : 'Followers',
      isAr ? 'المشاهدات' : 'Views',
      isAr ? 'الوصول' : 'Reach',
      isAr ? 'التفاعل' : 'Interactions',
      'ER %',
      'Share %',
    ]);
    styleHeaderRow(hdr, 8);
    for (const p of report.platformBreakdown) {
      ws.addRow([
        p.platform,
        p.account_count,
        p.followers_count,
        p.views,
        p.reach,
        p.total_interactions,
        p.engagement_rate,
        p.share_of_views_pct,
      ]);
    }
  }

  if (report.sections.accountBreakdown && report.accountBreakdown && report.accountBreakdown.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'الحسابات' : 'Accounts', { views: [{ rightToLeft: isAr }] });
    ws.columns = [{ width: 28 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 16 }, { width: 14 }];
    const hdr = ws.addRow([
      isAr ? 'الحساب' : 'Account',
      isAr ? 'المنصة' : 'Platform',
      isAr ? 'المتابعون' : 'Followers',
      isAr ? 'المشاهدات' : 'Views',
      isAr ? 'الوصول' : 'Reach',
      isAr ? 'التفاعل' : 'Interactions',
      isAr ? 'المنشورات' : 'Output',
    ]);
    styleHeaderRow(hdr, 7);
    for (const a of report.accountBreakdown) {
      ws.addRow([a.account_name, a.platform, a.followers_count, a.views, a.reach, a.total_interactions, a.output_total]);
    }
  }

  if (report.sections.monthlyProgress && report.monthlyProgress && report.monthlyProgress.combined.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'التطور الشهري' : 'Month to Month', { views: [{ rightToLeft: isAr }] });
    ws.columns = Array(7).fill({ width: 16 });
    const hdr = ws.addRow([
      isAr ? 'الشهر' : 'Month',
      isAr ? 'المتابعون' : 'Followers',
      isAr ? 'المشاهدات' : 'Views',
      isAr ? 'الوصول' : 'Reach',
      isAr ? 'التفاعل' : 'Interactions',
      'ER %',
      isAr ? 'الإنتاج' : 'Output',
    ]);
    styleHeaderRow(hdr, 7);
    for (const m of report.monthlyProgress.combined) {
      ws.addRow([m.month_key, m.followers_count, m.views, m.reach, m.total_interactions, m.engagement_rate, m.output_total]);
    }
  }

  if (report.sections.formatPerformance && report.formatPerformance && report.formatPerformance.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'أنواع المحتوى' : 'Formats', { views: [{ rightToLeft: isAr }] });
    ws.columns = Array(6).fill({ width: 18 });
    const hdr = ws.addRow([
      isAr ? 'النوع' : 'Format',
      isAr ? 'العدد' : 'Count',
      isAr ? 'إجمالي المشاهدات' : 'Total Views',
      isAr ? 'متوسط المشاهدات' : 'Avg Views',
      isAr ? 'متوسط التفاعل' : 'Avg Interactions',
      'Avg ER %',
    ]);
    styleHeaderRow(hdr, 6);
    for (const f of report.formatPerformance) {
      ws.addRow([f.post_type, f.count, f.total_views, f.avg_views, f.avg_interactions, f.avg_engagement_rate]);
    }
  }

  if (report.sections.topPosts && report.topPosts && report.topPosts.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'أفضل المنشورات' : 'Top Posts', { views: [{ rightToLeft: isAr }] });
    ws.columns = [{ width: 42 }, { width: 14 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 32 }];
    const hdr = ws.addRow([
      isAr ? 'النص' : 'Caption',
      isAr ? 'المنصة' : 'Platform',
      isAr ? 'النوع' : 'Type',
      isAr ? 'المشاهدات' : 'Views',
      isAr ? 'التفاعل' : 'Engagements',
      'ER %',
      'URL',
    ]);
    styleHeaderRow(hdr, 7);
    for (const p of report.topPosts) {
      const url = resolvePostPermalink(p);
      const row = ws.addRow([
        p.caption || '',
        p.platform,
        p.post_type,
        p.views_count || p.total_plays || 0,
        p.total_interactions || 0,
        p.computed_engagement_rate || 0,
        url ? { text: url, hyperlink: url } : '',
      ]);
      if (url) {
        const linkCell = row.getCell(7);
        linkCell.font = { color: { argb: 'FF1D61E7' }, underline: true };
      }
    }
  }

  if (report.sections.demographics && report.demographics && report.demographics.length > 0) {
    const ws = wb.addWorksheet(isAr ? 'الديموغرافيا' : 'Demographics', { views: [{ rightToLeft: isAr }] });
    ws.columns = [{ width: 24 }, { width: 14 }, { width: 14 }, { width: 30 }, { width: 14 }, { width: 12 }];
    const hdr = ws.addRow([
      isAr ? 'الحساب' : 'Account',
      isAr ? 'المنصة' : 'Platform',
      isAr ? 'التصنيف' : 'Breakdown',
      isAr ? 'البند' : 'Segment',
      isAr ? 'العدد' : 'Count',
      '%',
    ]);
    styleHeaderRow(hdr, 6);
    for (const acc of report.demographics) {
      for (const b of acc.breakdowns) {
        for (const it of b.items) {
          ws.addRow([acc.accountName, acc.platform, b.breakdown, it.label, it.value, it.percentage ?? '']);
        }
      }
    }
  }

  if (report.sections.inboxSummary && report.inboxSummary) {
    const ws = wb.addWorksheet(isAr ? 'الرسائل والتعليقات' : 'Inbox Summary', { views: [{ rightToLeft: isAr }] });
    ws.columns = [{ width: 30 }, { width: 18 }];
    const hdr = ws.addRow([isAr ? 'المؤشر' : 'Metric', isAr ? 'القيمة' : 'Value']);
    styleHeaderRow(hdr, 2);
    const ib = report.inboxSummary;
    ws.addRow([isAr ? 'إجمالي المحادثات' : 'Total DM Conversations', ib.dm_conversations_total]);
    ws.addRow([isAr ? 'محادثات غير مقروءة' : 'Unread DM Threads', ib.dm_unread_conversations]);
    ws.addRow([isAr ? 'الرسائل الواردة' : 'Inbound Messages', ib.inbound_messages_count]);
    ws.addRow([isAr ? 'ردود الفريق' : 'Team Replies Sent', ib.outbound_replies_count]);
    ws.addRow([isAr ? 'التعليقات' : 'Synced Comments', ib.comments_total]);
    ws.addRow([isAr ? 'تعليقات بدون رد' : 'Unreplied Comments', ib.comments_unreplied]);
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
