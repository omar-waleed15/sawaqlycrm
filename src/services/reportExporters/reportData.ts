import { supabaseAdmin } from '../../lib/supabase';
import { calculateMonthlyDeliverables } from '../../lib/report_deliverables';
import { getReportLabels, ReportLang, ReportLabels } from './labels';

export interface DeliverableRow {
  key: 'posts' | 'reels' | 'stories' | 'photos';
  label: string;
  target: number;
  published: number;
  variance: number;
  completionPct: number | null;
}

export interface FetchedImageAsset {
  buffer: Buffer;
  mimeType: string;
  docxType: 'png' | 'jpg' | 'gif' | 'bmp' | null;
  url: string;
}

export interface ClientMonthlyReportData {
  lang: ReportLang;
  labels: ReportLabels;
  month: string;
  monthLabel: string;
  generatedAtLabel: string;
  hasSavedReport: boolean;
  client: {
    id: string;
    name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    logo_url: string | null;
  };
  deliverables: DeliverableRow[];
  totals: {
    target: number;
    published: number;
    completionPct: number | null;
  };
  metrics: {
    ad_spend: number;
    roas: number;
    views: number;
    interactions: number;
    messages: number;
  };
  notes: string | null;
  images: {
    logo: FetchedImageAsset | null;
    metaInsights: FetchedImageAsset | null;
    adsScreenshot: FetchedImageAsset | null;
  };
}

export interface AllClientsMonthlyRow {
  clientId: string;
  name: string;
  company: string | null;
  hasSavedReport: boolean;
  postsTarget: number;
  postsPublished: number;
  reelsTarget: number;
  reelsPublished: number;
  storiesTarget: number;
  storiesPublished: number;
  photosTarget: number;
  photosPublished: number;
  totalTarget: number;
  totalPublished: number;
  completionPct: number | null;
  adSpend: number;
  roas: number;
  views: number;
  interactions: number;
  messages: number;
  notes: string | null;
}

export interface AllClientsMonthlyReportData {
  lang: ReportLang;
  labels: ReportLabels;
  month: string;
  monthLabel: string;
  generatedAtLabel: string;
  rows: AllClientsMonthlyRow[];
  totals: {
    totalClients: number;
    readyReports: number;
    pendingReports: number;
    postsTarget: number;
    postsPublished: number;
    reelsTarget: number;
    reelsPublished: number;
    storiesTarget: number;
    storiesPublished: number;
    adSpend: number;
  };
}

export function normalizeReportMonth(rawMonth?: string): string {
  const trimmed = String(rawMonth || '').trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) {
    return trimmed.substring(0, 7);
  }
  return new Date().toISOString().substring(0, 7);
}

export function formatMonthDisplay(ym: string, lang: ReportLang): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function calcCompletionPct(published: number, target: number): number | null {
  if (target <= 0) return null;
  return Math.round((published / target) * 100);
}

function detectDocxImageType(mimeType: string): 'png' | 'jpg' | 'gif' | 'bmp' | null {
  const m = mimeType.toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('gif')) return 'gif';
  if (m.includes('bmp')) return 'bmp';
  return null;
}

async function fetchImageAsset(url?: string | null): Promise<FetchedImageAsset | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 10 * 1024 * 1024) {
      return null;
    }

    return {
      buffer: Buffer.from(arrayBuf),
      mimeType: contentType.split(';')[0].trim(),
      docxType: detectDocxImageType(contentType),
      url,
    };
  } catch {
    return null;
  }
}

