import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature, requireFeature } from '../middleware/featureAccess';
import multer from 'multer';
import { calculateMonthlyDeliverables, calculateMonthlySocialMetricsSummary } from '../lib/report_deliverables';
import { populateDynamicDeliverables } from '../lib/deliverables';
import {
  buildAllClientsMonthlyReportData,
  buildClientMonthlyReportData,
  normalizeReportMonth,
} from '../services/reportExporters/reportData';
import {
  generateAllClientsMonthlyExcel,
  generateClientMonthlyExcel,
} from '../services/reportExporters/excelExporter';
import { generateClientMonthlyWord } from '../services/reportExporters/wordExporter';
import {
  generateClientMonthlyPdf,
  PdfChromeUnavailableError,
  renderClientMonthlyReportHtml,
} from '../services/reportExporters/pdfExporter';
import { ReportLang } from '../services/reportExporters/labels';
import {
  ALL_OUTSTAND_METRIC_IDS,
  METRIC_CATEGORIES,
  OUTSTAND_METRICS_CATALOG,
  REPORT_PRESETS,
  REPORT_SECTIONS_CATALOG,
} from '../services/reportExporters/outstandMetricCatalog';
import {
  assembleCustomReport,
  AssembledCustomReport,
  CustomReportConfig,
} from '../services/reportExporters/customReportAssembler';
import {
  generateCustomReportPdf,
  renderCustomReportHtml,
} from '../services/reportExporters/customHtmlPdfExporter';
import { generateCustomReportExcel } from '../services/reportExporters/customExcelExporter';
import { generateCustomReportWord } from '../services/reportExporters/customWordExporter';
import { generateCustomReportCsv } from '../services/reportExporters/customCsvExporter';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit for images/screenshots
});

// Role/Feature access control for reports
const reportsManagerOnly = requireAnyFeature(['reports', 'closed_clients.tab.report', 'closed_clients.tab.overview']);
const dailyReportsAccess = requireFeature('reports.tab.daily');

