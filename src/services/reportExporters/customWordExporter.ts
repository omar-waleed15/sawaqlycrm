import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import { resolvePostPermalink } from '../socialAnalyticsHelpers';
import type { AssembledCustomReport } from './customReportAssembler';

type CellContent = string | ExternalHyperlink;

function cell(
  content: CellContent,
  opts: { bold?: boolean; fill?: string; color?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; rtl?: boolean } = {}
): TableCell {
  const child =
    typeof content === 'string'
      ? new TextRun({
          text: content,
          bold: opts.bold,
          color: opts.color || '0F172A',
          size: 19,
        })
      : content;

  return new TableCell({
    shading: opts.fill ? { type: ShadingType.SOLID, color: opts.fill } : undefined,
    margins: { top: 80, bottom: 80, left: 110, right: 110 },
    children: [
      new Paragraph({
        alignment: opts.align || AlignmentType.CENTER,
        bidirectional: opts.rtl,
        children: [child],
      }),
    ],
  });
}

function buildTable(
  headers: string[],
  rows: CellContent[][],
  rtl: boolean
): Table {
  const startAlign = rtl ? AlignmentType.RIGHT : AlignmentType.LEFT;
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: rtl,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    },
    rows: [
      new TableRow({
        children: headers.map((h, i) =>
          cell(h, { bold: true, fill: '1D61E7', color: 'FFFFFF', align: i === 0 ? startAlign : AlignmentType.CENTER, rtl })
        ),
      }),
      ...rows.map(
        (r) =>
          new TableRow({
            children: r.map((v, i) =>
              cell(v, { align: i === 0 ? startAlign : AlignmentType.CENTER, rtl })
            ),
          })
      ),
    ],
  });
}