export function buildDeliverablesList(
  client: Record<string, any>,
  counts: { num_posts: number; num_reels: number; num_stories: number; num_photos: number },
  labels: ReportLabels
): DeliverableRow[] {
  const rows: DeliverableRow[] = [
    {
      key: 'posts',
      label: labels.posts,
      target: Number(client.num_posts || 0),
      published: Number(counts.num_posts || 0),
      variance: Number(counts.num_posts || 0) - Number(client.num_posts || 0),
      completionPct: calcCompletionPct(Number(counts.num_posts || 0), Number(client.num_posts || 0)),
    },
    {
      key: 'reels',
      label: labels.reels,
      target: Number(client.num_reels || 0),
      published: Number(counts.num_reels || 0),
      variance: Number(counts.num_reels || 0) - Number(client.num_reels || 0),
      completionPct: calcCompletionPct(Number(counts.num_reels || 0), Number(client.num_reels || 0)),
    },
    {
      key: 'stories',
      label: labels.stories,
      target: Number(client.num_stories || 0),
      published: Number(counts.num_stories || 0),
      variance: Number(counts.num_stories || 0) - Number(client.num_stories || 0),
      completionPct: calcCompletionPct(Number(counts.num_stories || 0), Number(client.num_stories || 0)),
    },
  ];

  const photosTarget = Number(client.num_photos || 0);
  const photosPublished = Number(counts.num_photos || 0);
  if (photosTarget > 0 || photosPublished > 0) {
    rows.push({
      key: 'photos',
      label: labels.photos,
      target: photosTarget,
      published: photosPublished,
      variance: photosPublished - photosTarget,
      completionPct: calcCompletionPct(photosPublished, photosTarget),
    });
  }

  return rows;
}

/**
 * Assemble complete monthly report payload for a single client.
 */
export async function buildClientMonthlyReportData(
  clientId: string,
  rawMonth: string,
  lang: ReportLang,
  includeImages = true
): Promise<ClientMonthlyReportData> {
  const month = normalizeReportMonth(rawMonth);
  const reportMonthDate = `${month}-01`;
  const labels = getReportLabels(lang);

  const [{ data: client, error: clientErr }, { data: report, error: reportErr }, autoCounts] =
    await Promise.all([
      supabaseAdmin
        .from('clients')
        .select('id, name, company, email, phone, logo_url, num_posts, num_reels, num_stories, num_photos')
        .eq('id', clientId)
        .single(),
      supabaseAdmin
        .from('client_reports')
        .select('*')
        .eq('client_id', clientId)
        .eq('report_month', reportMonthDate)
        .maybeSingle(),
      calculateMonthlyDeliverables(clientId, month),
    ]);

  if (clientErr || !client) {
    throw new Error('Client not found');
  }
  if (reportErr && reportErr.code !== 'PGRST205') {
    throw new Error(reportErr.message);
  }

  const counts = {
    num_posts: report ? Number(report.num_posts ?? autoCounts.num_posts) : autoCounts.num_posts,
    num_reels: report ? Number(report.num_reels ?? autoCounts.num_reels) : autoCounts.num_reels,
    num_stories: report ? Number(report.num_stories ?? autoCounts.num_stories) : autoCounts.num_stories,
    num_photos: report ? Number(report.num_photos ?? autoCounts.num_photos) : autoCounts.num_photos,
  };

  const deliverables = buildDeliverablesList(client, counts, labels);
  const totalTarget = deliverables.reduce((s, d) => s + d.target, 0);
  const totalPublished = deliverables.reduce((s, d) => s + d.published, 0);

  const [logoImg, metaImg, adsImg] = includeImages
    ? await Promise.all([
        fetchImageAsset(client.logo_url),
        fetchImageAsset(report?.meta_insights_image_url),
        fetchImageAsset(report?.ads_screenshot_url),
      ])
    : [null, null, null];

  return {
    lang,
    labels,
    month,
    monthLabel: formatMonthDisplay(month, lang),
    generatedAtLabel: new Date().toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    hasSavedReport: Boolean(report),
    client: {
      id: client.id,
      name: client.name,
      company: client.company || null,
      email: client.email || null,
      phone: client.phone || null,
      logo_url: client.logo_url || null,
    },
    deliverables,
    totals: {
      target: totalTarget,
      published: totalPublished,
      completionPct: calcCompletionPct(totalPublished, totalTarget),
    },
    metrics: {
      ad_spend: Number(report?.ad_spend || 0),
      roas: Number(report?.roas || 0),
      views: Number(report?.views || 0),
      interactions: Number(report?.interactions || 0),
      messages: Number(report?.messages || 0),
    },
    notes: report?.notes || null,
    images: {
      logo: logoImg,
      metaInsights: metaImg,
      adsScreenshot: adsImg,
    },
  };
}

