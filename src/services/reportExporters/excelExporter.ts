import ExcelJS from 'exceljs';
import {
  AllClientsMonthlyReportData,
  ClientMonthlyReportData,
} from './reportData';

function styleHeaderCell(cell: ExcelJS.Cell, bgHex = '1D61E7', fontHex = 'FFFFFF') {
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: bgHex },
  };
  cell.font = {
    bold: true,
    color: { argb: fontHex },
    size: 11,
  };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

/**
 * Generate a formatted .xlsx report for a single client's monthly deliverables & metrics.
 */
export async function generateClientMonthlyExcel(
  data: ClientMonthlyReportData
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawaqly CRM';
  wb.created = new Date();

  const isAr = data.lang === 'ar';
  const L = data.labels;
  const ws = wb.addWorksheet(L.summarySheet, {
    views: [{ rightToLeft: isAr }],
  });

  ws.columns = [
    { width: 28 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
  ];

  // Title banner
  ws.mergeCells('A1:E1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `${L.reportTitle} — ${data.client.name}`;
  styleHeaderCell(titleCell, '1D61E7', 'FFFFFF');
  titleCell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 14 };
  ws.getRow(1).height = 32;

  // Metadata rows
  const metaRows: [string, string][] = [
    [L.client, data.client.name],
    [L.company, data.client.company || '—'],
    [L.month, `${data.monthLabel} (${data.month})`],
    [L.dataSource, data.hasSavedReport ? L.sourceSavedReport : L.sourceContentHubFallback],
    [L.generatedAt, data.generatedAtLabel],
  ];

  metaRows.forEach(([k, v]) => {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true, color: { argb: '334155' } };
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F8FAFC' } };
    r.height = 20;
  });

  ws.addRow([]);

  // Deliverables section header
  const secRow = ws.addRow([L.deliverablesSection]);
  ws.mergeCells(`A${secRow.number}:E${secRow.number}`);
  styleHeaderCell(secRow.getCell(1), 'E0E7FF', '1E3A8A');
  secRow.getCell(1).alignment = { vertical: 'middle', horizontal: isAr ? 'right' : 'left' };
  secRow.height = 24;

  const tableHeader = ws.addRow([
    L.deliverableType,
    L.target,
    L.published,
    L.difference,
    L.completionRate,
  ]);
  tableHeader.height = 24;
  tableHeader.eachCell((cell) => styleHeaderCell(cell, '1E293B', 'FFFFFF'));

  data.deliverables.forEach((d) => {
    const row = ws.addRow([
      d.label,
      d.target,
      d.published,
      d.variance,
      d.completionPct !== null ? `${d.completionPct}%` : L.noTargetSet,
    ]);
    row.height = 21;
    row.getCell(1).font = { bold: true };
    [2, 3, 4, 5].forEach((idx) => {
      row.getCell(idx).alignment = { vertical: 'middle', horizontal: 'center' };
    });
    row.eachCell((cell) => {
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'E2E8F0' } },
      };
    });
  });

  const totalRow = ws.addRow([
    L.total,
    data.totals.target,
    data.totals.published,
    data.totals.published - data.totals.target,
    data.totals.completionPct !== null ? `${data.totals.completionPct}%` : L.noTargetSet,
  ]);
  totalRow.height = 23;
  totalRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, color: { argb: '0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F1F5F9' } };
    if (colNumber > 1) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  });

  ws.addRow([]);

  // Performance & Ads section
  const perfSec = ws.addRow([L.performanceSection]);
  ws.mergeCells(`A${perfSec.number}:E${perfSec.number}`);
  styleHeaderCell(perfSec.getCell(1), 'F3E8FF', '581C87');
  perfSec.getCell(1).alignment = { vertical: 'middle', horizontal: isAr ? 'right' : 'left' };
  perfSec.height = 24;

  const metricRows: [string, string | number][] = [
    [L.adSpend, data.metrics.ad_spend],
    [L.roas, data.metrics.roas ? `${data.metrics.roas}x` : '0x'],
    [L.views, data.metrics.views],
    [L.interactions, data.metrics.interactions],
    [L.messages, data.metrics.messages],
  ];
  metricRows.forEach(([label, val]) => {
    const r = ws.addRow([label, val]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    r.height = 20;
  });

  ws.addRow([]);

  // Notes section
  const notesSec = ws.addRow([L.notesSection]);
  ws.mergeCells(`A${notesSec.number}:E${notesSec.number}`);
  styleHeaderCell(notesSec.getCell(1), 'FEF3C7', '92400E');
  notesSec.getCell(1).alignment = { vertical: 'middle', horizontal: isAr ? 'right' : 'left' };
  notesSec.height = 24;

  const notesRow = ws.addRow([data.notes || L.noNotes]);
  ws.mergeCells(`A${notesRow.number}:E${notesRow.number}`);
  notesRow.getCell(1).alignment = { wrapText: true, vertical: 'top', horizontal: isAr ? 'right' : 'left' };
  notesRow.height = 48;

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Generate a multi-client monthly summary .xlsx workbook for all closed clients.
 */
export async function generateAllClientsMonthlyExcel(
  data: AllClientsMonthlyReportData
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawaqly CRM';
  wb.created = new Date();

  const isAr = data.lang === 'ar';
  const L = data.labels;
  const ws = wb.addWorksheet(L.summarySheet, {
    views: [{ rightToLeft: isAr }],
  });

  ws.columns = [
    { width: 24 },
    { width: 22 },
    { width: 16 },
    { width: 14 },
    { width: 15 },
    { width: 14 },
    { width: 15 },
    { width: 14 },
    { width: 15 },
    { width: 14 },
    { width: 14 },
    { width: 11 },
    { width: 13 },
    { width: 14 },
    { width: 13 },
    { width: 32 },
  ];

  ws.mergeCells('A1:P1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `${L.allClientsTitle} — ${data.monthLabel} (${data.month})`;
  styleHeaderCell(titleCell, '1D61E7', 'FFFFFF');
  titleCell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 13 };
  ws.getRow(1).height = 30;

  const headers = [
    L.client,
    L.company,
    L.status,
    `${L.posts} (${L.target})`,
    `${L.posts} (${L.published})`,
    `${L.reels} (${L.target})`,
    `${L.reels} (${L.published})`,
    `${L.stories} (${L.target})`,
    `${L.stories} (${L.published})`,
    L.completionRate,
    L.adSpend,
    L.roas,
    L.views,
    L.interactions,
    L.messages,
    L.notesSection,
  ];

  const headerRow = ws.addRow(headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => styleHeaderCell(cell, '1E293B', 'FFFFFF'));

  data.rows.forEach((row) => {
    const r = ws.addRow([
      row.name,
      row.company || '—',
      row.hasSavedReport ? L.statusReady : L.statusPending,
      row.postsTarget,
      row.postsPublished,
      row.reelsTarget,
      row.reelsPublished,
      row.storiesTarget,
      row.storiesPublished,
      row.completionPct !== null ? `${row.completionPct}%` : '—',
      row.adSpend,
      row.roas ? `${row.roas}x` : '0x',
      row.views,
      row.interactions,
      row.messages,
      row.notes || '',
    ]);
    r.height = 21;
    r.eachCell((cell, idx) => {
      cell.border = { bottom: { style: 'thin', color: { argb: 'E2E8F0' } } };
      if (idx >= 3 && idx <= 15) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });
  });

  const totalsRow = ws.addRow([
    L.total,
    `${data.totals.totalClients} ${L.totalClients}`,
    `${data.totals.readyReports}/${data.totals.totalClients}`,
    data.totals.postsTarget,
    data.totals.postsPublished,
    data.totals.reelsTarget,
    data.totals.reelsPublished,
    data.totals.storiesTarget,
    data.totals.storiesPublished,
    '',
    data.totals.adSpend,
    '',
    '',
    '',
    '',
    '',
  ]);
  totalsRow.height = 24;
  totalsRow.eachCell((cell, idx) => {
    cell.font = { bold: true, color: { argb: '0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F1F5F9' } };
    if (idx >= 3 && idx <= 15) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  });

  // Second sheet: Monthly Totals Overview
  const totalsWs = wb.addWorksheet(L.totalsSheet, {
    views: [{ rightToLeft: isAr }],
  });
  totalsWs.columns = [{ width: 32 }, { width: 20 }];
  const tHead = totalsWs.addRow([L.metric, L.value]);
  tHead.height = 24;
  tHead.eachCell((cell) => styleHeaderCell(cell, '1D61E7', 'FFFFFF'));

  const summaryPairs: [string, string | number][] = [
    [L.month, `${data.monthLabel} (${data.month})`],
    [L.totalClients, data.totals.totalClients],
    [L.readyReports, data.totals.readyReports],
    [L.pendingReports, data.totals.pendingReports],
    [`${L.posts} — ${L.target}`, data.totals.postsTarget],
    [`${L.posts} — ${L.published}`, data.totals.postsPublished],
    [`${L.reels} — ${L.target}`, data.totals.reelsTarget],
    [`${L.reels} — ${L.published}`, data.totals.reelsPublished],
    [`${L.stories} — ${L.target}`, data.totals.storiesTarget],
    [`${L.stories} — ${L.published}`, data.totals.storiesPublished],
    [L.adSpend, data.totals.adSpend],
  ];
  summaryPairs.forEach(([k, v]) => {
    const r = totalsWs.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    r.height = 21;
  });

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
