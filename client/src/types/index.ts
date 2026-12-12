export type UserRole = 'owner' | 'team_leader' | 'sales' | 'member' | 'developer' | 'graphic_designer' | 'video_editor' | 'reel_maker' | 'moderation' | 'account_manager' | 'client' | 'content_creator' | 'content_creator_intern' | 'hr';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar_url?: string | null;
  phone?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  national_id?: string | null;
  address?: string | null;
  bio?: string | null;
  created_at?: string;
  features?: Record<string, boolean>;
}

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'submitted' | 'revision' | 'completed';

export interface TaskAssignee {
  id: string;
  task_id: string;
  user_id: string;
  user?: User;
  status: TaskStatus;
  submission_link?: string;
  completion_note?: string;
  feedback?: string;
  rating?: number;
  assigned_at: string;
  updated_at: string;
  submitted_at?: string | null;
  total_time_spent: number;
  timer_started_at?: string | null;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  priority: Priority;
  status?: TaskStatus;           // legacy — per-assignee now
  due_date?: string;
  submission_link?: string;      // legacy
  feedback?: string;             // legacy
  progress_note?: string;        // legacy
  drive_link?: string;
  content_type?: string;
  content_description?: string;
  completion_note?: string;      // legacy
  creator_id: string;
  assignee_id?: string;          // legacy — use task_assignees
  client_id?: string;
  project_id?: string;
  is_deliverable?: boolean;
  estimated_time_minutes?: number | null;
  deliverable_type?: 'post' | 'reel' | 'story' | 'photo';
  deliverable_month?: string;
  creator?: User;
  assignee?: User;               // legacy
  client?: { id: string; name: string; company?: string; };
  task_assignees?: TaskAssignee[];
  attachments?: Attachment[];
  comments?: Comment[];
  is_archived?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: string;
  task_id: string;
  user_id: string;
  content: string;
  user?: User;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  user_id: string;
  content: string;
  user?: User;
  created_at: string;
}

export interface Attachment {
  id: string;
  task_id: string;
  filename: string;
  storage_path: string;
  public_url?: string;
  mimetype: string;
  size: number;
  created_at: string;
}

export interface DashboardStats {
  total: number;
  completed: number;
  inProgress: number;
  submitted: number;
  todo: number;
  overdue: number;
  completedThisWeek?: number;
  completedLastWeek?: number;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: User;
}

/** A won client is a main (retainer) account or a one-off project. */
export type EngagementType = 'account' | 'project';

export interface Client {
  id: string;
  name: string;
  engagement_type?: EngagementType;
  company?: string;
  email?: string;
  phone?: string;
  logo_url?: string | null;
  status: 'active' | 'inactive';
  pipeline_stage: 'new_lead' | 'contacted' | 'no_answer' | 'meeting_scheduled' | 'meeting_done' | 'won' | 'lost';
  sales_rep_id?: string;
  account_manager_id?: string | null;
  meeting_date?: string;
  meeting_attendees?: string[];
  meeting_notes?: string;
  start_date?: string;
  address?: string;
  content_plan_link?: string;
  num_posts?: number;
  num_reels?: number;
  num_stories?: number;
  num_photos?: number;
  other_deliverables?: string;
  done_posts?: number;
  done_reels?: number;
  done_stories?: number;
  done_photos?: number;
  done_other?: boolean;
  deliverables_schedule?: {
    posts?: string[];
    reels?: string[];
    stories?: string[];
    photos?: string[];
  };
  user_id?: string;
  sales_rep?: {
    id: string;
    name: string;
  };
  created_at: string;
}

export interface Project {
  id: string;
  client_id: string;
  client?: Client;
  name: string;
  description?: string;
  status: 'planning' | 'active' | 'completed' | 'on_hold';
  budget: number;
  start_date?: string;
  end_date?: string;
  created_at: string;
}

export interface ContractInstallment {
  id: string;
  contract_id: string;
  amount: number;
  due_date: string;
  paid: boolean;
  note?: string;
  created_at: string;
}

export interface Contract {
  id: string;
  client_id: string;
  client?: Client;
  name: string;
  amount: number;
  is_recurring: boolean;
  billing_cycle: 'monthly' | 'quarterly' | 'yearly' | 'one_time';
  status: 'active' | 'expired' | 'cancelled';
  start_date?: string;
  renewal_date?: string;
  sales_rep_id?: string;
  installments?: ContractInstallment[];
  created_at: string;
}

export type ExpenseCategory = 'ads' | 'software' | 'office' | 'freelancer' | 'salary' | 'other';

export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: string;             // YYYY-MM-DD
  note?: string;
  is_recurring: boolean;
  recurrence?: 'monthly' | 'yearly';
  created_by: string;
  created_at: string;
}

export interface SalaryInstallment {
  id: string;
  salary_id: string;
  amount: number;
  due_date?: string;
  paid: boolean;
  note?: string;
  created_at: string;
}