/**
 * Assemble monthly summary payload across all won clients for a given YYYY-MM month.
 */
export async function buildAllClientsMonthlyReportData(
  rawMonth: string,
  lang: ReportLang
): Promise<AllClientsMonthlyReportData> {
  const month = normalizeReportMonth(rawMonth);
  const reportMonthDate = `${month}-01`;
  const labels = getReportLabels(lang);

  const [{ data: clients, error: clientErr }, { data: reports, error: reportErr }] =
    await Promise.all([
      supabaseAdmin
        .from('clients')
        .select('id, name, company, num_posts, num_reels, num_stories, num_photos')
        .eq('pipeline_stage', 'won')
        .order('name', { ascending: true }),
      supabaseAdmin
        .from('client_reports')
        .select('*')
        .eq('report_month', reportMonthDate),
    ]);

  if (clientErr) throw new Error(clientErr.message);
  if (reportErr && reportErr.code !== 'PGRST205') throw new Error(reportErr.message);

  const reportByClient: Record<string, any> = {};
  (reports || []).forEach((r: any) => {
    reportByClient[r.client_id] = r;
  });

  const rows: AllClientsMonthlyRow[] = await Promise.all(
    (clients || []).map(async (c: any) => {
      const rep = reportByClient[c.id] || null;
      const autoCounts = await calculateMonthlyDeliverables(c.id, month).catch(() => ({
        num_posts: 0,
        num_reels: 0,
        num_stories: 0,
        num_photos: 0,
      }));

      const postsPublished = rep ? Number(rep.num_posts ?? autoCounts.num_posts) : autoCounts.num_posts;
      const reelsPublished = rep ? Number(rep.num_reels ?? autoCounts.num_reels) : autoCounts.num_reels;
      const storiesPublished = rep ? Number(rep.num_stories ?? autoCounts.num_stories) : autoCounts.num_stories;
      const photosPublished = rep ? Number(rep.num_photos ?? autoCounts.num_photos) : autoCounts.num_photos;

      const postsTarget = Number(c.num_posts || 0);
      const reelsTarget = Number(c.num_reels || 0);
      const storiesTarget = Number(c.num_stories || 0);
      const photosTarget = Number(c.num_photos || 0);

      const totalTarget = postsTarget + reelsTarget + storiesTarget + photosTarget;
      const totalPublished = postsPublished + reelsPublished + storiesPublished + photosPublished;

      return {
        clientId: c.id,
        name: c.name,
        company: c.company || null,
        hasSavedReport: Boolean(rep),
        postsTarget,
        postsPublished,
        reelsTarget,
        reelsPublished,
        storiesTarget,
        storiesPublished,
        photosTarget,
        photosPublished,
        totalTarget,
        totalPublished,
        completionPct: calcCompletionPct(totalPublished, totalTarget),
        adSpend: Number(rep?.ad_spend || 0),
        roas: Number(rep?.roas || 0),
        views: Number(rep?.views || 0),
        interactions: Number(rep?.interactions || 0),
        messages: Number(rep?.messages || 0),
        notes: rep?.notes || null,
      };
    })
  );

  const readyReports = rows.filter((r) => r.hasSavedReport).length;

  return {
    lang,
    labels,
    month,
    monthLabel: formatMonthDisplay(month, lang),
    generatedAtLabel: new Date().toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    rows,
    totals: {
      totalClients: rows.length,
      readyReports,
      pendingReports: rows.length - readyReports,
      postsTarget: rows.reduce((s, r) => s + r.postsTarget, 0),
      postsPublished: rows.reduce((s, r) => s + r.postsPublished, 0),
      reelsTarget: rows.reduce((s, r) => s + r.reelsTarget, 0),
      reelsPublished: rows.reduce((s, r) => s + r.reelsPublished, 0),
      storiesTarget: rows.reduce((s, r) => s + r.storiesTarget, 0),
      storiesPublished: rows.reduce((s, r) => s + r.storiesPublished, 0),
      adSpend: rows.reduce((s, r) => s + r.adSpend, 0),
    },
  };
}
