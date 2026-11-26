export type ReportLang = 'en' | 'ar';
export type ReportExportFormat = 'xlsx' | 'docx' | 'pdf';

export interface ReportLabels {
  reportTitle: string;
  allClientsTitle: string;
  client: string;
  company: string;
  month: string;
  status: string;
  statusReady: string;
  statusPending: string;
  generatedAt: string;
  deliverablesSection: string;
  deliverableType: string;
  posts: string;
  reels: string;
  stories: string;
  photos: string;
  target: string;
  published: string;
  difference: string;
  completionRate: string;
  total: string;
  performanceSection: string;
  adSpend: string;
  roas: string;
  views: string;
  interactions: string;
  messages: string;
  visualsSection: string;
  metaInsights: string;
  adsScreenshot: string;
  notesSection: string;
  noNotes: string;
  noTargetSet: string;
  summarySheet: string;
  totalsSheet: string;
  metric: string;
  value: string;
  totalClients: string;
  readyReports: string;
  pendingReports: string;
  sourceSavedReport: string;
  sourceContentHubFallback: string;
  dataSource: string;
}

const LABELS: Record<ReportLang, ReportLabels> = {
  en: {
    reportTitle: 'Monthly Client Performance Report',
    allClientsTitle: 'Monthly Clients Deliverables & Performance Summary',
    client: 'Client',
    company: 'Company',
    month: 'Report Month',
    status: 'Report Status',
    statusReady: 'Completed',
    statusPending: 'Pending (Content Hub Auto-Count)',
    generatedAt: 'Generated On',
    deliverablesSection: 'Monthly Deliverables Breakdown',
    deliverableType: 'Deliverable Type',
    posts: 'Posts',
    reels: 'Reels',
    stories: 'Stories',
    photos: 'Photos',
    target: 'Monthly Target',
    published: 'Published',
    difference: 'Variance',
    completionRate: 'Completion %',
    total: 'Total',
    performanceSection: 'Performance & Advertising Metrics',
    adSpend: 'Ad Spend',
    roas: 'ROAS',
    views: 'Views',
    interactions: 'Interactions',
    messages: 'Messages',
    visualsSection: 'Attached Insights & Ads Screenshots',
    metaInsights: 'Meta Insights Screenshot',
    adsScreenshot: 'Ads Manager Screenshot',
    notesSection: 'Executive Summary & Notes',
    noNotes: 'No executive notes recorded for this month.',
    noTargetSet: 'No target set',
    summarySheet: 'Clients Summary',
    totalsSheet: 'Monthly Totals',
    metric: 'Metric',
    value: 'Value',
    totalClients: 'Total Active Clients',
    readyReports: 'Completed Reports',
    pendingReports: 'Pending Reports',
    sourceSavedReport: 'Saved Monthly Report',
    sourceContentHubFallback: 'Content Hub Auto-Count',
    dataSource: 'Data Source',
  },
  ar: {
    reportTitle: 'التقرير الشهري لأداء العميل',
    allClientsTitle: 'ملخص التقارير الشهرية والمخرجات لجميع العملاء',
    client: 'العميل',
    company: 'الشركة',
    month: 'شهر التقرير',
    status: 'حالة التقرير',
    statusReady: 'مكتمل',
    statusPending: 'قيد الإعداد (احتساب تلقائي)',
    generatedAt: 'تاريخ التصدير',
    deliverablesSection: 'تفصيل المخرجات الشهرية',
    deliverableType: 'نوع المحتوى',
    posts: 'البوستات',
    reels: 'الريلز',
    stories: 'الستوريز',
    photos: 'الصور',
    target: 'المستهدف الشهري',
    published: 'المنشور فعلياً',
    difference: 'الفرق',
    completionRate: 'نسبة الإنجاز',
    total: 'الإجمالي',
    performanceSection: 'مؤشرات الأداء والإعلانات',
    adSpend: 'المصروف الإعلاني',
    roas: 'العائد الإعلاني (ROAS)',
    views: 'المشاهدات',
    interactions: 'التفاعلات',
    messages: 'الرسائل',
    visualsSection: 'لقطات الإحصائيات والإعلانات المرفقة',
    metaInsights: 'إحصائيات ميتا (Meta Insights)',
    adsScreenshot: 'لقطة مدير الإعلانات',
    notesSection: 'الملخص التنفيذي والملاحظات',
    noNotes: 'لا توجد ملاحظات مسجلة لهذا الشهر.',
    noTargetSet: 'بدون مستهدف',
    summarySheet: 'ملخص العملاء',
    totalsSheet: 'الإجماليات الشهرية',
    metric: 'المؤشر',
    value: 'القيمة',
    totalClients: 'إجمالي العملاء',
    readyReports: 'تقارير مكتملة',
    pendingReports: 'تقارير معلقة',
    sourceSavedReport: 'تقرير شهري محفوظ',
    sourceContentHubFallback: 'احتساب تلقائي من مكتبة المحتوى',
    dataSource: 'مصدر البيانات',
  },
};

export function getReportLabels(lang: ReportLang): ReportLabels {
  return LABELS[lang] || LABELS.en;
}
