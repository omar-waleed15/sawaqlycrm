import puppeteer from 'puppeteer-core';
import { getChromeExecutablePath } from '../chromeLocator';
import { ClientMonthlyReportData, FetchedImageAsset } from './reportData';

export class PdfChromeUnavailableError extends Error {
  code = 'PDF_CHROME_UNAVAILABLE';
  constructor(message = 'Chrome/Chromium executable not found for server-side PDF generation') {
    super(message);
    this.name = 'PdfChromeUnavailableError';
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toImgSrc(asset: FetchedImageAsset | null): string | null {
  if (!asset) return null;
  return `data:${asset.mimeType};base64,${asset.buffer.toString('base64')}`;
}

/**
 * Render a self-contained A4-ready HTML document for a client's monthly report.
 */
export function renderClientMonthlyReportHtml(data: ClientMonthlyReportData): string {
  const isAr = data.lang === 'ar';
  const L = data.labels;
  const metaSrc = toImgSrc(data.images.metaInsights);
  const adsSrc = toImgSrc(data.images.adsScreenshot);
  const logoSrc = toImgSrc(data.images.logo);

  const cardColors: Record<string, string> = {
    posts: '#4F46E5',
    reels: '#9333EA',
    stories: '#EC4899',
    photos: '#0D9488',
  };

  const deliverableCards = data.deliverables
    .map((d) => {
      const pct = d.completionPct !== null ? Math.min(d.completionPct, 100) : d.published > 0 ? 100 : 0;
      const barColor = cardColors[d.key] || '#1D61E7';
      return `
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(d.label)}</div>
          <div class="kpi-value">
            ${d.published}${d.target > 0 ? `<span class="kpi-target"> / ${d.target}</span>` : ''}
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;background:${barColor};"></div>
          </div>
          <div class="kpi-sub">
            ${d.completionPct !== null ? `${d.completionPct}%` : escapeHtml(L.noTargetSet)}
          </div>
        </div>`;
    })
    .join('');

  const tableRows = data.deliverables
    .map(
      (d) => `
      <tr>
        <td class="bold">${escapeHtml(d.label)}</td>
        <td class="center">${d.target}</td>
        <td class="center bold">${d.published}</td>
        <td class="center">${d.variance > 0 ? `+${d.variance}` : d.variance}</td>
        <td class="center">${d.completionPct !== null ? `${d.completionPct}%` : escapeHtml(L.noTargetSet)}</td>
      </tr>`
    )
    .join('');

  const totalVariance = data.totals.published - data.totals.target;

  return `<!DOCTYPE html>
<html lang="${data.lang}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(L.reportTitle)} - ${escapeHtml(data.client.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding: 20px 24px;
      border-radius: 14px;
      background: linear-gradient(135deg, #1D61E7 0%, #4F46E5 100%);
      color: #FFFFFF;
      margin-bottom: 20px;
    }
    .header-left { display: flex; align-items: center; gap: 14px; }
    .logo {
      width: 52px;
      height: 52px;
      border-radius: 12px;
      object-fit: cover;
      background: #FFFFFF;
      padding: 2px;
    }
    .title { font-size: 20px; font-weight: 800; margin: 0 0 4px 0; }
    .subtitle { font-size: 13px; opacity: 0.92; margin: 0; }
    .badge {
      display: inline-block;
      background: rgba(255,255,255,0.18);
      border: 1px solid rgba(255,255,255,0.35);
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }
    .section-title {
      font-size: 14px;
      font-weight: 800;
      color: #1E293B;
      margin: 20px 0 10px 0;
      padding-bottom: 6px;
      border-bottom: 2px solid #E2E8F0;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(${Math.min(data.deliverables.length, 4)}, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi-card {
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 14px;
      background: #F8FAFC;
    }
    .kpi-label { font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 6px; }
    .kpi-value { font-size: 22px; font-weight: 800; color: #0F172A; }
    .kpi-target { font-size: 13px; font-weight: 600; color: #64748B; }
    .progress-track {
      height: 6px;
      border-radius: 999px;
      background: #E2E8F0;
      overflow: hidden;
      margin: 8px 0 6px 0;
    }
    .progress-fill { height: 100%; border-radius: 999px; }
    .kpi-sub { font-size: 11px; color: #64748B; font-weight: 600; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 18px;
      font-size: 12px;
    }
    th, td {
      border: 1px solid #E2E8F0;
      padding: 9px 12px;
    }
    th {
      background: #1E293B;
      color: #FFFFFF;
      font-weight: 700;
    }
    tr.total-row td {
      background: #F1F5F9;
      font-weight: 800;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .perf-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin-bottom: 18px;
    }
    .perf-box {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 10px;
      text-align: center;
      background: #FFFFFF;
    }
    .perf-box .lbl { font-size: 10px; color: #64748B; font-weight: 700; margin-bottom: 4px; }
    .perf-box .val { font-size: 15px; font-weight: 800; color: #0F172A; }
    .visuals-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
      margin-bottom: 18px;
    }
    .visual-card {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 10px;
      background: #F8FAFC;
      page-break-inside: avoid;
    }
    .visual-card .v-title { font-size: 12px; font-weight: 700; margin-bottom: 8px; color: #334155; }
    .visual-card img { width: 100%; max-height: 240px; object-fit: contain; border-radius: 6px; background: #FFF; }
    .notes-box {
      border: 1px solid #FDE68A;
      background: #FFFBEB;
      border-radius: 10px;
      padding: 14px;
      font-size: 12px;
      white-space: pre-wrap;
      color: #334155;
      page-break-inside: avoid;
    }
    .footer {
      margin-top: 20px;
      font-size: 10px;
      color: #94A3B8;
      text-align: center;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      ${logoSrc ? `<img class="logo" src="${logoSrc}" alt="Logo" />` : ''}
      <div>
        <h1 class="title">${escapeHtml(L.reportTitle)}</h1>
        <p class="subtitle">
          ${escapeHtml(data.client.name)}${data.client.company ? ` — ${escapeHtml(data.client.company)}` : ''} · ${escapeHtml(data.monthLabel)}
        </p>
      </div>
    </div>
    <span class="badge">${escapeHtml(data.hasSavedReport ? L.sourceSavedReport : L.sourceContentHubFallback)}</span>
  </div>

  <div class="section-title">${escapeHtml(L.deliverablesSection)}</div>
  <div class="kpi-grid">${deliverableCards}</div>

  <table>
    <thead>
      <tr>
        <th style="text-align:${isAr ? 'right' : 'left'}">${escapeHtml(L.deliverableType)}</th>
        <th class="center">${escapeHtml(L.target)}</th>
        <th class="center">${escapeHtml(L.published)}</th>
        <th class="center">${escapeHtml(L.difference)}</th>
        <th class="center">${escapeHtml(L.completionRate)}</th>
      </tr>
    </thead>
    <tbody>
      ${tableRows}
      <tr class="total-row">
        <td>${escapeHtml(L.total)}</td>
        <td class="center">${data.totals.target}</td>
        <td class="center">${data.totals.published}</td>
        <td class="center">${totalVariance > 0 ? `+${totalVariance}` : totalVariance}</td>
        <td class="center">${data.totals.completionPct !== null ? `${data.totals.completionPct}%` : escapeHtml(L.noTargetSet)}</td>
      </tr>
    </tbody>
  </table>

  <div class="section-title">${escapeHtml(L.performanceSection)}</div>
  <div class="perf-grid">
    <div class="perf-box"><div class="lbl">${escapeHtml(L.adSpend)}</div><div class="val">${data.metrics.ad_spend.toLocaleString()}</div></div>
    <div class="perf-box"><div class="lbl">${escapeHtml(L.roas)}</div><div class="val">${data.metrics.roas ? `${data.metrics.roas}x` : '0x'}</div></div>
    <div class="perf-box"><div class="lbl">${escapeHtml(L.views)}</div><div class="val">${data.metrics.views.toLocaleString()}</div></div>
    <div class="perf-box"><div class="lbl">${escapeHtml(L.interactions)}</div><div class="val">${data.metrics.interactions.toLocaleString()}</div></div>
    <div class="perf-box"><div class="lbl">${escapeHtml(L.messages)}</div><div class="val">${data.metrics.messages.toLocaleString()}</div></div>
  </div>

  ${
    metaSrc || adsSrc
      ? `<div class="section-title">${escapeHtml(L.visualsSection)}</div>
         <div class="visuals-grid">
           ${metaSrc ? `<div class="visual-card"><div class="v-title">${escapeHtml(L.metaInsights)}</div><img src="${metaSrc}" /></div>` : ''}
           ${adsSrc ? `<div class="visual-card"><div class="v-title">${escapeHtml(L.adsScreenshot)}</div><img src="${adsSrc}" /></div>` : ''}
         </div>`
      : ''
  }

  <div class="section-title">${escapeHtml(L.notesSection)}</div>
  <div class="notes-box">${escapeHtml(data.notes || L.noNotes)}</div>

  <div class="footer">${escapeHtml(L.generatedAt)}: ${escapeHtml(data.generatedAtLabel)} · Sawaqly CRM</div>
</body>
</html>`;
}

/**
 * Generate an A4 PDF Buffer via Puppeteer + Chrome/Chromium.
 */
export async function generateClientMonthlyPdf(
  data: ClientMonthlyReportData
): Promise<Buffer> {
  const chromePath = getChromeExecutablePath();
  if (!chromePath) {
    throw new PdfChromeUnavailableError();
  }

  const html = renderClientMonthlyReportHtml(data);
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
    });
    return Buffer.from(pdfBuffer);
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
