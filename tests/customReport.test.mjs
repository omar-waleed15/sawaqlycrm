import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_OUTSTAND_METRIC_IDS,
  OUTSTAND_METRICS_CATALOG,
  REPORT_PRESETS,
  REPORT_SECTIONS_CATALOG,
  formatMetricValue,
} from '../dist/services/reportExporters/outstandMetricCatalog.js';
import {
  aggregateDetailedPostMetrics,
  buildSelectedMetricGroups,
  parseDemographicsForReport,
} from '../dist/services/reportExporters/customReportAssembler.js';
import { renderCustomReportHtml } from '../dist/services/reportExporters/customHtmlPdfExporter.js';
import { generateCustomReportExcel } from '../dist/services/reportExporters/customExcelExporter.js';
import { generateCustomReportWord } from '../dist/services/reportExporters/customWordExporter.js';
import { generateCustomReportCsv } from '../dist/services/reportExporters/customCsvExporter.js';

test('Outstand metric catalog has unique IDs, all categories, and valid presets', () => {
  const uniqueIds = new Set(ALL_OUTSTAND_METRIC_IDS);
  assert.equal(uniqueIds.size, OUTSTAND_METRICS_CATALOG.length);
  assert.ok(OUTSTAND_METRICS_CATALOG.length >= 50);
  assert.ok(REPORT_SECTIONS_CATALOG.length >= 10);
  for (const preset of REPORT_PRESETS) {
    assert.ok(preset.selectedMetrics.every((id) => uniqueIds.has(id)));
  }
  assert.equal(formatMetricValue(4.5, 'percent', 'en'), '4.5%');
  assert.equal(formatMetricValue(12.3, 'signed_percent', 'en'), '+12.3%');
  assert.equal(formatMetricValue(125000, 'duration_ms', 'en'), '2m 5s');
});

test('aggregateDetailedPostMetrics extracts Reels, Video, Post clicks, and Stories insights', () => {
  const posts = [
    {
      platform: 'facebook',
      post_type: 'reel',
      status: 'published',
      views_count: 10000,
      like_count: 200,
      comments_count: 40,
      shares_count: 10,
      saves_count: 5,
      total_plays: 12000,
      replays: 2000,
      avg_watch_time_ms: 9000,
      total_watch_time_ms: 90000000,
      followers_gained: 55,
      analytics_json: {
        metrics: {
          skip_rate: 18.5,
          platform_specific: {
            reactions_total: 245,
            insights: { post_clicks: 33 },
          },
        },
      },
    },
    {
      platform: 'instagram',
      post_type: 'story',
      status: 'published',
      views_count: 850,
      analytics_json: {
        metrics: {
          replies: 12,
          profile_visits: 19,
          follows: 4,
          link_clicks: 7,
          navigation: {
            tap_forward: 400,
            tap_back: 45,
            tap_exit: 30,
            swipe_forward: 22,
          },
        },
      },
    },
  ];

  const stats = aggregateDetailedPostMetrics(posts);
  assert.equal(stats.total_plays, 12000);
  assert.equal(stats.replays, 2000);
  assert.equal(stats.video_followers_gained, 55);
  assert.equal(stats.total_watch_time_ms, 90000000);
  assert.equal(stats.avg_watch_time_ms, 9000);
  assert.equal(stats.avg_skip_rate, 18.5);
  assert.equal(stats.post_clicks, 33);
  assert.equal(stats.post_reactions_total, 245);
  assert.equal(stats.story_replies, 12);
  assert.equal(stats.story_profile_visits, 19);
  assert.equal(stats.story_follows, 4);
  assert.equal(stats.story_link_clicks, 7);
  assert.equal(stats.story_tap_forward, 400);
  assert.equal(stats.story_tap_exit, 30);
});

test('parseDemographicsForReport ignores metadata total and extracts breakdown slices', () => {
  const raw = {
    country: {
      total: 40892,
      breakdown: 'country',
      items: [
        { key: 'EG', value: 38000, percentage: 92.9 },
        { key: 'SA', value: 1200, percentage: 2.9 },
      ],
    },
    city: {
      total: 40892,
      breakdown: 'city',
      items: [{ key: 'Cairo', value: 15000, percentage: 36.7 }],
    },
  };

  const parsed = parseDemographicsForReport(raw, ['country'], 5);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].breakdown, 'country');
  assert.equal(parsed[0].items[0].label, 'EG');
  assert.ok(!parsed[0].items.some((x) => x.label === 'total'));
});

test('buildSelectedMetricGroups includes strictly selected Outstand metrics and exports render all formats', async () => {
  const groups = buildSelectedMetricGroups(
    ['followers_count', 'total_plays'],
    { followers_count: 15400, total_plays: 42000, views: 999999 },
    'en'
  );
  assert.equal(groups.length, 2);
  const flatIds = groups.flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual(flatIds, ['followers_count', 'total_plays']);

  const mockReport = {
    config: {
      clientId: 'c1',
      since: '2026-11-01T00:00:00Z',
      until: '2026-11-30T23:59:59Z',
      selectedMetrics: ['followers_count', 'total_plays'],
      sections: ['selectedMetrics', 'notes'],
    },
    lang: 'en',
    title: 'Client November Custom Report',
    periodLabel: 'Nov 1, 2026 – Nov 30, 2026',
    generatedAtLabel: 'Dec 3, 2026',
    preparedBy: 'Team Lead',
    client: { id: 'c1', name: 'Classic Patisserie', company: 'Classic Co', email: null, phone: null, logo_url: null },
    connectedAccounts: [],
    allMetricValues: { followers_count: 15400, total_plays: 42000 },
    selectedMetricGroups: groups,
    sections: {
      selectedMetrics: true,
      deliverables: false,
      platformBreakdown: false,
      accountBreakdown: false,
      monthlyProgress: false,
      formatPerformance: false,
      topPosts: false,
      demographics: false,
      inboxSummary: false,
      manualMetrics: false,
      notes: true,
    },
    notes: 'Strong reel growth this month.',
    logoAsset: null,
  };

  const html = renderCustomReportHtml(mockReport);
  assert.ok(html.includes('Classic Patisserie'));
  assert.ok(html.includes('42,000'));
  assert.ok(!html.includes('Per-Platform Comparison'));

  const csvBuf = generateCustomReportCsv(mockReport);
  assert.ok(csvBuf.toString('utf8').includes('Reels Total Plays'));

  const xlsxBuf = await generateCustomReportExcel(mockReport);
  assert.ok(Buffer.isBuffer(xlsxBuf) && xlsxBuf.length > 1000);

  const docxBuf = await generateCustomReportWord(mockReport);
  assert.ok(Buffer.isBuffer(docxBuf) && docxBuf.length > 1000);
});