export interface SalaryPenalty {
  id: string;
  salary_id: string;
  amount: number;
  notes?: string;
  created_at: string;
}

export interface SalaryBonus {
  id: string;
  salary_id: string;
  amount: number;
  notes?: string;
  created_at: string;
}

export interface SalaryAdvance {
  id: string;
  salary_id: string;
  amount: number;
  notes?: string;
  date?: string;
  created_at: string;
}

export interface Salary {
  id: string;
  user_id: string;
  user?: User;              // joined profile
  amount: number;
  month: string;            // YYYY-MM-DD (first of month)
  paid: boolean;
  paid_date?: string;       // actual payment date YYYY-MM-DD
  is_recurring: boolean;    // true = monthly recurring, false = one-time
  recurrence?: 'monthly' | 'yearly';
  installments?: SalaryInstallment[];
  penalties?: SalaryPenalty[];
  bonuses?: SalaryBonus[];
  advances?: SalaryAdvance[];
  is_fallback?: boolean;
  note?: string;
  created_by: string;
  created_at: string;
}

export interface ExpenseStats {
  totalExpensesThisMonth: number;   // expenses + salaries combined
  totalSalariesThisMonth: number;
  totalOtherThisMonth: number;
  byCategory: Record<ExpenseCategory, number>;
  netProfitThisMonth: number;       // monthlyRevenue - totalExpensesThisMonth
}

export interface FinanceStats {
  totalClients: number;
  activeProjects: number;
  monthlyRevenue: number;
  upcomingRenewalsCount: number;
  totalExpensesThisMonth: number;
  netProfitThisMonth: number;
}

export type ContentRating = 'good' | 'medium' | 'bad';
export type ContentType = 'post' | 'story' | 'reel' | 'photos' | 'video' | 'carousel' | 'other';

export interface ContentIdea {
  id: string;
  title: string;
  description?: string;
  content_type?: ContentType | string;
  drive_link?: string;
  content_description?: string;
  rating: ContentRating;
  creator_id: string;
  created_at: string;
  updated_at: string;
}

export interface MonthlyAnalyticsDataPoint {
  month: string;
  revenue: number;
  collectedRevenue: number;
  expenses: number;
  salaries: number;
  otherExpenses: number;
  netProfit: number;
  netCashFlow: number;
  adsExpenses: number;
  softwareExpenses: number;
  officeExpenses: number;
  freelancerExpenses: number;
  otherGeneralExpenses: number;
}

export interface ProjectedAnalyticsDataPoint {
  month: string;
  projectedRevenue: number;
  projectedExpenses: number;
  projectedNet: number;
  projectedSalaries: number;
  projectedGeneralExpenses: number;
}

export interface AgingReceivableRecord {
  installmentId: string;
  contractId: string;
  contractName: string;
  clientName: string;
  company: string;
  amount: number;
  dueDate: string;
  daysOverdue: number;
}

export interface ReceivablesAgingData {
  current: AgingReceivableRecord[];
  overdue1_30: AgingReceivableRecord[];
  overdue31_60: AgingReceivableRecord[];
  overdue61_90: AgingReceivableRecord[];
  overdue90Plus: AgingReceivableRecord[];
  totalOverdue: number;
  totalOutstanding: number;
}

export interface TopClientData {
  id: string;
  name: string;
  company: string;
  totalRevenue: number;
  activeContractsCount: number;
}

export interface CurrentMonthSnapshot {
  month: string;
  revenue: number;
  expenses: number;
  salaries: number;
  generalExpenses: number;
  profit: number;
  profitMargin: number;
  expenseBreakdown: { key: string; value: number }[];
}

export interface FinanceAnalyticsPayload {
  currentMonth: CurrentMonthSnapshot;
  monthlyData: {
    month: string;
    revenue: number;
    collectedRevenue: number;
    expenses: number;
    salaries: number;
    netProfit: number;
    profitMargin: number;
    categoryBreakdown: Record<string, number>;
  }[];
  projections: {
    month: string;
    projectedRevenue: number;
    projectedRecurringRevenue?: number;
    projectedExpenses: number;
    projectedNet: number;
    projectedSalaries: number;
    projectedAdsExpenses?: number;
  }[];
  expenseCategoryList: { key: string; value: number }[];
  receivablesAging: ReceivablesAgingData;
  topClients: TopClientData[];
  kpis: {
    mrr: number;
    activeClients: number;
    burnRate: number;
    outstandingReceivables: number;
    overdueReceivables: number;
    ltmRevenue: number;
    ltmExpenses: number;
    ltmNetProfit: number;
    ltmMargin: number;
  };
}

export interface SalesTarget {
  id: string;
  user_id: string;
  target_amount: number;
  month: string;
  created_at?: string;
}

export interface TaskTarget {
  id: string;
  user_id: string;
  target_tasks: number;
  month: string;
  created_at?: string;
}

