import type { ReportLang } from './labels';

export type MetricCategoryId =
  | 'audience'
  | 'reach'
  | 'engagement'
  | 'video'
  | 'stories'
  | 'output'
  | 'inbox';

export type MetricFormatType = 'number' | 'percent' | 'signed_percent' | 'signed_number' | 'duration_ms';

export interface OutstandMetricDefinition {
  id: string;
  category: MetricCategoryId;
  labelEn: string;
  labelAr: string;
  format: MetricFormatType;
  platformHint?: string;
}

export interface MetricCategoryDefinition {
  id: MetricCategoryId;
  labelEn: string;
  labelAr: string;
}

export type ReportSectionId =
  | 'selectedMetrics'
  | 'deliverables'
  | 'platformBreakdown'
  | 'accountBreakdown'
  | 'monthlyProgress'
  | 'formatPerformance'
  | 'topPosts'
  | 'demographics'
  | 'inboxSummary'
  | 'manualMetrics'
  | 'notes';

export interface ReportSectionDefinition {
  id: ReportSectionId;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
}

export interface ReportPresetDefinition {
  id: string;
  labelEn: string;
  labelAr: string;
  selectedMetrics: string[];
  sections: ReportSectionId[];
}

export const METRIC_CATEGORIES: MetricCategoryDefinition[] = [
  { id: 'audience', labelEn: 'Audience & Growth', labelAr: 'الجمهور والنمو' },
  { id: 'reach', labelEn: 'Reach, Views & Impressions', labelAr: 'الوصول والمشاهدات والظهور' },
  { id: 'engagement', labelEn: 'Engagement & Interactions', labelAr: 'التفاعل والمشاركات' },
  { id: 'video', labelEn: 'Reels, Video & Retention', labelAr: 'الريلز والفيديو ووقت المشاهدة' },
  { id: 'stories', labelEn: 'Stories Insights', labelAr: 'إحصائيات الستوريز' },
  { id: 'output', labelEn: 'Published Volume', labelAr: 'حجم المحتوى المنشور' },
  { id: 'inbox', labelEn: 'Unified Inbox (DMs & Comments)', labelAr: 'صندوق الرسائل والتعليقات' },
];