export async function generateCustomReportWord(report: AssembledCustomReport): Promise<Buffer> {
  const isAr = report.lang === 'ar';
  const startAlign = isAr ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const children: Array<Paragraph | Table> = [];

  const heading = (txt: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      alignment: startAlign,
      bidirectional: isAr,
      spacing: { before: 260, after: 120 },
      children: [new TextRun({ text: txt, bold: true, size: 24, color: '1D61E7' })],
    });

  children.push(
    new Paragraph({
      alignment: startAlign,
      bidirectional: isAr,
      spacing: { after: 80 },
      children: [new TextRun({ text: report.title, bold: true, size: 32, color: '0F172A' })],
    }),
    new Paragraph({
      alignment: startAlign,
      bidirectional: isAr,
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `${report.client.name}${report.client.company ? ` · ${report.client.company}` : ''} · ${report.periodLabel}`,
          color: '64748B',
          size: 20,
        }),
      ],
    })
  );

  if (report.sections.selectedMetrics && report.selectedMetricGroups.length > 0) {
    children.push(heading(isAr ? 'مؤشرات الأداء المختارة' : 'Selected Performance Metrics'));
    for (const grp of report.selectedMetricGroups) {
      children.push(
        new Paragraph({
          alignment: startAlign,
          bidirectional: isAr,
          spacing: { before: 140, after: 60 },
          children: [new TextRun({ text: grp.categoryLabel, bold: true, size: 21, color: '334155' })],
        }),
        buildTable(
          [isAr ? 'المؤشر' : 'Metric', isAr ? 'القيمة' : 'Value'],
          grp.items.map((it) => [it.label, it.formattedValue]),
          isAr
        )
      );
    }
  }

  if (report.sections.deliverables && report.deliverables) {
    children.push(
      heading(isAr ? 'التسليمات الشهرية' : 'Monthly Deliverables'),
      buildTable(
        [isAr ? 'النوع' : 'Type', isAr ? 'المستهدف' : 'Target', isAr ? 'المنشور' : 'Published', '%'],
        report.deliverables.rows.map((d) => [
          d.label,
          String(d.target),
          String(d.published),
          d.completionPct !== null ? `${d.completionPct}%` : '—',
        ]),
        isAr
      )
    );
  }

  if (report.sections.platformBreakdown && report.platformBreakdown?.length) {
    children.push(
      heading(isAr ? 'مقارنة المنصات' : 'Platform Comparison'),
      buildTable(
        [
          isAr ? 'المنصة' : 'Platform',
          isAr ? 'المتابعون' : 'Followers',
          isAr ? 'المشاهدات' : 'Views',
          isAr ? 'الوصول' : 'Reach',
          isAr ? 'التفاعل' : 'Interactions',
          'ER %',
        ],
        report.platformBreakdown.map((p) => [
          String(p.platform),
          Number(p.followers_count || 0).toLocaleString(),
          Number(p.views || 0).toLocaleString(),
          Number(p.reach || 0).toLocaleString(),
          Number(p.total_interactions || 0).toLocaleString(),
          `${p.engagement_rate}%`,
        ]),
        isAr
      )
    );
  }

  if (report.sections.accountBreakdown && report.accountBreakdown?.length) {
    children.push(
      heading(isAr ? 'تفصيل الحسابات' : 'Per-Account Breakdown'),
      buildTable(
        [
          isAr ? 'الحساب' : 'Account',
          isAr ? 'المنصة' : 'Platform',
          isAr ? 'المتابعون' : 'Followers',
          isAr ? 'المشاهدات' : 'Views',
          isAr ? 'التفاعل' : 'Interactions',
        ],
        report.accountBreakdown.map((a) => [
          String(a.account_name),
          String(a.platform),
          Number(a.followers_count || 0).toLocaleString(),
          Number(a.views || 0).toLocaleString(),
          Number(a.total_interactions || 0).toLocaleString(),
        ]),
        isAr
      )
    );
  }

  if (report.sections.monthlyProgress && report.monthlyProgress?.combined.length) {
    children.push(
      heading(isAr ? 'تطور الأداء شهر بشهر' : 'Month-to-Month Progress'),
      buildTable(
        [
          isAr ? 'الشهر' : 'Month',
          isAr ? 'المتابعون' : 'Followers',
          isAr ? 'المشاهدات' : 'Views',
          isAr ? 'التفاعل' : 'Interactions',
          'ER %',
        ],
        report.monthlyProgress.combined.map((m) => [
          String(m.month_key),
          Number(m.followers_count || 0).toLocaleString(),
          Number(m.views || 0).toLocaleString(),
          Number(m.total_interactions || 0).toLocaleString(),
          `${m.engagement_rate}%`,
        ]),
        isAr
      )
    );
  }

  if (report.sections.formatPerformance && report.formatPerformance?.length) {
    children.push(
      heading(isAr ? 'أداء أنواع المحتوى' : 'Content Format Performance'),
      buildTable(
        [isAr ? 'النوع' : 'Format', isAr ? 'العدد' : 'Count', isAr ? 'متوسط المشاهدات' : 'Avg Views', 'Avg ER %'],
        report.formatPerformance.map((f) => [
          String(f.post_type),
          String(f.count),
          Number(f.avg_views || 0).toLocaleString(),
          `${f.avg_engagement_rate}%`,
        ]),
        isAr
      )
    );
  }

  if (report.sections.topPosts && report.topPosts?.length) {
    children.push(
      heading(isAr ? 'أفضل المنشورات' : 'Top Performing Posts'),
      buildTable(
        [
          isAr ? 'المنشور' : 'Caption',
          isAr ? 'المنصة' : 'Platform',
          isAr ? 'المشاهدات' : 'Views',
          isAr ? 'التفاعل' : 'Engagements',
          isAr ? 'الرابط' : 'Post Link',
        ],
        report.topPosts.map((p): CellContent[] => {
          const url = resolvePostPermalink(p);
          return [
            String(p.caption || '(No caption)').slice(0, 75),
            String(p.platform),
            Number(p.views_count || p.total_plays || 0).toLocaleString(),
            Number(p.total_interactions || 0).toLocaleString(),
            url
              ? new ExternalHyperlink({
                  link: url,
                  children: [
                    new TextRun({
                      text: url,
                      color: '1D61E7',
                      underline: { type: UnderlineType.SINGLE },
                      size: 17,
                    }),
                  ],
                })
              : '—',
          ];
        }),
        isAr
      )
    );
  }

  if (report.sections.demographics && report.demographics?.length) {
    children.push(heading(isAr ? 'التركيبة الديموغرافية' : 'Audience Demographics'));
    const rows: string[][] = [];
    for (const acc of report.demographics) {
      for (const b of acc.breakdowns) {
        for (const it of b.items) {
          rows.push([
            `${acc.accountName} (${acc.platform})`,
            b.breakdown,
            it.label,
            `${it.value.toLocaleString()}${it.percentage != null ? ` (${it.percentage}%)` : ''}`,
          ]);
        }
      }
    }
    if (rows.length > 0) {
      children.push(
        buildTable([isAr ? 'الحساب' : 'Account', isAr ? 'التصنيف' : 'Type', isAr ? 'البند' : 'Segment', isAr ? 'القيمة' : 'Value'], rows, isAr)
      );
    }
  }

  if (report.sections.inboxSummary && report.inboxSummary) {
    const ib = report.inboxSummary;
    children.push(
      heading(isAr ? 'ملخص الرسائل والتعليقات' : 'Inbox Summary'),
      buildTable(
        [isAr ? 'المؤشر' : 'Metric', isAr ? 'القيمة' : 'Value'],
        [
          [isAr ? 'إجمالي المحادثات' : 'DM Conversations', String(ib.dm_conversations_total)],
          [isAr ? 'الرسائل الواردة' : 'Inbound Messages', String(ib.inbound_messages_count)],
          [isAr ? 'ردود الفريق' : 'Team Replies', String(ib.outbound_replies_count)],
          [isAr ? 'التعليقات' : 'Synced Comments', String(ib.comments_total)],
        ],
        isAr
      )
    );
  }

  if (report.sections.manualMetrics && report.manualMetrics?.length) {
    children.push(
      heading(isAr ? 'مؤشرات مخصصة' : 'Custom Metrics'),
      buildTable(
        [isAr ? 'البند' : 'Metric', isAr ? 'القيمة' : 'Value'],
        report.manualMetrics.map((m) => [m.label, m.value]),
        isAr
      )
    );
  }

  if (report.sections.notes && report.notes) {
    children.push(
      heading(isAr ? 'الملخص التنفيذي' : 'Executive Notes'),
      new Paragraph({
        alignment: startAlign,
        bidirectional: isAr,
        children: [new TextRun({ text: report.notes, size: 20, color: '334155' })],
      })
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}