export interface SalesCallLog {
  id: string;
  client_id: string;
  sales_rep_id: string;
  notes?: string;
  outcome: string;
  call_date: string;
  client?: Client;
}

export interface SalesDashboardData {
  target: SalesTarget | null;
  achievements: {
    mrr: number;
    totalDealsWon: number;
    totalMeetingsDone: number;
    collectedRevenue: number;
  };
  phoneList: Client[];
  historicalDeals: Client[];
  callLogs: SalesCallLog[];
}

export interface UserTaskPerformanceStats {
  totalTasks: number;
  completedTasks: number;
  incompleteTasks: number;
  completionRate: number;
  averageRating: number | null;
  taskTarget: number | null;
  averageCompletionTime: number | null;
  onTimeRate: number | null;
  netTimeVarianceSeconds: number | null;
  overtimeTasksCount: number;
  completedThisWeek?: number;
  completedLastWeek?: number;
}

export interface UserSalesPerformanceStats {
  leadsManaged: number;
  callsLogged: number;
  dealsWon: number;
  closedRevenue: number;
  conversionRate: number;
  salesTarget: number | null;
  meetingsDone: number;
}

export interface UserPerformanceRecord {
  user: User;
  taskStats: UserTaskPerformanceStats;
  salesStats: UserSalesPerformanceStats;
}

// ── Closed Clients sub-features ─────────────────────────────────────────