export const OUTSTAND_METRICS_CATALOG: OutstandMetricDefinition[] = [
  // 1. Audience & Follower Growth
  { id: 'followers_count', category: 'audience', labelEn: 'Total Followers', labelAr: 'إجمالي المتابعين', format: 'number' },
  { id: 'following_count', category: 'audience', labelEn: 'Following Count', labelAr: 'عدد المتابَعين', format: 'number' },
  { id: 'followers_gained', category: 'audience', labelEn: 'Followers Gained', labelAr: 'المتابعون الجدد', format: 'signed_number', platformHint: 'IG / FB' },
  { id: 'followers_lost', category: 'audience', labelEn: 'Followers Lost', labelAr: 'المتابعون المفقودون', format: 'number', platformHint: 'IG' },
  { id: 'net_follower_change', category: 'audience', labelEn: 'Net Follower Change', labelAr: 'صافي التغير في المتابعين', format: 'signed_number' },
  { id: 'followers_pct_delta', category: 'audience', labelEn: 'Follower Growth vs Previous Period', labelAr: 'نمو المتابعين عن الفترة السابقة', format: 'signed_percent' },
  { id: 'fan_count', category: 'audience', labelEn: 'Facebook Page Fans / Likes', labelAr: 'إعجابات صفحة فيسبوك', format: 'number', platformHint: 'FB' },

  // 2. Reach, Views & Impressions
  { id: 'views', category: 'reach', labelEn: 'Total Views', labelAr: 'إجمالي المشاهدات', format: 'number' },
  { id: 'impressions', category: 'reach', labelEn: 'Total Impressions', labelAr: 'إجمالي مرات الظهور', format: 'number' },
  { id: 'reach', category: 'reach', labelEn: 'Total Reach', labelAr: 'إجمالي الوصول', format: 'number' },
  { id: 'accounts_engaged', category: 'reach', labelEn: 'Unique Accounts Engaged', labelAr: 'الحسابات المتفاعلة الفريدة', format: 'number', platformHint: 'IG' },
  { id: 'page_media_view', category: 'reach', labelEn: 'FB Page Media Views', labelAr: 'مشاهدات وسائط صفحة فيسبوك', format: 'number', platformHint: 'FB' },
  { id: 'page_total_media_view_unique', category: 'reach', labelEn: 'FB Unique Media Viewers', labelAr: 'المشاهدون الفريدون على فيسبوك', format: 'number', platformHint: 'FB' },
  { id: 'views_pct_delta', category: 'reach', labelEn: 'Views Change vs Previous Period', labelAr: 'تغير المشاهدات عن الفترة السابقة', format: 'signed_percent' },
  { id: 'reach_pct_delta', category: 'reach', labelEn: 'Reach Change vs Previous Period', labelAr: 'تغير الوصول عن الفترة السابقة', format: 'signed_percent' },

  // 3. Engagement & Interactions
  { id: 'total_interactions', category: 'engagement', labelEn: 'Total Interactions', labelAr: 'إجمالي التفاعلات', format: 'number' },
  { id: 'engagement_rate', category: 'engagement', labelEn: 'Account Engagement Rate', labelAr: 'معدل التفاعل العام', format: 'percent' },
  { id: 'likes', category: 'engagement', labelEn: 'Likes', labelAr: 'الإعجابات', format: 'number' },
  { id: 'reactions_total', category: 'engagement', labelEn: 'FB Total Reactions', labelAr: 'إجمالي ردود الفعل (فيسبوك)', format: 'number', platformHint: 'FB' },
  { id: 'comments', category: 'engagement', labelEn: 'Comments', labelAr: 'التعليقات', format: 'number' },
  { id: 'shares', category: 'engagement', labelEn: 'Shares / Reposts', labelAr: 'المشاركات / إعادة النشر', format: 'number' },
  { id: 'saves', category: 'engagement', labelEn: 'Saves / Bookmarks', labelAr: 'مرات الحفظ', format: 'number', platformHint: 'IG / Pinterest' },
  { id: 'page_post_engagements', category: 'engagement', labelEn: 'FB Page Post Engagements', labelAr: 'تفاعلات منشورات صفحة فيسبوك', format: 'number', platformHint: 'FB' },
  { id: 'post_clicks', category: 'engagement', labelEn: 'FB Post Clicks', labelAr: 'نقرات المنشورات (فيسبوك)', format: 'number', platformHint: 'FB' },
  { id: 'interactions_pct_delta', category: 'engagement', labelEn: 'Interactions vs Previous Period', labelAr: 'تغير التفاعلات عن الفترة السابقة', format: 'signed_percent' },
  { id: 'likes_pct_delta', category: 'engagement', labelEn: 'Likes vs Previous Period', labelAr: 'تغير الإعجابات عن الفترة السابقة', format: 'signed_percent' },
  { id: 'comments_pct_delta', category: 'engagement', labelEn: 'Comments vs Previous Period', labelAr: 'تغير التعليقات عن الفترة السابقة', format: 'signed_percent' },
  { id: 'shares_pct_delta', category: 'engagement', labelEn: 'Shares vs Previous Period', labelAr: 'تغير المشاركات عن الفترة السابقة', format: 'signed_percent' },
  { id: 'saves_pct_delta', category: 'engagement', labelEn: 'Saves vs Previous Period', labelAr: 'تغير الحفظ عن الفترة السابقة', format: 'signed_percent' },

  // 4. Reels, Video & Retention
  { id: 'total_plays', category: 'video', labelEn: 'Reels Total Plays', labelAr: 'إجمالي تشغيلات الريلز', format: 'number' },
  { id: 'replays', category: 'video', labelEn: 'Reels Replays', labelAr: 'إعادة تشغيل الريلز', format: 'number' },
  { id: 'video_followers_gained', category: 'video', labelEn: 'Followers Gained from Reels', labelAr: 'متابعون مكتسبون من الريلز', format: 'number' },
  { id: 'total_watch_time_ms', category: 'video', labelEn: 'Total Watch Time', labelAr: 'إجمالي وقت المشاهدة', format: 'duration_ms' },
  { id: 'avg_watch_time_ms', category: 'video', labelEn: 'Average Watch Time', labelAr: 'متوسط وقت المشاهدة', format: 'duration_ms' },
  { id: 'avg_skip_rate', category: 'video', labelEn: 'Avg 3s Skip Rate (IG Reels)', labelAr: 'متوسط نسبة التخطي في 3 ثوانٍ', format: 'percent', platformHint: 'IG Reels' },
  { id: 'avg_completion_rate', category: 'video', labelEn: 'Avg Video Completion Rate', labelAr: 'متوسط نسبة إكمال الفيديو', format: 'percent', platformHint: 'FB Video' },
  { id: 'avg_post_engagement_rate', category: 'video', labelEn: 'Avg Per-Post Engagement Rate', labelAr: 'متوسط معدل التفاعل للمنشور', format: 'percent' },

  // 5. Stories Metrics
  { id: 'stories_count', category: 'stories', labelEn: 'Published Stories', labelAr: 'الستوريز المنشورة', format: 'number' },
  { id: 'story_views', category: 'stories', labelEn: 'Story Views', labelAr: 'مشاهدات الستوري', format: 'number' },
  { id: 'story_interactions', category: 'stories', labelEn: 'Story Interactions', labelAr: 'تفاعلات الستوري', format: 'number' },
  { id: 'story_replies', category: 'stories', labelEn: 'Story Replies', labelAr: 'ردود الستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_profile_visits', category: 'stories', labelEn: 'Story Profile Visits', labelAr: 'زيارات البروفايل من الستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_follows', category: 'stories', labelEn: 'Story Follows', labelAr: 'متابعات من الستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_link_clicks', category: 'stories', labelEn: 'Story Link Clicks', labelAr: 'نقرات روابط الستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_tap_forward', category: 'stories', labelEn: 'Story Tap Forward', labelAr: 'التقديم للأمام بالستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_tap_back', category: 'stories', labelEn: 'Story Tap Back', labelAr: 'الرجوع للخلف بالستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_tap_exit', category: 'stories', labelEn: 'Story Tap Exit', labelAr: 'الخروج من الستوري', format: 'number', platformHint: 'IG' },
  { id: 'story_swipe_forward', category: 'stories', labelEn: 'Story Swipe Forward', labelAr: 'التمرير للستوري التالي', format: 'number', platformHint: 'IG' },

  // 6. Published Output
  { id: 'output_total', category: 'output', labelEn: 'Total Content Published', labelAr: 'إجمالي المحتوى المنشور', format: 'number' },
  { id: 'posts_count_reported', category: 'output', labelEn: 'Account Reported Posts Count', labelAr: 'عدد المنشورات المسجل بالحساب', format: 'number' },
  { id: 'posts_count', category: 'output', labelEn: 'Feed Posts Count', labelAr: 'عدد البوستات', format: 'number' },
  { id: 'reels_count', category: 'output', labelEn: 'Reels Count', labelAr: 'عدد الريلز', format: 'number' },
  { id: 'videos_count', category: 'output', labelEn: 'Videos Count', labelAr: 'عدد الفيديوهات', format: 'number' },
  { id: 'carousels_count', category: 'output', labelEn: 'Carousels Count', labelAr: 'عدد الكاروسيل', format: 'number' },
  { id: 'output_pct_delta', category: 'output', labelEn: 'Output Change vs Previous Period', labelAr: 'تغير الإنتاج عن الفترة السابقة', format: 'signed_percent' },

  // 7. Unified Inbox
  { id: 'dm_conversations_total', category: 'inbox', labelEn: 'Total DM Conversations', labelAr: 'إجمالي محادثات الرسائل', format: 'number' },
  { id: 'dm_unread_conversations', category: 'inbox', labelEn: 'Unread DM Threads', labelAr: 'محادثات غير مقروءة', format: 'number' },
  { id: 'inbound_messages_count', category: 'inbox', labelEn: 'Inbound DMs Received', labelAr: 'الرسائل الواردة', format: 'number' },
  { id: 'outbound_replies_count', category: 'inbox', labelEn: 'Team DM Replies Sent', labelAr: 'ردود الفريق المرسلة', format: 'number' },
  { id: 'comments_total', category: 'inbox', labelEn: 'Synced Post Comments', labelAr: 'تعليقات المنشورات المتزامنة', format: 'number' },
  { id: 'comments_unreplied', category: 'inbox', labelEn: 'Unreplied Comments', labelAr: 'التعليقات بدون رد', format: 'number' },
];