// Helper to upload buffer to Supabase storage 'attachments'
async function uploadToStorage(buffer: Buffer, originalName: string, mimeType: string, folder: string): Promise<string> {
  const sanitizedName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `reports/${folder}/${Date.now()}_${sanitizedName}`;

  const { error: uploadError } = await supabaseAdmin.storage
    .from('attachments')
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Failed to upload to storage: ${uploadError.message}`);
  }

  const { data: urlData } = supabaseAdmin.storage
    .from('attachments')
    .getPublicUrl(storagePath);

  return urlData.publicUrl;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. DAILY REPORTS & LOGS
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/reports/daily — Fetch clients with daily logs for a given date
router.get('/daily', authMiddleware, dailyReportsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const targetDate = req.query.date ? String(req.query.date) : new Date().toISOString().substring(0, 10);
    const clientId = req.query.clientId ? String(req.query.clientId) : null;

    // 1. Fetch closed clients (won only)
    let clientQuery = supabaseAdmin
      .from('clients')
      .select('id, name, company, email, phone, status, pipeline_stage, num_posts, num_reels, num_stories, num_photos, logo_url, created_at')
      .eq('pipeline_stage', 'won')
      .order('name', { ascending: true });

    if (clientId) {
      clientQuery = clientQuery.eq('id', clientId);
    }

    const { data: clients, error: clientErr } = await clientQuery;
    if (clientErr) {
      res.status(500).json({ error: clientErr.message });
      return;
    }

    // 2. Fetch logs for this date from client_daily_logs
    let logsQuery = supabaseAdmin
      .from('client_daily_logs')
      .select('*')
      .eq('log_date', targetDate)
      .order('created_at', { ascending: true });

    if (clientId) {
      logsQuery = logsQuery.eq('client_id', clientId);
    }

    const { data: rawLogs, error: logsErr } = await logsQuery;

    // If client_daily_logs table doesn't exist yet, return clients with empty logs gracefully
    if (logsErr && logsErr.code === 'PGRST205') {
      const emptyClients = (clients || []).map((c: any) => ({
        ...c,
        logs: [],
      }));
      res.json({ date: targetDate, clients: emptyClients, totalLogs: 0, pendingMigration: true });
      return;
    }

    if (logsErr) {
      res.status(500).json({ error: logsErr.message });
      return;
    }

    // 3. Fetch author profiles to attach user info
    const authorIds = Array.from(new Set((rawLogs || []).map((l: any) => l.author_id).filter(Boolean)));
    let authorMap: Record<string, any> = {};

    if (authorIds.length > 0) {
      const { data: authors } = await supabaseAdmin
        .from('profiles')
        .select('id, name, avatar_url, role')
        .in('id', authorIds);

      (authors || []).forEach((a: any) => {
        authorMap[a.id] = a;
      });
    }

    // Format logs with author details
    const formattedLogs = (rawLogs || []).map((l: any) => ({
      ...l,
      author: authorMap[l.author_id] || { id: l.author_id, name: 'Team Member', role: 'member' },
    }));

    // Attach logs to each client
    const logsByClient: Record<string, any[]> = {};
    formattedLogs.forEach((log: any) => {
      if (!logsByClient[log.client_id]) {
        logsByClient[log.client_id] = [];
      }
      logsByClient[log.client_id].push(log);
    });

    const populatedClients = await populateDynamicDeliverables(clients || []);

    const clientsWithLogs = populatedClients.map((c: any) => ({
      ...c,
      logs: logsByClient[c.id] || [],
    }));

    res.json({
      date: targetDate,
      clients: clientsWithLogs,
      totalLogs: formattedLogs.length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch daily reports' });
  }
});

// POST /api/reports/daily — Insert a new daily log under a client
router.post('/daily', authMiddleware, dailyReportsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { client_id, content, category, log_date } = req.body;

  if (!client_id || !content || !content.trim()) {
    res.status(400).json({ error: 'Client ID and log content are required' });
    return;
  }

  const authorId = req.user!.id;
  const dateVal = log_date || new Date().toISOString().substring(0, 10);
  const catVal = category || 'general';

  try {
    const { data: newLog, error } = await supabaseAdmin
      .from('client_daily_logs')
      .insert({
        client_id,
        author_id: authorId,
        content: content.trim(),
        category: catVal,
        log_date: dateVal,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Attach author info
    const { data: author } = await supabaseAdmin
      .from('profiles')
      .select('id, name, avatar_url, role')
      .eq('id', authorId)
      .maybeSingle();

    res.status(201).json({
      log: {
        ...newLog,
        author: author || { id: authorId, name: req.user!.email, role: req.user!.role },
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to insert daily log' });
  }
});

// PUT /api/reports/daily/:id — Edit an existing daily log
router.put('/daily/:id', authMiddleware, dailyReportsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { content, category } = req.body;

  try {
    // Check permission: author or admin (owner / team_leader)
    const { data: existingLog, error: fetchErr } = await supabaseAdmin
      .from('client_daily_logs')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existingLog) {
      res.status(404).json({ error: 'Log not found' });
      return;
    }

    const isOwnerOrLeader = ['owner', 'team_leader'].includes(req.user!.role);
    if (!isOwnerOrLeader && existingLog.author_id !== req.user!.id) {
      res.status(403).json({ error: 'You can only edit your own logs' });
      return;
    }

    const updates: any = { updated_at: new Date().toISOString() };
    if (content !== undefined) updates.content = content.trim();
    if (category !== undefined) updates.category = category;

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('client_daily_logs')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (updateErr) {
      res.status(500).json({ error: updateErr.message });
      return;
    }

    const { data: author } = await supabaseAdmin
      .from('profiles')
      .select('id, name, avatar_url, role')
      .eq('id', updated.author_id)
      .maybeSingle();

    res.json({
      log: {
        ...updated,
        author: author || { id: updated.author_id, name: 'Team Member', role: 'member' },
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update daily log' });
  }
});

// DELETE /api/reports/daily/:id — Delete a daily log
router.delete('/daily/:id', authMiddleware, dailyReportsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const { data: existingLog, error: fetchErr } = await supabaseAdmin
      .from('client_daily_logs')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existingLog) {
      res.status(404).json({ error: 'Log not found' });
      return;
    }

    const isOwnerOrLeader = ['owner', 'team_leader'].includes(req.user!.role);
    if (!isOwnerOrLeader && existingLog.author_id !== req.user!.id) {
      res.status(403).json({ error: 'You can only delete your own logs' });
      return;
    }

    const { error: delErr } = await supabaseAdmin
      .from('client_daily_logs')
      .delete()
      .eq('id', id);

    if (delErr) {
      res.status(500).json({ error: delErr.message });
      return;
    }

    res.json({ success: true, message: 'Log deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete daily log' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. MONTHLY REPORTS
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/reports/monthly — Fetch monthly reports for all clients for a specific month
router.get('/monthly', authMiddleware, reportsManagerOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const targetMonth = req.query.month ? String(req.query.month).substring(0, 7) : new Date().toISOString().substring(0, 7);
    const reportMonthDate = `${targetMonth}-01`;

    // 1. Fetch closed clients (won only)
    const { data: clients, error: clientErr } = await supabaseAdmin
      .from('clients')
      .select('id, name, company, email, phone, status, pipeline_stage, num_posts, num_reels, num_stories, num_photos, logo_url, created_at')
      .eq('pipeline_stage', 'won')
      .order('name', { ascending: true });

    if (clientErr) {
      res.status(500).json({ error: clientErr.message });
      return;
    }

    // 2. Fetch reports for this month
    const { data: reports, error: reportErr } = await supabaseAdmin
      .from('client_reports')
      .select('*')
      .eq('report_month', reportMonthDate);

    if (reportErr && reportErr.code !== 'PGRST205') {
      res.status(500).json({ error: reportErr.message });
      return;
    }

    const reportByClient: Record<string, any> = {};
    (reports || []).forEach((r: any) => {
      reportByClient[r.client_id] = r;
    });

    // 3. Map clients with report data (and compute auto deliverables counts)
    const clientsWithReports = await Promise.all(
      (clients || []).map(async (c: any) => {
        const rep = reportByClient[c.id] || null;
        let autoCounts = { num_posts: 0, num_reels: 0, num_stories: 0, num_photos: 0 };
        try {
          autoCounts = await calculateMonthlyDeliverables(c.id, targetMonth);
        } catch {
          // Ignore auto count failure
        }

        return {
          ...c,
          report: rep
            ? {
                ...rep,
                // Only fall back to autoCounts if report column is null/undefined, preserving explicit 0s
                num_posts: rep.num_posts ?? autoCounts.num_posts,
                num_reels: rep.num_reels ?? autoCounts.num_reels,
                num_stories: rep.num_stories ?? autoCounts.num_stories,
                num_photos: rep.num_photos ?? autoCounts.num_photos,
                auto_counts: autoCounts,
              }
            : null,
          auto_counts: autoCounts,
        };
      })
    );

    res.json({
      month: targetMonth,
      clients: clientsWithReports,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch monthly reports' });
  }
});

async function upsertClientReportSafely(payload: Record<string, any>) {
  const cleanPayload: Record<string, any> = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await supabaseAdmin
      .from('client_reports')
      .upsert(cleanPayload, { onConflict: 'client_id,report_month' })
      .select('*')
      .single();

    const msg = result.error?.message || '';
    const missingColMatch = msg.match(/Could not find the '([^']+)' column of 'client_reports' in the schema cache/i);
    if (missingColMatch && missingColMatch[1] && missingColMatch[1] in cleanPayload) {
      delete cleanPayload[missingColMatch[1]];
      continue;
    }
    return result;
  }

  return supabaseAdmin
    .from('client_reports')
    .upsert(cleanPayload, { onConflict: 'client_id,report_month' })
    .select('*')
    .single();
}

// POST /api/reports/monthly — Create or update a client monthly report (supports multipart file uploads)
router.post(
  '/monthly',
  authMiddleware,
  reportsManagerOnly,
  upload.fields([
    { name: 'meta_insights_file', maxCount: 1 },
    { name: 'ads_screenshot_file', maxCount: 1 },
  ]),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const {
        client_id,
        report_month,
        num_posts,
        num_reels,
        num_stories,
        num_photos,
        views,
        interactions,
        messages,
        ad_spend,
        roas,
        notes,
        meta_insights_image_url: existingMetaUrl,
        ads_screenshot_url: existingAdsUrl,
      } = req.body;

      if (!client_id || !report_month) {
        res.status(400).json({ error: 'Client ID and report month (YYYY-MM) are required' });
        return;
      }

      const ym = String(report_month).substring(0, 7);
      const reportDate = `${ym}-01`;

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

      let metaInsightsUrl = existingMetaUrl || null;
      let adsScreenshotUrl = existingAdsUrl || null;

      // Handle Meta Insights image upload
      if (files?.['meta_insights_file']?.[0]) {
        const file = files['meta_insights_file'][0];
        metaInsightsUrl = await uploadToStorage(
          file.buffer,
          file.originalname,
          file.mimetype,
          `meta_insights/${client_id}`
        );
      }

      // Handle Ads Screenshot image upload
      if (files?.['ads_screenshot_file']?.[0]) {
        const file = files['ads_screenshot_file'][0];
        adsScreenshotUrl = await uploadToStorage(
          file.buffer,
          file.originalname,
          file.mimetype,
          `ads_screenshots/${client_id}`
        );
      }

      // Prepare upsert payload (preserve fields managed in ClosedClientReport when omitted)
      const payload: any = {
        client_id,
        report_month: reportDate,
        num_posts: num_posts !== undefined && num_posts !== '' ? parseInt(num_posts, 10) : 0,
        num_reels: num_reels !== undefined && num_reels !== '' ? parseInt(num_reels, 10) : 0,
        num_stories: num_stories !== undefined && num_stories !== '' ? parseInt(num_stories, 10) : 0,
        meta_insights_image_url: metaInsightsUrl,
        ads_screenshot_url: adsScreenshotUrl,
        ad_spend: ad_spend !== undefined && ad_spend !== '' ? parseFloat(ad_spend) : 0,
        roas: roas !== undefined && roas !== '' ? parseFloat(roas) : 0,
        notes: notes || null,
        created_by: req.user!.id,
        updated_at: new Date().toISOString(),
      };
      if (num_photos !== undefined && num_photos !== '') {
        payload.num_photos = parseInt(num_photos, 10);
      }
      if (views !== undefined && views !== '') {
        payload.views = parseInt(views, 10);
      }
      if (interactions !== undefined && interactions !== '') {
        payload.interactions = parseInt(interactions, 10);
      }
      if (messages !== undefined && messages !== '') {
        payload.messages = parseInt(messages, 10);
      }

      const { data, error } = await upsertClientReportSafely(payload);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.status(201).json({ report: data });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save monthly report' });
    }
  }
);

// POST /api/reports/monthly/sync-outstand — Pulls metrics & post counts from Outstand into client_reports
router.post('/monthly/sync-outstand', authMiddleware, reportsManagerOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  const { client_id, report_month } = req.body;
  if (!client_id || !report_month) {
    res.status(400).json({ error: 'client_id and report_month (YYYY-MM) are required' });
    return;
  }

  try {
    const ym = String(report_month).substring(0, 7);
    const reportDate = `${ym}-01`;
    const summary = await calculateMonthlySocialMetricsSummary(String(client_id), ym, true);
    const nowIso = new Date().toISOString();

    const { data: existing } = await supabaseAdmin
      .from('client_reports')
      .select('*')
      .eq('client_id', client_id)
      .eq('report_month', reportDate)
      .maybeSingle();

    const payload: Record<string, any> = {
      client_id,
      report_month: reportDate,
      views: summary.views,
      interactions: summary.interactions,
      messages: summary.messages,
      num_posts: summary.num_posts,
      num_reels: summary.num_reels,
      num_stories: summary.num_stories,
      num_photos: summary.num_photos,
      follower_growth: summary.follower_growth,
      followers_total: summary.followers_total,
      reach: summary.reach,
      likes: summary.likes,
      comments_count: summary.comments_count,
      shares_count: summary.shares_count,
      saves_count: summary.saves_count,
      synced_from_outstand_at: nowIso,
      sync_source: existing?.ad_spend ? 'hybrid' : 'outstand_auto',
      updated_at: nowIso,
    };

    const { data: report, error } = await upsertClientReportSafely(payload);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ report, summary });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to sync monthly report from Outstand' });
  }
});

function buildAttachmentDisposition(baseName: string, ext: string): string {
  const asciiFallback =
    baseName
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'client_report';
  const utf8Name = encodeURIComponent(`${baseName}.${ext}`);
  return `attachment; filename="${asciiFallback}.${ext}"; filename*=UTF-8''${utf8Name}`;
}

// GET /api/reports/monthly/export-all — Export all closed clients monthly summary (.xlsx)
router.get(
  '/monthly/export-all',
  authMiddleware,
  reportsManagerOnly,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const month = normalizeReportMonth(req.query.month ? String(req.query.month) : undefined);
      const lang: ReportLang = req.query.lang === 'ar' ? 'ar' : 'en';

      const data = await buildAllClientsMonthlyReportData(month, lang);
      const buffer = await generateAllClientsMonthlyExcel(data);

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        buildAttachmentDisposition(`monthly_reports_${month}`, 'xlsx')
      );
      res.send(buffer);
    } catch (err: any) {
      console.error('Failed to export all monthly reports:', err);
      res.status(500).json({ error: err.message || 'Failed to export monthly summary' });
    }
  }
);

// GET /api/reports/monthly/:clientId/export — Export single client monthly report (xlsx, docx, pdf, html)
router.get(
  '/monthly/:clientId/export',
  authMiddleware,
  reportsManagerOnly,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const clientId = String(req.params.clientId);
      const month = normalizeReportMonth(req.query.month ? String(req.query.month) : undefined);
      const format = String(req.query.format || 'pdf').toLowerCase();
      const lang: ReportLang = req.query.lang === 'ar' ? 'ar' : 'en';

      if (!['xlsx', 'docx', 'pdf', 'html'].includes(format)) {
        res.status(400).json({ error: 'Unsupported export format. Use xlsx, docx, or pdf.' });
        return;
      }

      const includeImages = format !== 'xlsx';
      const data = await buildClientMonthlyReportData(clientId, month, lang, includeImages);
      const fileBase = `${data.client.name}_${month}`;

      if (format === 'xlsx') {
        const buffer = await generateClientMonthlyExcel(data);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'xlsx'));
        res.send(buffer);
        return;
      }

      if (format === 'docx') {
        const buffer = await generateClientMonthlyWord(data);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'docx'));
        res.send(buffer);
        return;
      }

      if (format === 'html') {
        const html = renderClientMonthlyReportHtml(data);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
        return;
      }

      // format === 'pdf'
      try {
        const buffer = await generateClientMonthlyPdf(data);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'pdf'));
        res.send(buffer);
      } catch (pdfErr: any) {
        if (pdfErr instanceof PdfChromeUnavailableError) {
          res.status(503).json({
            code: pdfErr.code,
            error: pdfErr.message,
          });
          return;
        }
        throw pdfErr;
      }
    } catch (err: any) {
      if (err.message === 'Client not found') {
        res.status(404).json({ error: 'Client not found' });
        return;
      }
      console.error('Failed to export client monthly report:', err);
      res.status(500).json({ error: err.message || 'Failed to export client monthly report' });
    }
  }
);

// DELETE /api/reports/monthly/:id — Delete a monthly report
router.delete('/monthly/:id', authMiddleware, reportsManagerOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const { error } = await supabaseAdmin
      .from('client_reports')
      .delete()
      .eq('id', id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: 'Monthly report deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete monthly report' });
  }
});

// POST /api/reports/upload — Direct standalone upload for report images
router.post(
  '/upload',
  authMiddleware,
  reportsManagerOnly,
  upload.single('file'),
  async (req: AuthRequest, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }

    try {
      const folder = req.body.folder || 'general';
      const url = await uploadToStorage(req.file.buffer, req.file.originalname, req.file.mimetype, folder);
      res.json({ url });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to upload image' });
    }
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// 3. CUSTOM OUTSTAND REPORT BUILDER (Modular Selectable Metrics & Multi-Export)
// ═══════════════════════════════════════════════════════════════════════════

const customReportAccess = requireAnyFeature(['reports.tab.custom', 'closed_clients.tab.report']);
const customReportWriteOnly = requireAnyFeature(['reports.tab.custom', 'closed_clients.tab.report']);

function isMissingCustomReportsTable(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  // Only a missing table; other errors that mention it (e.g. constraint violations) are real errors.
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    (msg.includes('client_custom_reports') && (msg.includes('schema cache') || msg.includes('does not exist')))
  );
}

// GET /api/reports/custom/catalog — Full selectable Outstand metric registry & built-in presets
router.get('/custom/catalog', authMiddleware, customReportAccess, (_req: AuthRequest, res: Response): void => {
  res.json({
    categories: METRIC_CATEGORIES,
    metrics: OUTSTAND_METRICS_CATALOG,
    sections: REPORT_SECTIONS_CATALOG,
    presets: REPORT_PRESETS,
    allMetricIds: ALL_OUTSTAND_METRIC_IDS,
  });
});

// POST /api/reports/custom/preview — Assemble selected Outstand & CRM metrics for live preview
router.post('/custom/preview', authMiddleware, customReportAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const config = req.body as CustomReportConfig;
    if (!config?.clientId) {
      res.status(400).json({ error: 'clientId is required' });
      return;
    }
    const report = await assembleCustomReport(config);
    res.json({ report });
  } catch (err: any) {
    res.status(err?.message === 'Client not found' ? 404 : 500).json({
      error: err?.message || 'Failed to preview custom report',
    });
  }
});

// POST /api/reports/custom/export — Multi-format export (pdf, docx, xlsx, csv, html)
router.post('/custom/export', authMiddleware, customReportAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const format = String(req.body?.format || 'pdf').toLowerCase();
    if (!['pdf', 'docx', 'xlsx', 'csv', 'html'].includes(format)) {
      res.status(400).json({ error: 'Unsupported format. Use pdf, docx, xlsx, csv, or html.' });
      return;
    }

    let reportData: AssembledCustomReport | null = null;

    if (req.body?.config?.clientId) {
      reportData = await assembleCustomReport(req.body.config as CustomReportConfig);
    } else if (req.body?.savedReportId) {
      const { data: saved, error } = await supabaseAdmin
        .from('client_custom_reports')
        .select('*')
        .eq('id', String(req.body.savedReportId))
        .single();
      if (error || !saved) {
        res.status(404).json({ error: 'Saved custom report not found' });
        return;
      }
      if (saved.snapshot_json && saved.snapshot_json.title && saved.snapshot_json.client) {
        reportData = saved.snapshot_json as AssembledCustomReport;
      } else {
        reportData = await assembleCustomReport({
          ...(saved.config_json || {}),
          clientId: saved.client_id,
          title: saved.title,
          lang: saved.language || 'en',
          since: saved.period_since,
          until: saved.period_until,
          manualMetrics: saved.manual_metrics_json || [],
        });
      }
    }

    if (!reportData) {
      res.status(400).json({ error: 'Provide either config.clientId or savedReportId' });
      return;
    }

    const ymTag = reportData.config?.reportMonth?.substring(0, 7) || reportData.config?.until?.slice(0, 10) || 'custom';
    const fileBase = `${reportData.client.name}_custom_report_${ymTag}`;

    if (format === 'xlsx') {
      const buffer = await generateCustomReportExcel(reportData);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'xlsx'));
      res.send(buffer);
      return;
    }

    if (format === 'docx') {
      const buffer = await generateCustomReportWord(reportData);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'docx'));
      res.send(buffer);
      return;
    }

    if (format === 'csv') {
      const buffer = generateCustomReportCsv(reportData);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'csv'));
      res.send(buffer);
      return;
    }

    if (format === 'html') {
      const html = renderCustomReportHtml(reportData);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'html'));
      res.send(html);
      return;
    }

    // format === 'pdf'
    try {
      const buffer = await generateCustomReportPdf(reportData);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', buildAttachmentDisposition(fileBase, 'pdf'));
      res.send(buffer);
    } catch (pdfErr: any) {
      if (pdfErr instanceof PdfChromeUnavailableError) {
        res.status(503).json({ code: pdfErr.code, error: pdfErr.message });
        return;
      }
      throw pdfErr;
    }
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to export custom report' });
  }
});

// GET /api/reports/custom — List saved custom reports & presets
router.get('/custom', authMiddleware, customReportAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    let query = supabaseAdmin
      .from('client_custom_reports')
      .select('id, client_id, title, report_month, period_since, period_until, language, is_template, config_json, manual_metrics_json, created_by, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (req.query.clientId) {
      const cid = String(req.query.clientId);
      query = query.or(`client_id.eq.${cid},is_template.eq.true`);
    }
    if (req.query.templatesOnly === 'true') {
      query = query.eq('is_template', true);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingCustomReportsTable(error)) {
        res.json({
          reports: [],
          warning: 'Run add_custom_reports.sql in Supabase SQL Editor to store saved custom reports and presets.',
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ reports: data || [] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to fetch custom reports' });
  }
});

// POST /api/reports/custom — Save a custom report snapshot or reusable template
router.post('/custom', authMiddleware, customReportWriteOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const config = req.body?.config as CustomReportConfig | undefined;
    const isTemplate = Boolean(req.body?.isTemplate);
    if (!config?.clientId && !isTemplate) {
      res.status(400).json({ error: 'config.clientId is required' });
      return;
    }

    let assembled: AssembledCustomReport | null = null;
    if (config?.clientId) {
      assembled = await assembleCustomReport(config);
    }

    const title =
      String(req.body?.title || config?.title || assembled?.title || 'Custom Report').trim();
    const reportMonth =
      config?.reportMonth?.substring(0, 7) ||
      (config?.until ? config.until.slice(0, 7) : new Date().toISOString().slice(0, 7));

    const insertRow = {
      client_id: isTemplate && !config?.clientId ? null : config?.clientId || null,
      title,
      report_month: reportMonth,
      period_since: config?.since || new Date().toISOString(),
      period_until: config?.until || new Date().toISOString(),
      language: config?.lang === 'ar' ? 'ar' : 'en',
      is_template: isTemplate,
      config_json: config || {},
      manual_metrics_json: config?.manualMetrics || [],
      snapshot_json: isTemplate ? {} : assembled || {},
      created_by: req.user!.id,
      updated_at: new Date().toISOString(),
    };

    const { data: saved, error } = await supabaseAdmin
      .from('client_custom_reports')
      .insert(insertRow)
      .select('*')
      .single();

    if (error) {
      if (isMissingCustomReportsTable(error)) {
        res.status(400).json({
          code: 'TABLE_MISSING',
          error: 'Run add_custom_reports.sql in Supabase SQL Editor first to save reports & presets.',
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    // Keep legacy Client Portal (/client) & ClientOverviewTab in sync when saving a non-template monthly snapshot
    if (!isTemplate && assembled && config?.clientId && req.body?.syncToClientPortal !== false) {
      const m = assembled.allMetricValues;
      const summaryDeliverables = await calculateMonthlyDeliverables(config.clientId, reportMonth).catch(() => ({
        num_posts: 0,
        num_reels: 0,
        num_stories: 0,
        num_photos: 0,
      }));
      await upsertClientReportSafely({
        client_id: config.clientId,
        report_month: `${reportMonth}-01`,
        views: Number(m.views ?? 0),
        interactions: Number(m.total_interactions ?? 0),
        messages: Number(m.inbound_messages_count ?? 0),
        num_posts: summaryDeliverables.num_posts,
        num_reels: summaryDeliverables.num_reels,
        num_stories: summaryDeliverables.num_stories,
        num_photos: summaryDeliverables.num_photos,
        follower_growth: Number(m.net_follower_change ?? 0),
        followers_total: Number(m.followers_count ?? 0),
        reach: Number(m.reach ?? 0),
        likes: Number(m.likes ?? 0),
        comments_count: Number(m.comments ?? 0),
        shares_count: Number(m.shares ?? 0),
        saves_count: Number(m.saves ?? 0),
        notes: assembled.notes || null,
        synced_from_outstand_at: new Date().toISOString(),
        sync_source: 'outstand_auto',
        updated_at: new Date().toISOString(),
      }).catch(() => undefined);
    }

    res.status(201).json({ report: saved });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to save custom report' });
  }
});

// DELETE /api/reports/custom/:id — Delete saved report or template
router.delete('/custom/:id', authMiddleware, customReportWriteOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { error } = await supabaseAdmin
      .from('client_custom_reports')
      .delete()
      .eq('id', String(req.params.id));
    if (error) {
      if (isMissingCustomReportsTable(error)) {
        res.status(400).json({ error: 'Run add_custom_reports.sql in Supabase first.' });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to delete custom report' });
  }
});

export default router;