export interface ClientFAQ {
  id: string;
  client_id: string;
  question: string;
  answer: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ClientContentPlan {
  id: string;
  client_id: string;
  title: string;
  description?: string;
  content_type?: string;
  status: 'draft' | 'approved' | 'published';
  scheduled_date?: string;
  drive_link?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface ClientIdea {
  id: string;
  client_id: string;
  title: string;
  description?: string;
  color: string;
  status: 'idea' | 'scheduled' | 'done';
  drive_link?: string;
  attachment_url?: string;
  attachment_name?: string;
  created_at: string;
  updated_at: string;
}

export interface ClientDailyLog {
  id: string;
  client_id: string;
  client?: { id: string; name: string; company?: string; };
  author_id: string;
  author?: { id: string; name: string; avatar_url?: string | null; role: UserRole; };
  log_date: string;
  content: string;
  category?: 'general' | 'call' | 'publishing' | 'ads' | 'issue';
  created_at: string;
  updated_at: string;
}

export interface ClientReport {
  id: string;
  client_id: string;
  report_month: string;
  views: number;
  interactions: number;
  messages: number;
  num_posts: number;
  num_reels: number;
  num_stories: number;
  num_photos: number;
  meta_insights_image_url?: string | null;
  ads_screenshot_url?: string | null;
  ad_spend?: number;
  roas?: number;
  notes?: string | null;
  follower_growth?: number;
  followers_total?: number;
  reach?: number;
  likes?: number;
  comments_count?: number;
  shares_count?: number;
  saves_count?: number;
  synced_from_outstand_at?: string | null;
  sync_source?: string;
  created_by?: string;
  creator?: { id: string; name: string; avatar_url?: string | null; role: UserRole };
  auto_counts?: { num_posts: number; num_reels: number; num_stories: number; num_photos: number };
  created_at: string;
  updated_at: string;
}

export interface ReminderAttachment {
  url: string;
  name: string;
  type: 'image' | 'file';
  size?: number;
}

export interface Reminder {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  attachments?: ReminderAttachment[];
  review_link?: string;
  read_at?: string;
  completed_at?: string;
  created_at: string;
  sender?: { name: string; avatar_url?: string };
  receiver?: { name: string; avatar_url?: string };
}

export type OutstandPublishMode = 'crm_only' | 'draft' | 'schedule' | 'publish_now' | 'queued_for_schedule';
export type OutstandPublishStatus = 'draft' | 'queued_for_schedule' | 'scheduled' | 'publishing' | 'published' | 'partial_error' | 'error' | 'cancelled';

export interface ContentItem {
  id: string;
  client_id?: string;
  title?: string;
  caption?: string;
  description?: string;
  content_type: 'post' | 'photo' | 'reel' | 'story';
  sound?: string;
  drive_link?: string;
  media_urls?: string[];
  platform?: string;
  scheduled_date?: string;
  outstand_post_id?: string | null;
  target_account_ids?: string[];
  publish_mode?: OutstandPublishMode;
  publish_status?: OutstandPublishStatus;
  published_at?: string | null;
  publish_results?: Array<{
    accountId?: string;
    network?: string;
    username?: string;
    platformPostId?: string;
    platformPostUrl?: string;
    error?: string;
  }>;
  first_comment?: string | null;
  process_media?: boolean;
  network_options?: Record<string, any>;
  media_alt_texts?: Record<string, string>;
  client?: { id: string; name: string; company?: string };
  created_at?: string;
  updated_at?: string;
}

export interface SocialAccount {
  id: string;
  outstand_account_id?: string | null;
  account_id: string;
  client_id?: string | null;
  tenant_id?: string | null;
  platform: string;
  account_name?: string | null;
  nickname?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  profile_url?: string | null;
  account_type?: string | null;
  is_active?: boolean;
  has_messaging_scope?: boolean;
  token_status?: 'active' | 'expired' | 'reconnect_required';
  token_error?: string | null;
  last_synced_at?: string | null;
  last_import_at?: string | null;
  client?: { id: string; name: string; company?: string | null } | null;
  suggested_client?: { id: string; name: string } | null;
}

export interface SocialPostMetric {
  id: string;
  account_id: string;
  outstand_post_id?: string | null;
  post_id: string;
  platform: string;
  post_type: 'post' | 'reel' | 'story' | 'carousel' | 'video' | 'photo';
  source: 'outstand' | 'imported';
  status: string;
  caption?: string | null;
  media_url?: string | null;
  permalink?: string | null;
  posted_at: string;
  views_count: number;
  impressions: number;
  /** null = the platform does not report it for this post */
  reach: number | null;
  like_count: number;
  comments_count: number;
  shares_count: number | null;
  saves_count: number | null;
  engagement_rate?: number | null;
  computed_engagement_rate?: number;
  total_interactions?: number;
  shares_plus_saves?: number;
  total_plays?: number | null;
  replays?: number | null;
  avg_watch_time_ms?: number | null;
  total_watch_time_ms?: number | null;
  followers_gained?: number | null;
  analytics_json?: Record<string, any>;
  story_expires_at?: string | null;
}

export interface SocialMonthlyMetricPoint {
  month_key: string;
  followers_count: number;
  net_follower_change: number;
  views: number;
  impressions: number;
  reach: number;
  total_interactions: number;
  likes: number;
  comments_count: number;
  shares: number;
  saves: number;
  posts_count: number;
  reels_count: number;
  stories_count: number;
  carousels_count: number;
  videos_count: number;
  output_total: number;
  engagement_rate: number;
  mom: {
    followers_pct: number | null;
    views_pct: number | null;
    reach_pct: number | null;
    interactions_pct: number | null;
    output_pct: number | null;
  };
}

export interface SocialChannelBreakdown {
  id?: string;
  outstand_account_id?: string;
  account_name?: string;
  username?: string | null;
  avatar_url?: string | null;
  platform: string;
  account_count?: number;
  followers_count: number;
  net_follower_change: number;
  views: number;
  reach: number;
  total_interactions: number;
  likes: number;
  comments_count: number;
  shares: number;
  saves: number;
  engagement_rate: number;
  posts_count: number;
  reels_count: number;
  stories_count: number;
  output_total: number;
  share_of_views_pct: number;
  deltas: {
    views_pct: number | null;
    reach_pct: number | null;
    interactions_pct: number | null;
    followers_pct: number | null;
    output_pct: number | null;
  };
}

export interface SocialFormatPerformance {
  post_type: string;
  count: number;
  total_views: number;
  total_reach: number;
  total_interactions: number;
  avg_views: number;
  avg_reach: number;
  avg_interactions: number;
  avg_engagement_rate: number;
}

export interface SocialAnalyticsOverview {
  period: { since: string; until: string };
  accounts: SocialAccount[];
  scopedAccounts?: SocialAccount[];
  kpis: {
    followers_count: number;
    following_count: number;
    followers_gained: number;
    followers_lost: number;
    net_follower_change: number;
    views: number;
    impressions: number;
    reach: number;
    total_interactions: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    story_views: number;
    story_interactions: number;
    messages_received: number;
    posts_count_reported: number;
    engagement_rate?: number;
  };
  periodComparison?: {
    previous_period: { since: string; until: string };
    views_pct: number | null;
    reach_pct: number | null;
    interactions_pct: number | null;
    followers_pct: number | null;
    likes_pct: number | null;
    comments_pct: number | null;
    shares_pct: number | null;
    saves_pct: number | null;
    output_pct: number | null;
  };
  platformBreakdown?: SocialChannelBreakdown[];
  accountBreakdown?: SocialChannelBreakdown[];
  publishedBreakdown: {
    posts: number;
    reels: number;
    stories: number;
    carousels: number;
    videos: number;
    total: number;
  };
  dailyTrend: Array<{
    date: string;
    followers_count: number;
    views: number;
    impressions: number;
    reach: number;
    likes: number;
    comments_count: number;
    total_interactions: number;
  }>;
  monthlyProgress?: {
    combined: SocialMonthlyMetricPoint[];
    byPlatform: Record<string, SocialMonthlyMetricPoint[]>;
    byAccount: Record<string, SocialMonthlyMetricPoint[]>;
  };
  topPosts?: SocialPostMetric[];
  topPostsByAccount?: Record<string, SocialPostMetric[]>;
  formatPerformance?: SocialFormatPerformance[];
  posts: SocialPostMetric[];
  demographics: Record<string, any>;
}

export interface SocialConversation {
  id: string;
  outstand_conversation_id: string;
  outstand_account_id: string;
  client_id?: string | null;
  network: string;
  participant_id?: string | null;
  participant_username?: string | null;
  participant_name?: string | null;
  participant_avatar_url?: string | null;
  status: 'open' | 'resolved' | 'archived';
  unread_count: number;
  last_message_preview?: string | null;
  last_message_at?: string | null;
  last_inbound_at?: string | null;
  client?: { id: string; name: string; company?: string | null } | null;
  social_account_uuid?: string | null;
  /** The connected page/profile that received this conversation. */
  account?: {
    id: string;
    account_name?: string | null;
    username?: string | null;
    nickname?: string | null;
    avatar_url?: string | null;
  } | null;
  replyWindow?: {
    requiresWindow: boolean;
    isWindowOpen: boolean;
    windowExpiresAt: string | null;
    hoursRemaining: number | null;
  };
}

export interface SocialMessage {
  id: string;
  conversation_uuid: string;
  outstand_conversation_id: string;
  outstand_message_id?: string | null;
  direction: 'inbound' | 'outbound';
  source: 'contact' | 'api' | 'native_app';
  status: 'received' | 'read' | 'pending' | 'sent' | 'failed';
  content?: string | null;
  attachments?: Array<{ type: string; platformType?: string; url?: string; title?: string; mediaId?: string }>;
  cached_media_urls?: string[];
  story_ref?: { type?: string; url?: string; id?: string } | null;
  reaction?: string | null;
  error_message?: string | null;
  scheduled_at?: string | null;
  sender?: { id: string; name: string; avatar_url?: string | null; role: string } | null;
  created_at: string;
}

export interface SocialComment {
  id: string;
  outstand_account_id: string;
  client_id?: string | null;
  network: string;
  outstand_post_id?: string | null;
  platform_post_id: string;
  comment_id: string;
  parent_comment_id?: string | null;
  is_live: boolean;
  author_id?: string | null;
  author_username?: string | null;
  author_name?: string | null;
  text?: string | null;
  is_hidden: boolean;
  is_deleted: boolean;
  private_reply_sent: boolean;
  replied_count: number;
  status: string;
  commented_at: string;
  client?: { id: string; name: string; company?: string | null } | null;
  /** The page the comment was written on. */
  account?: { id: string; account_name?: string | null; username?: string | null; nickname?: string | null } | null;
  /** The post the comment was written on, when that post is stored in the CRM. */
  post?: {
    outstand_post_id?: string | null;
    caption?: string | null;
    media_url?: string | null;
    permalink?: string | null;
    post_type?: string | null;
    posted_at?: string | null;
  } | null;
}

export interface SocialReplyStat {
  user: { id: string; name: string; avatar_url?: string | null; role: string };
  dms_replied: number;
  comments_replied: number;
  comment_to_dm: number;
  total_actions: number;
}

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface PersonalNote {
  id: string;
  user_id: string;
  title: string;
  content: string;
  type: 'text' | 'todo';
  todo_items: TodoItem[];
  created_at: string;
  updated_at: string;
}

// ── Client Directory / Onboarding Types ─────────────────────────────────

export interface OnboardingOverview {
  business_name?: string;
  industry?: string;
  business_description?: string;
  website?: string;
  address?: string;
  city?: string;
  country?: string;
  google_maps_url?: string;
  year_founded?: number | string;
  email?: string;
  phone?: string;
  owner_name?: string;
  owner_position?: string;
  owner_phone?: string;
  owner_email?: string;
  primary_contact_name?: string;
  primary_contact_position?: string;
  primary_contact_phone?: string;
  primary_contact_email?: string;
  company_status?: 'Lead' | 'Discovery' | 'Onboarding' | 'Active Client' | 'Paused' | 'Former Client' | string;
  social_instagram?: string;
  social_tiktok?: string;
  social_facebook?: string;
  social_linkedin?: string;
  social_youtube?: string;
  social_website?: string;
}

export interface OnboardingUploadedFile {
  name: string;
  category: string;
  public_url: string;
  mimetype?: string;
  size?: number;
  storage_path?: string;
  uploaded_at?: string;
}

export interface OnboardingBrandAssets {
  uploaded_files?: OnboardingUploadedFile[];
  color_palette?: string[];
  primary_color?: string;
  secondary_color?: string;
  accent_color?: string;
  background_color?: string;
  typography?: string;
  brand_style_notes?: string;
  visual_inspiration?: string;
  moodboard_links?: string;
  additional_brand_notes?: string;
}

export interface OnboardingBusinessDiscovery {
  about?: {
    description?: string;
    products?: string;
    services?: string;
    best_selling?: string;
    highest_profit?: string;
    usp?: string;
  };
  goals?: {
    why_hired?: string;
    main_objective?: string;
    short_term_goals?: string;
    long_term_goals?: string;
    success_metrics?: string;
    current_priorities?: string;
  };
  pain_points?: string[];
  pain_points_notes?: string;
  agency_opportunity?: {
    biggest_opportunity?: string;
    quick_wins?: string;
    long_term_opportunities?: string;
    content_opportunities?: string;
    campaign_ideas?: string;
    growth_opportunities?: string;
    seasonal_opportunities?: string;
    recommended_services?: string;
    strategy_notes?: string;
  };
}

export interface OnboardingTargetAudience {
  primary_audience?: {
    age_range?: string;
    gender?: string;
    location?: string;
    occupation?: string;
    income_level?: string;
    interests?: string[];
    hobbies?: string[];
    pain_points?: string;
    buying_motivations?: string;
    buying_objections?: string;
  };
  customer_notes?: string;
}

export interface OnboardingCompetitorItem {
  id: string;
  name: string;
  website?: string;
  instagram?: string;
  tiktok?: string;
  facebook?: string;
  strengths?: string;
  weaknesses?: string;
  content_style?: string;
  doing_well?: string;
  missing?: string;
  opportunities?: string;
  notes?: string;
}

export interface OnboardingCompetitorAnalysis {
  competitors?: OnboardingCompetitorItem[];
  competitor_names?: string;
  analysis?: {
    strengths?: string;
    weaknesses?: string;
    content_style?: string;
    doing_well?: string;
    missing?: string;
    opportunities?: string;
    notes?: string;
  };
}

export interface OnboardingSocialMediaAuditItem {
  platform: 'Instagram' | 'TikTok' | 'Facebook' | 'LinkedIn' | 'YouTube' | string;
  username?: string;
  profile_url?: string;
  followers?: string;
  posting_frequency?: string;
  average_engagement?: string;
  best_content?: string;
  weakest_content?: string;
  notes?: string;
}

export interface OnboardingSocialMediaAudit {
  platforms?: OnboardingSocialMediaAuditItem[];
  overall_notes?: string;
}

export interface OnboardingContentStrategy {
  brand_voice?: string[] | string;
  content_pillars?: string[];
  content_style?: string[] | string;
  things_to_avoid?: string;
  creative_notes?: string;
}

export type SocialCredentialPlatform = 'facebook' | 'instagram' | 'tiktok';

export interface SocialPlatformCredential {
  email?: string;
  password?: string;
}

export interface OnboardingSocialCredentials {
  facebook?: SocialPlatformCredential;
  instagram?: SocialPlatformCredential;
  tiktok?: SocialPlatformCredential;
}

export interface SocialCredentialsAccessPolicy {
  allowed_roles: string[];
  allowed_user_ids: string[];
}

export type BriefQuestionType = 'text' | 'textarea' | 'age_gender_pair' | 'select';

export interface BriefQuestionItem {
  id: string;
  label_en: string;
  label_ar: string;
  placeholder_en?: string;
  placeholder_ar?: string;
  helper_text_en?: string;
  helper_text_ar?: string;
  type: BriefQuestionType;
  options?: string[];
  required?: boolean;
  is_active?: boolean;
  is_system?: boolean;
  legacy_binding?: string;
  sort_order: number;
}

export type BriefAnswerValue = string | { age_range?: string; gender?: string };
export type BriefAnswersMap = Record<string, BriefAnswerValue>;

export type ClientMeetingType = 'discovery' | 'onboarding' | 'monthly_review' | 'follow_up' | 'other';
export type ClientMeetingStatus = 'scheduled' | 'completed' | 'cancelled';

export interface ClientMeeting {
  id: string;
  client_id: string;
  title: string;
  meeting_type: ClientMeetingType;
  scheduled_at: string;
  location_or_link?: string | null;
  notes?: string | null;
  attendee_ids: string[];
  status: ClientMeetingStatus;
  brief_questions: BriefQuestionItem[];
  brief_answers: BriefAnswersMap;
  brief_customized: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  client?: Client;
}

export interface ClientOnboarding {
  id?: string;
  client_id: string;
  current_step: number;
  completed_steps: number[];
  client_overview?: OnboardingOverview;
  brand_assets?: OnboardingBrandAssets;
  business_discovery?: OnboardingBusinessDiscovery;
  target_audience?: OnboardingTargetAudience;
  competitor_analysis?: OnboardingCompetitorAnalysis;
  social_media_audit?: OnboardingSocialMediaAudit;
  content_strategy?: OnboardingContentStrategy;
  social_credentials?: OnboardingSocialCredentials;
  brief_questions?: BriefQuestionItem[];
  brief_answers?: BriefAnswersMap;
  created_at?: string;
  updated_at?: string;
}

export type CustomReportExportFormat = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'html';

export type CustomReportSectionId =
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

export interface OutstandMetricDef {
  id: string;
  category: string;
  labelEn: string;
  labelAr: string;
  format: 'number' | 'percent' | 'signed_percent' | 'signed_number' | 'duration_ms';
  platformHint?: string;
}

export interface CustomReportCatalog {
  categories: Array<{ id: string; labelEn: string; labelAr: string }>;
  metrics: OutstandMetricDef[];
  sections: Array<{
    id: CustomReportSectionId;
    labelEn: string;
    labelAr: string;
    descriptionEn: string;
    descriptionAr: string;
  }>;
  presets: Array<{
    id: string;
    labelEn: string;
    labelAr: string;
    selectedMetrics: string[];
    sections: CustomReportSectionId[];
  }>;
  allMetricIds: string[];
}

export interface CustomReportManualMetric {
  label: string;
  value: string;
}

export interface CustomReportConfig {
  clientId: string;
  title?: string;
  lang?: 'en' | 'ar';
  since: string;
  until: string;
  reportMonth?: string;
  platformFilter?: string[];
  accountIds?: string[];
  selectedMetrics: string[];
  sections: CustomReportSectionId[];
  topPostsLimit?: number;
  topPostsSortBy?: 'views' | 'reach' | 'engagements' | 'engagement_rate' | 'shares_saves' | 'watch_time';
  momMonths?: number;
  demographicsBreakdowns?: Array<'country' | 'city' | 'age' | 'gender'>;
  demographicsLimit?: number;
  showLogo?: boolean;
  preparedBy?: string;
  notes?: string;
  manualMetrics?: CustomReportManualMetric[];
  refreshFromOutstand?: boolean;
}

export interface AssembledCustomReport {
  config: CustomReportConfig;
  lang: 'en' | 'ar';
  title: string;
  periodLabel: string;
  generatedAtLabel: string;
  preparedBy: string | null;
  client: {
    id: string;
    name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    logo_url: string | null;
  };
  connectedAccounts: Array<{
    id: string;
    outstand_account_id: string;
    account_name: string;
    username: string | null;
    platform: string;
    followers_count: number;
  }>;
  allMetricValues: Record<string, number | null>;
  selectedMetricGroups: Array<{
    category: string;
    categoryLabel: string;
    items: Array<{
      id: string;
      category: string;
      label: string;
      rawValue: number | null;
      formattedValue: string;
      platformHint?: string;
    }>;
  }>;
  sections: Record<CustomReportSectionId, boolean>;
  deliverables?: {
    rows: Array<{
      key: string;
      label: string;
      target: number;
      published: number;
      variance: number;
      completionPct: number | null;
    }>;
    targetTotal: number;
    publishedTotal: number;
    completionPct: number | null;
  };
  platformBreakdown?: Array<Record<string, any>>;
  accountBreakdown?: Array<Record<string, any>>;
  monthlyProgress?: {
    months: number;
    combined: Array<Record<string, any>>;
  };
  formatPerformance?: Array<Record<string, any>>;
  topPosts?: Array<Record<string, any>>;
  demographics?: Array<{
    accountId: string;
    accountName: string;
    platform: string;
    breakdowns: Array<{
      breakdown: string;
      items: Array<{ label: string; value: number; percentage?: number }>;
    }>;
  }>;
  inboxSummary?: {
    dm_conversations_total: number;
    dm_unread_conversations: number;
    inbound_messages_count: number;
    outbound_replies_count: number;
    comments_total: number;
    comments_unreplied: number;
  };
  manualMetrics?: CustomReportManualMetric[];
  notes?: string | null;
}

export interface SavedCustomReport {
  id: string;
  client_id?: string | null;
  title: string;
  report_month?: string | null;
  period_since: string;
  period_until: string;
  language: 'en' | 'ar';
  is_template: boolean;
  config_json: CustomReportConfig;
  manual_metrics_json?: CustomReportManualMetric[];
  created_at: string;
  updated_at?: string;
}

export type FeatureLevel = 'main' | 'sub' | 'nested' | 'action';
export type FeatureUserOverride = 'allow' | 'deny';

export interface FeatureCatalogItem {
  key: string;
  parentKey: string | null;
  level: FeatureLevel;
  module: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  routePrefixes?: string[];
  defaultRoles: string[];
}

export interface FeatureAccessPolicy {
  version: number;
  updated_at: string;
  updated_by?: string | null;
  roles: Record<string, Record<string, boolean>>;
  users: Record<string, Record<string, FeatureUserOverride>>;
}

export interface FeatureAccessPolicyResponse {
  catalog: FeatureCatalogItem[];
  roles: string[];
  policy: FeatureAccessPolicy;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: UserRole;
    avatar_url?: string | null;
  }>;
}

export interface TeamModelPhoto {
  id: string;
  model_id: string;
  storage_path: string;
  public_url: string;
  is_primary: boolean;
  sort_order: number;
  created_at: string;
}

export interface TeamModel {
  id: string;
  name: string;
  phone: string;
  notes?: string | null;
  cover_photo_url?: string | null;
  photos: TeamModelPhoto[];
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}


// ── Client KPI targets ──────────────────────────────────────────────────────
export type KpiTargetMetric = 'reach' | 'followerGrowth' | 'interactions' | 'views' | 'messages';
export type KpiTargetNumbers = Record<KpiTargetMetric, number | null>;

export interface ClientKpiTargetsResponse {
  month: string;
  targets: KpiTargetNumbers;
  actuals: KpiTargetNumbers;
  hasReport: boolean;
  achievement: number | null;
  notes: string | null;
  updated_at: string | null;
  canEdit: boolean;
}

// ── Account Manager KPIs ────────────────────────────────────────────────────
export interface AmClientKpi {
  id: string;
  name: string;
  company: string | null;
  logo_url: string | null;
  status: string;
  deliverables: { target: number; delivered: number; rate: number | null };
  tasks: { due: number; onTime: number; late: number; overdue: number; onTimeRate: number | null };
  results: { reach: number; views: number; interactions: number; followerGrowth: number; messages: number; prevReach: number; reachGrowth: number | null; hasReport: boolean };
  dmResponse: { avgMinutes: number | null; replies: number; unanswered: number };
  chatResponse: { avgMinutes: number | null; replies: number; unanswered: number };
  meetings: number;
  mrr: number;
  renewalsThisMonth: number;
  /** The month's KPI targets set by the Admin, and the share reached (0–100); null when none are set. */
  kpiTargets: { targets: KpiTargetNumbers; achievement: number | null } | null;
  workflow?: { due: number; onTime: number; rate: number | null };
  health: 'good' | 'warning' | 'risk' | 'unknown';
  score: number | null;
}

export interface AmSummary {
  clientsCount: number;
  activeClients: number;
  mrr: number;
  deliverables: { target: number; delivered: number; rate: number | null };
  tasks: { onTime: number; late: number; overdue: number; onTimeRate: number | null };
  reach: number;
  interactions: number;
  followerGrowth: number;
  reachGrowth: number | null;
  avgReplyMinutes: number | null;
  unansweredThreads: number;
  meetings: number;
  renewalsThisMonth: number;
  atRiskClients: number;
  missingReports: number;
  targetsRate: number | null;
  clientsWithTargets: number;
  workflow?: { due: number; onTime: number; rate: number | null };
  score: number | null;
}

export interface AmPerformanceRecord {
  manager: { id: string; name: string; email: string; avatar_url?: string | null };
  summary: AmSummary;
  previous: AmSummary;
  clients: AmClientKpi[];
  /** One-off projects of this manager: listed apart, not in the score. */
  projects?: Array<{ id: string; name: string; company: string | null; logo_url: string | null; status: string }>;
}

export interface AmPerformanceResponse {
  month: string;
  weights: { delivery: number; onTime: number; response: number; growth: number; targets: number; workflow?: number };
  managers: AmPerformanceRecord[];
  team: AmSummary;
}

export interface AmAssignmentsResponse {
  clients: Array<{ id: string; name: string; company: string | null; logo_url: string | null; status: string; account_manager_id: string | null; engagement_type?: EngagementType }>;
  managers: Array<{ id: string; name: string; avatar_url?: string | null }>;
}

// ── Account manager workflow (step-by-step follow-up per client) ──
export type WorkflowPhase = 'onboarding' | 'monthly';
export type WorkflowAutoRule = 'agreement' | 'kickoff_meeting' | 'brief' | 'content_plan' | 'posts_scheduled' | 'report';

export interface WorkflowTemplate {
  id: string;
  phase: WorkflowPhase;
  title_ar: string;
  title_en: string | null;
  position: number;
  due_day: number;
  auto_rule: WorkflowAutoRule | null;
  needs_date: boolean;
  active: boolean;
}

export interface WorkflowStep {
  id: string;
  client_id: string;
  cycle: string;
  title_ar: string;
  title_en: string | null;
  position: number;
  phase: WorkflowPhase;
  auto_rule: WorkflowAutoRule | null;
  needs_date: boolean;
  due_date: string;
  status: 'pending' | 'done' | 'skipped';
  done_at: string | null;
  done_by_name: string | null;
  auto_done: boolean;
  scheduled_date: string | null;
  notes: string | null;
  overdue: boolean;
  days_late: number;
}

export interface ClientWorkflowResponse {
  cycle: string;
  engagement_type: EngagementType;
  current_cycles: string[];
  months: string[];
  steps: WorkflowStep[];
  canEdit: boolean;
}

export interface WorkflowClientSummary {
  total: number;
  done: number;
  overdue: number;
  next: { title_ar: string; title_en: string | null; due_date: string; overdue: boolean; days_late: number } | null;
}

export interface WorkflowOverdueStep {
  id: string;
  client_id: string;
  client_name: string;
  account_manager_id: string | null;
  account_manager_name: string | null;
  title_ar: string;
  title_en: string | null;
  cycle: string;
  due_date: string;
  days_late: number;
}