export const OUTSTAND_METRIC_MAP = new Map<string, OutstandMetricDefinition>(
  OUTSTAND_METRICS_CATALOG.map((m) => [m.id, m])
);

export const REPORT_SECTIONS_CATALOG: ReportSectionDefinition[] = [
  {
    id: 'selectedMetrics',
    labelEn: 'Selected Outstand KPIs Summary',
    labelAr: 'ملخص مؤشرات Outstand المختارة',
    descriptionEn: 'Display all individually checked numeric metrics grouped cleanly.',
    descriptionAr: 'عرض جميع الأرقام والمؤشرات المختارة من Outstand بشكل منظم.',
  },
  {
    id: 'deliverables',
    labelEn: 'CRM Deliverables vs Monthly Targets',
    labelAr: 'التسليمات مقابل المستهدف الشهري',
    descriptionEn: 'Target vs published counts for Posts, Reels, Stories, and Photos.',
    descriptionAr: 'مقارنة المنشور بالمستهدف الشهري للبوستات والريلز والستوريز والصور.',
  },
  {
    id: 'platformBreakdown',
    labelEn: 'Per-Platform Comparison',
    labelAr: 'مقارنة الأداء حسب المنصة',
    descriptionEn: 'Side-by-side totals for Facebook, Instagram, TikTok, and more.',
    descriptionAr: 'مقارنة تفصيلية بين فيسبوك وإنستغرام وتيك توك وبقية المنصات.',
  },
  {
    id: 'accountBreakdown',
    labelEn: 'Per-Account Breakdown',
    labelAr: 'تفصيل الأداء لكل حساب',
    descriptionEn: 'Individual performance rows for every connected page/profile.',
    descriptionAr: 'جدول تفصيلي لأداء كل صفحة أو حساب مربوط للعميل.',
  },
  {
    id: 'monthlyProgress',
    labelEn: 'Month-to-Month Historical Progress',
    labelAr: 'تطور الأداء شهر بشهر',
    descriptionEn: 'Multi-month progression table (3M / 6M / 12M) with MoM deltas.',
    descriptionAr: 'تطور المشاهدات والمتابعين والتفاعل على مدار عدة أشهر.',
  },
  {
    id: 'formatPerformance',
    labelEn: 'Content Format Performance Matrix',
    labelAr: 'أداء أنواع المحتوى',
    descriptionEn: 'Benchmark Posts vs Reels vs Carousels vs Videos by avg views & ER%.',
    descriptionAr: 'مقارنة متوسط المشاهدات ومعدل التفاعل لكل نوع محتوى.',
  },
  {
    id: 'topPosts',
    labelEn: 'Top Performing Posts & Reels',
    labelAr: 'أفضل المنشورات والريلز أداءً',
    descriptionEn: 'Ranked top content with views, reach, engagement, watch time, and links.',
    descriptionAr: 'أعلى المنشورات تحقيقاً للنتائج مع الأرقام والروابط.',
  },
  {
    id: 'demographics',
    labelEn: 'Audience Demographics',
    labelAr: 'التركيبة الديموغرافية للجمهور',
    descriptionEn: 'Top Countries, Cities, Age Ranges, and Gender split per account.',
    descriptionAr: 'توزيع الجمهور حسب الدول والمدن والفئات العمرية والنوع.',
  },
  {
    id: 'inboxSummary',
    labelEn: 'Unified Inbox & Community Summary',
    labelAr: 'ملخص صندوق الرسائل والتعليقات',
    descriptionEn: 'Inbound messages, team replies, and synced comment stats.',
    descriptionAr: 'ملخص المحادثات والرسائل الواردة وردود الفريق والتعليقات.',
  },
  {
    id: 'manualMetrics',
    labelEn: 'Custom Manual KPIs (Ads / Extra Numbers)',
    labelAr: 'مؤشرات إضافية مخصصة (الإعلانات وغيرها)',
    descriptionEn: 'Include user-entered custom metrics such as Ad Spend, ROAS, or Leads.',
    descriptionAr: 'إدراج أرقام إضافية مثل المصروف الإعلاني أو العائد أو المبيعات.',
  },
  {
    id: 'notes',
    labelEn: 'Executive Summary & Notes',
    labelAr: 'الملخص التنفيذي والملاحظات',
    descriptionEn: 'Narrative takeaways, wins, and next month recommendations.',
    descriptionAr: 'ملخص النتائج وأبرز النقاط وتوصيات الفترة القادمة.',
  },
];

