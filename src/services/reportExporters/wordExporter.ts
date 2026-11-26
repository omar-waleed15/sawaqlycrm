import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { ClientMonthlyReportData, FetchedImageAsset } from './reportData';

function makeCell(
  text: string,
  options: {
    bold?: boolean;
    fill?: string;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    bidirectional?: boolean;
  } = {}
): TableCell {
  return new TableCell({
    shading: options.fill
      ? { type: ShadingType.SOLID, color: options.fill }
      : undefined,
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    children: [
      new Paragraph({
        alignment: options.align || AlignmentType.CENTER,
        bidirectional: options.bidirectional,
        children: [
          new TextRun({
            text,
            bold: options.bold,
            color: options.color || '0F172A',
            size: 20,
          }),
        ],
      }),
    ],
  });
}

function buildImageSection(
  title: string,
  asset: FetchedImageAsset | null,
  align: (typeof AlignmentType)[keyof typeof AlignmentType],
  bidirectional: boolean
): Paragraph[] {
  if (!asset) return [];
  const paragraphs: Paragraph[] = [
    new Paragraph({
      alignment: align,
      bidirectional,
      spacing: { before: 240, after: 120 },
      children: [new TextRun({ text: title, bold: true, size: 22, color: '1E293B' })],
    }),
  ];

  if (asset.docxType) {
    paragraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [
          new ImageRun({
            data: asset.buffer,
            type: asset.docxType,
            transformation: { width: 480, height: 270 },
          }),
        ],
      })
    );
  } else {
    paragraphs.push(
      new Paragraph({
        alignment: align,
        bidirectional,
        spacing: { after: 160 },
        children: [new TextRun({ text: asset.url, size: 18, color: '1D61E7' })],
      })
    );
  }

  return paragraphs;
}

/**
 * Generate a formatted Word (.docx) report for a single client's monthly deliverables & metrics.
 */
export async function generateClientMonthlyWord(
  data: ClientMonthlyReportData
): Promise<Buffer> {
  const isAr = data.lang === 'ar';
  const L = data.labels;
  const align = isAr ? AlignmentType.RIGHT : AlignmentType.LEFT;

  const thinBorder = { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' };
  const tableBorders = {
    top: thinBorder,
    bottom: thinBorder,
    left: thinBorder,
    right: thinBorder,
    insideHorizontal: thinBorder,
    insideVertical: thinBorder,
  };

  // Deliverables table
  const deliverableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell(L.deliverableType, { bold: true, fill: '1D61E7', color: 'FFFFFF', align, bidirectional: isAr }),
        makeCell(L.target, { bold: true, fill: '1D61E7', color: 'FFFFFF', bidirectional: isAr }),
        makeCell(L.published, { bold: true, fill: '1D61E7', color: 'FFFFFF', bidirectional: isAr }),
        makeCell(L.difference, { bold: true, fill: '1D61E7', color: 'FFFFFF', bidirectional: isAr }),
        makeCell(L.completionRate, { bold: true, fill: '1D61E7', color: 'FFFFFF', bidirectional: isAr }),
      ],
    }),
    ...data.deliverables.map(
      (d) =>
        new TableRow({
          children: [
            makeCell(d.label, { bold: true, align, bidirectional: isAr }),
            makeCell(String(d.target)),
            makeCell(String(d.published), { bold: true }),
            makeCell(d.variance > 0 ? `+${d.variance}` : String(d.variance)),
            makeCell(d.completionPct !== null ? `${d.completionPct}%` : L.noTargetSet),
          ],
        })
    ),
    new TableRow({
      children: [
        makeCell(L.total, { bold: true, fill: 'F1F5F9', align, bidirectional: isAr }),
        makeCell(String(data.totals.target), { bold: true, fill: 'F1F5F9' }),
        makeCell(String(data.totals.published), { bold: true, fill: 'F1F5F9' }),
        makeCell(
          data.totals.published - data.totals.target > 0
            ? `+${data.totals.published - data.totals.target}`
            : String(data.totals.published - data.totals.target),
          { bold: true, fill: 'F1F5F9' }
        ),
        makeCell(
          data.totals.completionPct !== null ? `${data.totals.completionPct}%` : L.noTargetSet,
          { bold: true, fill: 'F1F5F9' }
        ),
      ],
    }),
  ];

  // Performance metrics table
  const perfPairs: [string, string][] = [
    [L.adSpend, data.metrics.ad_spend.toLocaleString()],
    [L.roas, data.metrics.roas ? `${data.metrics.roas}x` : '0x'],
    [L.views, data.metrics.views.toLocaleString()],
    [L.interactions, data.metrics.interactions.toLocaleString()],
    [L.messages, data.metrics.messages.toLocaleString()],
  ];

  const perfTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: isAr,
    borders: tableBorders,
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          makeCell(L.metric, { bold: true, fill: '1E293B', color: 'FFFFFF', align, bidirectional: isAr }),
          makeCell(L.value, { bold: true, fill: '1E293B', color: 'FFFFFF', bidirectional: isAr }),
        ],
      }),
      ...perfPairs.map(
        ([k, v]) =>
          new TableRow({
            children: [
              makeCell(k, { bold: true, align, bidirectional: isAr }),
              makeCell(v),
            ],
          })
      ),
    ],
  });

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: align,
      bidirectional: isAr,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: L.reportTitle,
          bold: true,
          size: 34,
          color: '1D61E7',
        }),
      ],
    }),
    new Paragraph({
      alignment: align,
      bidirectional: isAr,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: `${L.client}: ${data.client.name}${data.client.company ? ` (${data.client.company})` : ''}`,
          bold: true,
          size: 24,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      alignment: align,
      bidirectional: isAr,
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `${L.month}: ${data.monthLabel} (${data.month})  |  ${L.dataSource}: ${
            data.hasSavedReport ? L.sourceSavedReport : L.sourceContentHubFallback
          }`,
          size: 20,
          color: '64748B',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      alignment: align,
      bidirectional: isAr,
      spacing: { before: 120, after: 120 },
      children: [
        new TextRun({
          text: L.deliverablesSection,
          bold: true,
          size: 26,
          color: '0F172A',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isAr,
      borders: tableBorders,
      rows: deliverableRows,
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      alignment: align,
      bidirectional: isAr,
      spacing: { before: 280, after: 120 },
      children: [
        new TextRun({
          text: L.performanceSection,
          bold: true,
          size: 26,
          color: '0F172A',
        }),
      ],
    }),
    perfTable,
    ...buildImageSection(L.metaInsights, data.images.metaInsights, align, isAr),
    ...buildImageSection(L.adsScreenshot, data.images.adsScreenshot, align, isAr),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      alignment: align,
      bidirectional: isAr,
      spacing: { before: 260, after: 100 },
      children: [
        new TextRun({
          text: L.notesSection,
          bold: true,
          size: 26,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      alignment: align,
      bidirectional: isAr,
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: data.notes || L.noNotes,
          size: 21,
          color: '334155',
        }),
      ],
    }),
  ];

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