export const ALL_OUTSTAND_METRIC_IDS = OUTSTAND_METRICS_CATALOG.map((m) => m.id);

export const REPORT_PRESETS: ReportPresetDefinition[] = [
  {
    id: 'executive',
    labelEn: 'Executive Summary',
    labelAr: 'ملخص تنفيذي',
    selectedMetrics: [
      'followers_count',
      'net_follower_change',
      'views',
      'reach',
      'total_interactions',
      'engagement_rate',
      'inbound_messages_count',
      'output_total',
    ],
    sections: [
      'selectedMetrics',
      'deliverables',
      'platformBreakdown',
      'topPosts',
      'notes',
    ],
  },
  {
    id: 'full_outstand',
    labelEn: 'Full Outstand Analytics',
    labelAr: 'تحليلات Outstand الكاملة',
    selectedMetrics: ALL_OUTSTAND_METRIC_IDS,
    sections: REPORT_SECTIONS_CATALOG.map((s) => s.id),
  },
  {
    id: 'reels_video',
    labelEn: 'Reels & Video Growth',
    labelAr: 'أداء الريلز والفيديو',
    selectedMetrics: [
      'views',
      'reach',
      'total_plays',
      'replays',
      'avg_watch_time_ms',
      'total_watch_time_ms',
      'video_followers_gained',
      'avg_skip_rate',
      'avg_completion_rate',
      'likes',
      'comments',
      'shares',
      'saves',
      'reels_count',
    ],
    sections: ['selectedMetrics', 'formatPerformance', 'topPosts', 'accountBreakdown', 'notes'],
  },
  {
    id: 'agency_monthly',
    labelEn: 'Agency Monthly Client Pack',
    labelAr: 'التقرير الشهري للعميل',
    selectedMetrics: [
      'followers_count',
      'followers_gained',
      'net_follower_change',
      'views',
      'impressions',
      'reach',
      'total_interactions',
      'engagement_rate',
      'likes',
      'comments',
      'shares',
      'saves',
      'total_plays',
      'avg_watch_time_ms',
      'story_views',
      'inbound_messages_count',
      'output_total',
    ],
    sections: [
      'selectedMetrics',
      'deliverables',
      'platformBreakdown',
      'accountBreakdown',
      'monthlyProgress',
      'topPosts',
      'demographics',
      'manualMetrics',
      'notes',
    ],
  },
];

export function formatMetricValue(value: number | null | undefined, format: MetricFormatType, lang: ReportLang): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '0';
  }
  const num = Number(value);
  if (format === 'signed_percent') {
    const sign = num > 0 ? '+' : '';
    return `${sign}${Math.round(num * 100) / 100}%`;
  }
  if (format === 'percent') {
    return `${Math.round(num * 100) / 100}%`;
  }
  if (format === 'signed_number') {
    const sign = num > 0 ? '+' : '';
    return `${sign}${num.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}`;
  }
  if (format === 'duration_ms') {
    const totalSec = Math.round(num / 1000);
    if (totalSec <= 0) return '0s';
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  }
  return num.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
}
