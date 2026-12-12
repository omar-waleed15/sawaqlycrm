import { toCairoISOString } from './dateUtils';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('access_token');
}

function sanitizePayloadDates(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizePayloadDates);

  const result: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    const keyLower = key.toLowerCase();
    if (typeof val === 'string' && (keyLower.includes('date') || keyLower.includes('time')) && val.includes('T')) {
      result[key] = toCairoISOString(val);
    } else if (typeof val === 'object' && val !== null) {
      result[key] = sanitizePayloadDates(val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) return false;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!res.ok) return false;
    const data = await res.json();
    if (data.access_token && data.refresh_token) {
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** A failed API call. `code` is the server's stable error code (for example "post_not_imported"), when it sent one. */
export class ApiError extends Error {
  status: number;
  code?: string;
  data: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let body = options.body;
  if (typeof body === 'string' && body.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(body);
      const sanitized = sanitizePayloadDates(parsed);
      body = JSON.stringify(sanitized);
    } catch (e) {
      // Keep original body if parsing fails
    }
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      cache: 'no-store',
      ...options,
      body,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        ...headers,
      },
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const isAuthEndpoint = endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/refresh');
      if (!isAuthEndpoint && (res.status === 401 || data.error === 'Invalid or expired token')) {
        if (!isRefreshing) {
          isRefreshing = true;
          refreshPromise = attemptTokenRefresh().finally(() => {
            isRefreshing = false;
            refreshPromise = null;
          });
        }

        const refreshSuccess = await (refreshPromise || Promise.resolve(false));

        if (refreshSuccess) {
          const newToken = getToken();
          const newHeaders = { ...headers };
          if (newToken) {
            newHeaders['Authorization'] = `Bearer ${newToken}`;
          }

          const retryRes = await fetch(`${API_BASE}${endpoint}`, {
            cache: 'no-store',
            ...options,
            body,
            headers: {
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              'Pragma': 'no-cache',
              ...newHeaders,
            },
          });

          const retryData = await retryRes.json().catch(() => ({}));
          if (retryRes.ok) {
            return retryData as T;
          }
        }

        if (typeof window !== 'undefined') {
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          if (window.location.pathname !== '/login') {
            window.location.href = '/login';
          }
        }
      }
      throw new ApiError(
        data.error || `HTTP ${res.status}`,
        res.status,
        typeof data.code === 'string' ? data.code : undefined,
        data && typeof data === 'object' ? data : {}
      );
    }

    return data as T;
  } catch (err: any) {
    if (err instanceof TypeError && err.message === 'Failed to fetch') {
      throw new ApiError('Network error: Unable to reach backend API', 0, 'network');
    }
    throw err;
  }
}

function uploadFile(
  endpoint: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${endpoint}`);

    const token = getToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.round((e.loaded / e.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = { error: xhr.responseText };
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        if (xhr.status === 401 || data.error === 'Invalid or expired token') {
          if (typeof window !== 'undefined') {
            localStorage.removeItem('access_token');
            localStorage.removeItem('refresh_token');
            if (window.location.pathname !== '/login') {
              window.location.href = '/login';
            }
          }
        }
        reject(new Error(data.error || `HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload'));
    xhr.send(formData);
  });
}

// Auth
export const authApi = {
  login: (email: string, password: string) =>
    request<{ access_token: string; refresh_token: string; user: import('@/types').User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  refresh: (refreshToken: string) =>
    request<{ access_token: string; refresh_token: string; user: import('@/types').User }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
  me: () => request<{ user: import('@/types').User }>('/auth/me'),
  logout: () => request('/auth/logout', { method: 'POST' }),
};

// Users
export const usersApi = {
  list: () => request<{ users: import('@/types').User[] }>('/users'),
  get: (id: string) => request<{ user: import('@/types').User }>(`/users/${id}`),
  create: (data: { name: string; email: string; password: string; role: string; phone?: string | null }) =>
    request<{ user: import('@/types').User }>('/users', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').User & { password?: string }>) =>
    request<{ user: import('@/types').User }>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/users/${id}`, { method: 'DELETE' }),
  updateProfile: (data: Partial<import('@/types').User & { password?: string; currentPassword?: string }>) =>
    request<{ user: import('@/types').User }>('/users/profile', { method: 'PUT', body: JSON.stringify(data) }),
  uploadAvatar: (file: File) => {
    const formData = new FormData();
    formData.append('avatar', file);
    return uploadFile('/users/profile/avatar', formData) as Promise<{ publicUrl: string; user?: import('@/types').User }>;
  },
  performance: (startDate?: string, endDate?: string) => {
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    const query = params.toString() ? `?${params.toString()}` : '';
    return request<{ performance: import('@/types').UserPerformanceRecord[] }>(`/users/performance${query}`);
  },
};

// Tasks
export const tasksApi = {
  list: (params?: { status?: string; priority?: string; assignee_id?: string; archived?: string; client_id?: string }) => {
    const query = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return request<{ tasks: import('@/types').Task[] }>(`/tasks${query}`);
  },
  daily: () => request<{ tasks: import('@/types').Task[] }>('/tasks/daily'),
  stats: () => request<{ stats: import('@/types').DashboardStats }>('/tasks/stats'),
  get: (id: string) => request<{ task: import('@/types').Task }>(`/tasks/${id}`),
  create: async (data: Partial<import('@/types').Task> & { assignee_ids?: string[] }) => {
    const res = await request<{ task: import('@/types').Task }>('/tasks', { method: 'POST', body: JSON.stringify(data) });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-task-created', { detail: res.task }));
    }
    return res;
  },
  update: async (id: string, data: Partial<import('@/types').Task> & { assignee_ids?: string[] }) => {
    const res = await request<{ task: import('@/types').Task }>(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-task-updated', { detail: res.task }));
    }
    return res;
  },
  delete: async (id: string) => {
    const res = await request(`/tasks/${id}`, { method: 'DELETE' });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-task-deleted', { detail: { id } }));
    }
    return res;
  },
  addAssignee: (taskId: string, userId: string) =>
    request<{ task: import('@/types').Task }>(`/tasks/${taskId}/assignees`, { method: 'POST', body: JSON.stringify({ user_id: userId }) }),
  removeAssignee: (taskId: string, userId: string) =>
    request<{ task: import('@/types').Task }>(`/tasks/${taskId}/assignees/${userId}`, { method: 'DELETE' }),
  updateAssignee: (taskId: string, userId: string, data: { status?: string; feedback?: string; rating?: number; due_date?: string }) =>
    request<{ task: import('@/types').Task }>(`/tasks/${taskId}/assignees/${userId}`, { method: 'PUT', body: JSON.stringify(data) }),
  startTimer: (id: string) =>
    request<{ task: import('@/types').Task }>(`/tasks/${id}/timer/start`, { method: 'POST' }),
  stopTimer: (id: string) =>
    request<{ task: import('@/types').Task }>(`/tasks/${id}/timer/stop`, { method: 'POST' }),
  getTarget: (userId: string, month: string) =>
    request<{ target: import('@/types').TaskTarget | null }>(`/tasks/target/${userId}/${month}`),
  setTarget: (userId: string, month: string, targetTasks: number) =>
    request<{ target: import('@/types').TaskTarget }>('/tasks/target', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, month, target_tasks: targetTasks }),
    }),
  getProgress: (userId: string, month: string) =>
    request<{ target: number; completedTasks: number; progressPercent: number }>(`/tasks/target/${userId}/${month}/progress`),
};

// Comments
export const commentsApi = {
  list: (taskId: string) =>
    request<{ comments: import('@/types').Comment[] }>(`/tasks/${taskId}/comments`),
  create: (taskId: string, content: string) =>
    request<{ comment: import('@/types').Comment }>(`/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
};

// Global Chat
export const chatApi = {
  list: () =>
    request<{ messages: import('@/types').ChatMessage[] }>('/chat'),
  create: (content: string) =>
    request<{ message: import('@/types').ChatMessage }>('/chat', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
};

// Attachments
export const attachmentsApi = {
  upload: (taskId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return uploadFile(`/tasks/${taskId}/attachments`, formData);
  },
  delete: (taskId: string, attachmentId: string) =>
    request(`/tasks/${taskId}/attachments/${attachmentId}`, { method: 'DELETE' }),
};

// Clients
export const clientsApi = {
  list: () => request<{ clients: import('@/types').Client[] }>('/clients'),
  create: (data: Partial<import('@/types').Client>) =>
    request<{ client: import('@/types').Client }>('/clients', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').Client>) =>
    request<{ client: import('@/types').Client }>(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/clients/${id}`, { method: 'DELETE' }),
  customReport: (startDate: string, endDate: string) =>
    request<{ clients: any[] }>(`/clients/reports/custom?startDate=${startDate}&endDate=${endDate}`),
};

// Projects
export const projectsApi = {
  list: () => request<{ projects: import('@/types').Project[] }>('/projects'),
  create: (data: Partial<import('@/types').Project>) =>
    request<{ project: import('@/types').Project }>('/projects', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').Project>) =>
    request<{ project: import('@/types').Project }>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/projects/${id}`, { method: 'DELETE' }),
};

// Contracts
export const contractsApi = {
  list: () => request<{ contracts: import('@/types').Contract[] }>('/contracts'),
  create: (data: Partial<import('@/types').Contract>) =>
    request<{ contract: import('@/types').Contract }>('/contracts', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').Contract>) =>
    request<{ contract: import('@/types').Contract }>(`/contracts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/contracts/${id}`, { method: 'DELETE' }),
  stats: () => request<{ stats: import('@/types').FinanceStats }>('/contracts/finance-stats'),
  markInstallmentPaid: (contractId: string, installmentId: string, paid: boolean) =>
    request<{ installment: import('@/types').ContractInstallment }>(`/contracts/${contractId}/installments/${installmentId}/paid`, {
      method: 'PATCH',
      body: JSON.stringify({ paid }),
    }),
};

// Content Ideas
export const contentIdeasApi = {
  list: () => request<{ ideas: import('@/types').ContentIdea[] }>('/ideas'),
  create: (data: Partial<import('@/types').ContentIdea>) =>
    request<{ idea: import('@/types').ContentIdea }>('/ideas', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').ContentIdea>) =>
    request<{ idea: import('@/types').ContentIdea }>(`/ideas/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/ideas/${id}`, { method: 'DELETE' }),
};

// Expenses
export const expensesApi = {
  list: (params?: { category?: string; month?: string }) => {
    const query = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return request<{ expenses: import('@/types').Expense[] }>(`/expenses${query}`);
  },
  stats: () => request<{ stats: import('@/types').ExpenseStats }>('/expenses/stats'),
  create: (data: Partial<import('@/types').Expense>) =>
    request<{ expense: import('@/types').Expense }>('/expenses', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<import('@/types').Expense>) =>
    request<{ expense: import('@/types').Expense }>(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/expenses/${id}`, { method: 'DELETE' }),
};

// Salaries
export const salariesApi = {
  list: (params?: { month?: string }) => {
    const query = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return request<{ salaries: import('@/types').Salary[] }>(`/salaries${query}`);
  },
  getMySalary: (params?: { month?: string }) => {
    const query = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return request<{ salary: import('@/types').Salary | null; availableMonths: string[] }>(`/salaries/my-salary${query}`);
  },
  create: (data: any) =>
    request<{ salary: import('@/types').Salary }>('/salaries', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) =>
    request<{ salary: import('@/types').Salary }>(`/salaries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request(`/salaries/${id}`, { method: 'DELETE' }),
  markInstallmentPaid: (salaryId: string, instId: string, paid: boolean) =>
    request(`/salaries/${salaryId}/installments/${instId}/paid`, { method: 'PATCH', body: JSON.stringify({ paid }) }),
  createPenalty: (salaryId: string, data: { amount: number; notes?: string }) =>
    request<{ penalty: import('@/types').SalaryPenalty }>(`/salaries/${salaryId}/penalties`, { method: 'POST', body: JSON.stringify(data) }),
  deletePenalty: (salaryId: string, id: string) =>
    request(`/salaries/${salaryId}/penalties/${id}`, { method: 'DELETE' }),
  createBonus: (salaryId: string, data: { amount: number; notes?: string }) =>
    request<{ bonus: import('@/types').SalaryBonus }>(`/salaries/${salaryId}/bonuses`, { method: 'POST', body: JSON.stringify(data) }),
  deleteBonus: (salaryId: string, id: string) =>
    request(`/salaries/${salaryId}/bonuses/${id}`, { method: 'DELETE' }),
  createAdvance: (salaryId: string, data: { amount: number; notes?: string; date?: string }) =>
    request<{ advance: import('@/types').SalaryAdvance }>(`/salaries/${salaryId}/advances`, { method: 'POST', body: JSON.stringify(data) }),
  deleteAdvance: (salaryId: string, id: string) =>
    request(`/salaries/${salaryId}/advances/${id}`, { method: 'DELETE' }),
};

// Finance Analytics
export const financeAnalyticsApi = {
  getDashboard: () => request<import('@/types').FinanceAnalyticsPayload>('/finance-analytics'),
  customReport: (startDate: string, endDate: string) =>
    request<{ lineItems: any[] }>(`/finance-analytics/custom-report?startDate=${startDate}&endDate=${endDate}`),
};

// Sales API
export const salesApi = {
  getDashboard: (userId?: string) => request<import('@/types').SalesDashboardData>(`/sales/dashboard${userId ? `?userId=${userId}` : ''}`),
  getCalendarEvents: (params?: { userId?: string }) => {
    const query = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return request<{
      meetings: import('@/types').Client[];
      clientMeetings?: import('@/types').ClientMeeting[];
      callLogs: import('@/types').SalesCallLog[];
      contracts: import('@/types').Contract[];
      salesReps: import('@/types').User[];
    }>(`/sales/calendar-events${query}`);
  },
  getLead: (leadId: string) =>
    request<{ lead: import('@/types').Client; callLogs: import('@/types').SalesCallLog[] }>(`/sales/leads/${leadId}`),
  getTarget: (userId: string, month: string) =>
    request<{ target: import('@/types').SalesTarget | null }>(`/sales/target/${userId}/${month}`),
  setTarget: (userId: string, month: string, targetAmount: number) =>
    request<{ target: import('@/types').SalesTarget }>('/sales/target', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, month, target_amount: targetAmount }),
    }),
  createLead: (data: { name: string; company?: string; email?: string; address?: string; phone: string; pipeline_stage?: string } | { name: string; company?: string; email?: string; address?: string; phone: string; pipeline_stage?: string }[]) =>
    request<{ lead?: import('@/types').Client; leads?: import('@/types').Client[] }>('/sales/leads', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  logCall: (leadId: string, data: {
    notes?: string;
    outcome: string;
    meeting_date?: string;
    meeting_attendees?: string[];
    meeting_notes?: string;
    meeting_title?: string;
    brief_questions?: import('@/types').BriefQuestionItem[];
    brief_answers?: import('@/types').BriefAnswersMap;
  }) => {
    const payload = { ...data };
    if (payload.meeting_date) {
      payload.meeting_date = toCairoISOString(payload.meeting_date);
    }
    return request<{ lead: import('@/types').Client; meeting?: import('@/types').ClientMeeting | null }>(`/sales/leads/${leadId}/calls`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  closeWon: (leadId: string, data?: {
    name?: string;
    amount?: number;
    is_recurring?: boolean;
    billing_cycle?: string;
    start_date?: string;
    renewal_date?: string;
    tasks?: {
      title: string;
      description?: string;
      priority: string;
      dueDate?: string;
      contentType?: string;
      contentDescription?: string;
    }[];
  }) =>
    request<{
      message: string;
      contract?: import('@/types').Contract;
      tasks?: import('@/types').Task[];
    }>(`/sales/leads/${leadId}/close-won`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),
};

// Closed Clients
export const closedClientsApi = {
  list: () => request<{ clients: import('@/types').Client[] }>('/closed-clients'),
  get: (id: string) => request<{ client: import('@/types').Client }>(`/closed-clients/${id}`),

  // FAQ
  listFaq: (clientId: string) =>
    request<{ faq: import('@/types').ClientFAQ[] }>(`/closed-clients/${clientId}/faq`),
  createFaq: (clientId: string, data: { question: string; answer: string; sort_order?: number }) =>
    request<{ faq: import('@/types').ClientFAQ }>(`/closed-clients/${clientId}/faq`, { method: 'POST', body: JSON.stringify(data) }),
  updateFaq: (clientId: string, faqId: string, data: Partial<import('@/types').ClientFAQ>) =>
    request<{ faq: import('@/types').ClientFAQ }>(`/closed-clients/${clientId}/faq/${faqId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFaq: (clientId: string, faqId: string) =>
    request(`/closed-clients/${clientId}/faq/${faqId}`, { method: 'DELETE' }),

  // Content Plans
  listPlans: (clientId: string) =>
    request<{ plans: import('@/types').ClientContentPlan[] }>(`/closed-clients/${clientId}/content-plans`),
  createPlan: (clientId: string, data: Partial<import('@/types').ClientContentPlan>) =>
    request<{ plan: import('@/types').ClientContentPlan }>(`/closed-clients/${clientId}/content-plans`, { method: 'POST', body: JSON.stringify(data) }),
  updatePlan: (clientId: string, planId: string, data: Partial<import('@/types').ClientContentPlan>) =>
    request<{ plan: import('@/types').ClientContentPlan }>(`/closed-clients/${clientId}/content-plans/${planId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePlan: (clientId: string, planId: string) =>
    request(`/closed-clients/${clientId}/content-plans/${planId}`, { method: 'DELETE' }),

  // Ideas
  listIdeas: (clientId: string) =>
    request<{ ideas: import('@/types').ClientIdea[] }>(`/closed-clients/${clientId}/ideas`),
  createIdea: (clientId: string, data: Partial<import('@/types').ClientIdea>) =>
    request<{ idea: import('@/types').ClientIdea }>(`/closed-clients/${clientId}/ideas`, { method: 'POST', body: JSON.stringify(data) }),
  updateIdea: (clientId: string, ideaId: string, data: Partial<import('@/types').ClientIdea>) =>
    request<{ idea: import('@/types').ClientIdea }>(`/closed-clients/${clientId}/ideas/${ideaId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteIdea: (clientId: string, ideaId: string) =>
    request(`/closed-clients/${clientId}/ideas/${ideaId}`, { method: 'DELETE' }),
  uploadIdeaAttachment: (clientId: string, formData: FormData) =>
    uploadFile(`/closed-clients/${clientId}/ideas/upload`, formData) as Promise<{ public_url: string; filename: string }>,

  // Monthly KPI targets (the Admin sets them; everyone with access to the client can see them)
  getKpiTargets: (clientId: string, month: string) =>
    request<import('@/types').ClientKpiTargetsResponse>(`/closed-clients/${clientId}/kpi-targets?month=${month}`),
  saveKpiTargets: (
    clientId: string,
    data: { month: string; notes?: string | null } & Partial<Record<import('@/types').KpiTargetMetric, number | null>>
  ) => request<{ ok: boolean }>(`/closed-clients/${clientId}/kpi-targets`, { method: 'PUT', body: JSON.stringify(data) }),

  // Reports
  listReports: (clientId: string) =>
    request<{ reports: import('@/types').ClientReport[] }>(`/closed-clients/${clientId}/reports`),
  getMonthlyCounts: (clientId: string, month: string) =>
    request<{ month: string; counts: { num_posts: number; num_reels: number; num_stories: number; num_photos: number } }>(`/closed-clients/${clientId}/reports/monthly-counts?month=${month}`),
  createReport: (clientId: string, data: Partial<import('@/types').ClientReport>) =>
    request<{ report: import('@/types').ClientReport }>(`/closed-clients/${clientId}/reports`, { method: 'POST', body: JSON.stringify(data) }),
  updateReport: (clientId: string, reportId: string, data: Partial<import('@/types').ClientReport>) =>
    request<{ report: import('@/types').ClientReport }>(`/closed-clients/${clientId}/reports/${reportId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteReport: (clientId: string, reportId: string) =>
    request(`/closed-clients/${clientId}/reports/${reportId}`, { method: 'DELETE' }),
};

// Reminders API
export const remindersApi = {
  list: () => request<{ reminders: import('@/types').Reminder[] }>('/reminders'),
  /** At most one unread reminder sent to the signed-in user (for the sidebar dot). Older servers return the full list, which still works. */
  listUnreadInbox: () => request<{ reminders: import('@/types').Reminder[] }>('/reminders?inbox_unread=1'),
  uploadAttachment: (formData: FormData) =>
    uploadFile('/reminders/upload', formData) as Promise<import('@/types').ReminderAttachment>,
  create: (data: { receiver_ids: string[]; content: string; attachments?: import('@/types').ReminderAttachment[]; review_link?: string }) =>
    request<{ reminders: import('@/types').Reminder[] }>('/reminders', { method: 'POST', body: JSON.stringify(data) }),
  markRead: (id: string) =>
    request<{ reminder: import('@/types').Reminder }>(`/reminders/${id}/read`, { method: 'PUT' }),
  markDone: (id: string) =>
    request<{ reminder: import('@/types').Reminder }>(`/reminders/${id}/done`, { method: 'PUT' }),
  delete: (id: string) =>
    request(`/reminders/${id}`, { method: 'DELETE' }),
};

// Contents API
export const contentsApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : '';
    return request<{ contents: import('@/types').ContentItem[] }>(`/contents${qs}`);
  },
  create: (data: Partial<import('@/types').ContentItem>) =>
    request<{ content: import('@/types').ContentItem }>('/contents', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<import('@/types').ContentItem>) =>
    request<{ content: import('@/types').ContentItem }>(`/contents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request(`/contents/${id}`, { method: 'DELETE' }),
  upload: (formData: FormData, onProgress?: (percent: number) => void) =>
    uploadFile('/contents/upload', formData, onProgress) as Promise<{ public_urls: string[] }>,
};

// Client Chat API
export const clientChatApi = {
  listRooms: () => request<{ rooms: any[] }>('/client-chat/rooms'),
  listMessages: (clientId: string) => request<{ messages: any[] }>(`/client-chat/rooms/${clientId}/messages`),
  sendMessage: (clientId: string, content: string) =>
    request<{ message: any }>(`/client-chat/rooms/${clientId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
};

// Personal Notes API
export const notesApi = {
  list: () => request<{ notes: import('@/types').PersonalNote[] }>('/notes'),
  create: (data: Partial<import('@/types').PersonalNote>) =>
    request<{ note: import('@/types').PersonalNote }>('/notes', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<import('@/types').PersonalNote>) =>
    request<{ note: import('@/types').PersonalNote }>(`/notes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  delete: (id: string) => request(`/notes/${id}`, { method: 'DELETE' }),
};

// Campaigns API
export const campaignsApi = {
  list: () => request<{ campaigns: any[] }>('/campaigns'),
  create: (name: string, messageTemplate: string, file: File) => {
    const formData = new FormData();
    formData.append('name', name);
    formData.append('message_template', messageTemplate);
    formData.append('file', file);
    return uploadFile('/campaigns', formData) as Promise<{ campaign: any }>;
  },
  triggerAction: (id: string, action: 'start' | 'pause') =>
    request<{ campaign: any }>(`/campaigns/${id}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  delete: (id: string) => request(`/campaigns/${id}`, { method: 'DELETE' }),
};

export interface RoleData {
  id: string;
  role_key: string;
  description: string;
  general_roles?: string;
  job_description?: string;
  job_roles?: string;
  non_negotiables?: string;
  updated_at: string;
  updated_by: string | null;
}

// Roles API
export const rolesApi = {
  list: () => request<{ roles: RoleData[] }>('/roles'),
  update: (roleKey: string, data: Partial<RoleData>) =>
    request<{ role: RoleData }>(`/roles/${roleKey}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
};

// Client Onboarding / Directory API
export const clientOnboardingApi = {
  get: (clientId: string) =>
    request<{
      client: import('@/types').Client;
      onboarding: import('@/types').ClientOnboarding;
      can_view_social_credentials: boolean;
      can_edit_brief_questions?: boolean;
      meetings?: import('@/types').ClientMeeting[];
    }>(`/client-onboarding/${clientId}`),

  update: (clientId: string, data: Partial<import('@/types').ClientOnboarding>) =>
    request<{
      onboarding: import('@/types').ClientOnboarding;
      can_view_social_credentials: boolean;
      can_edit_brief_questions?: boolean;
    }>(`/client-onboarding/${clientId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  updateStep: (clientId: string, stepNum: number, body: { stepData: any; completedSteps?: number[]; currentStep?: number }) =>
    request<{
      onboarding: import('@/types').ClientOnboarding;
      can_view_social_credentials?: boolean;
    }>(`/client-onboarding/${clientId}/step/${stepNum}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  getBriefTemplate: () =>
    request<{
      questions: import('@/types').BriefQuestionItem[];
      can_edit: boolean;
    }>('/client-onboarding/brief-template'),

  updateBriefTemplate: (questions: import('@/types').BriefQuestionItem[]) =>
    request<{
      questions: import('@/types').BriefQuestionItem[];
    }>('/client-onboarding/brief-template', {
      method: 'PUT',
      body: JSON.stringify({ questions }),
    }),

  resetBriefTemplate: () =>
    request<{
      questions: import('@/types').BriefQuestionItem[];
    }>('/client-onboarding/brief-template/reset', {
      method: 'POST',
    }),

  syncClientDefaults: (clientId: string) =>
    request<{
      onboarding: import('@/types').ClientOnboarding;
      added_count: number;
    }>(`/client-onboarding/${clientId}/brief-questions/sync-defaults`, {
      method: 'POST',
    }),

  resetClientBriefQuestions: (clientId: string) =>
    request<{
      onboarding: import('@/types').ClientOnboarding;
    }>(`/client-onboarding/${clientId}/brief-questions/reset`, {
      method: 'POST',
    }),

  getCredentialsAccess: () =>
    request<{
      can_view: boolean;
      policy?: import('@/types').SocialCredentialsAccessPolicy;
    }>('/client-onboarding/credentials-access'),

  updateCredentialsAccess: (policy: import('@/types').SocialCredentialsAccessPolicy) =>
    request<{ policy: import('@/types').SocialCredentialsAccessPolicy }>('/client-onboarding/credentials-access', {
      method: 'PUT',
      body: JSON.stringify(policy),
    }),

  uploadAsset: (clientId: string, file: File, category: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    return uploadFile(`/client-onboarding/${clientId}/upload`, formData) as Promise<{ file: import('@/types').OnboardingUploadedFile }>;
  },

  deleteAsset: (clientId: string, storage_path: string) =>
    request(`/client-onboarding/${clientId}/upload`, {
      method: 'DELETE',
      body: JSON.stringify({ storage_path }),
    }),
};

// Client Meetings & Pre-Meeting Briefs API
export const clientMeetingsApi = {
  list: (params?: { clientId?: string; status?: string; upcoming?: boolean }) => {
    const q = new URLSearchParams();
    if (params?.clientId) q.set('clientId', params.clientId);
    if (params?.status) q.set('status', params.status);
    if (params?.upcoming) q.set('upcoming', 'true');
    const qs = q.toString();
    return request<{
      meetings: import('@/types').ClientMeeting[];
      can_edit_brief_questions: boolean;
      migration_required?: boolean;
    }>(`/client-meetings${qs ? `?${qs}` : ''}`);
  },

  get: (meetingId: string) =>
    request<{
      meeting: import('@/types').ClientMeeting;
      client: import('@/types').Client | null;
      client_brief_questions: import('@/types').BriefQuestionItem[];
      client_master_answers: import('@/types').BriefAnswersMap;
      can_edit_brief_questions: boolean;
    }>(`/client-meetings/${meetingId}`),

  create: (data: {
    client_id: string;
    title?: string;
    meeting_type?: import('@/types').ClientMeetingType;
    scheduled_at: string;
    location_or_link?: string;
    notes?: string;
    attendee_ids?: string[];
    brief_questions?: import('@/types').BriefQuestionItem[];
    brief_answers?: import('@/types').BriefAnswersMap;
    prefill_from_client?: boolean;
  }) =>
    request<{
      meeting: import('@/types').ClientMeeting;
      can_edit_brief_questions: boolean;
    }>('/client-meetings', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (
    meetingId: string,
    data: {
      title?: string;
      meeting_type?: import('@/types').ClientMeetingType;
      scheduled_at?: string;
      location_or_link?: string;
      notes?: string;
      attendee_ids?: string[];
      status?: import('@/types').ClientMeetingStatus;
      brief_questions?: import('@/types').BriefQuestionItem[];
      brief_answers?: import('@/types').BriefAnswersMap;
      sync_answers_to_client_brief?: boolean;
      sync_questions_to_client_brief?: boolean;
    }
  ) =>
    request<{
      meeting: import('@/types').ClientMeeting;
      can_edit_brief_questions: boolean;
    }>(`/client-meetings/${meetingId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (meetingId: string) =>
    request<{ message: string }>(`/client-meetings/${meetingId}`, {
      method: 'DELETE',
    }),
};

export const reportsApi = {
  getDailyLogs: (date?: string, clientId?: string) => {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    if (clientId) params.append('clientId', clientId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ date: string; clients: any[]; totalLogs: number }>(`/reports/daily${qs}`);
  },
  addDailyLog: (data: { client_id: string; content: string; category?: string; log_date?: string }) =>
    request<{ log: import('@/types').ClientDailyLog }>('/reports/daily', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateDailyLog: (id: string, data: { content?: string; category?: string }) =>
    request<{ log: import('@/types').ClientDailyLog }>(`/reports/daily/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteDailyLog: (id: string) =>
    request<{ success: boolean }>(`/reports/daily/${id}`, {
      method: 'DELETE',
    }),
  getMonthlyReports: (month?: string) => {
    const qs = month ? `?month=${month}` : '';
    return request<{ month: string; clients: any[] }>(`/reports/monthly${qs}`);
  },
  saveMonthlyReport: (formData: FormData) =>
    uploadFile('/reports/monthly', formData) as Promise<{ report: import('@/types').ClientReport }>,
  deleteMonthlyReport: (id: string) =>
    request<{ success: boolean }>(`/reports/monthly/${id}`, {
      method: 'DELETE',
    }),
  uploadImage: (file: File, folder: string = 'general') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    return uploadFile('/reports/upload', fd) as Promise<{ url: string }>;
  },
  exportClientMonthlyReport: async (
    clientId: string,
    month: string,
    format: 'xlsx' | 'docx' | 'pdf',
    lang: 'en' | 'ar',
    fallbackFilename?: string
  ) => {
    const qs = new URLSearchParams({ month, format, lang }).toString();
    return downloadAuthorizedFile(
      `/reports/monthly/${clientId}/export?${qs}`,
      fallbackFilename || `client_report_${month}.${format}`
    );
  },
  fetchClientMonthlyReportHtml: async (
    clientId: string,
    month: string,
    lang: 'en' | 'ar'
  ): Promise<string> => {
    const qs = new URLSearchParams({ month, format: 'html', lang }).toString();
    const res = await fetchWithAuth(`/reports/monthly/${clientId}/export?${qs}`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    return res.text();
  },
  exportAllMonthlyReports: async (month: string, lang: 'en' | 'ar') => {
    const qs = new URLSearchParams({ month, lang }).toString();
    return downloadAuthorizedFile(
      `/reports/monthly/export-all?${qs}`,
      `monthly_reports_${month}.xlsx`
    );
  },
  syncFromOutstand: (client_id: string, report_month: string) =>
    request<{ report: import('@/types').ClientReport; summary: any }>('/reports/monthly/sync-outstand', {
      method: 'POST',
      body: JSON.stringify({ client_id, report_month }),
    }),
  getCustomCatalog: () =>
    request<import('@/types').CustomReportCatalog>('/reports/custom/catalog'),
  previewCustomReport: (config: import('@/types').CustomReportConfig) =>
    request<{ report: import('@/types').AssembledCustomReport }>('/reports/custom/preview', {
      method: 'POST',
      body: JSON.stringify(config),
    }),
  exportCustomReport: async (
    format: import('@/types').CustomReportExportFormat,
    payload: { config?: import('@/types').CustomReportConfig; savedReportId?: string; fallbackFilename?: string }
  ) => {
    return downloadAuthorizedFile(
      '/reports/custom/export',
      payload.fallbackFilename || `custom_report.${format}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, config: payload.config, savedReportId: payload.savedReportId }),
      }
    );
  },
  fetchCustomReportHtml: async (payload: {
    config?: import('@/types').CustomReportConfig;
    savedReportId?: string;
  }): Promise<string> => {
    const res = await fetchWithAuth('/reports/custom/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'html', config: payload.config, savedReportId: payload.savedReportId }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    return res.text();
  },
  listCustomReports: (params?: { clientId?: string; templatesOnly?: boolean }) => {
    const q = new URLSearchParams();
    if (params?.clientId) q.set('clientId', params.clientId);
    if (params?.templatesOnly) q.set('templatesOnly', 'true');
    const qs = q.toString() ? `?${q.toString()}` : '';
    return request<{ reports: import('@/types').SavedCustomReport[]; warning?: string }>(`/reports/custom${qs}`);
  },
  saveCustomReport: (data: {
    config: import('@/types').CustomReportConfig;
    title?: string;
    isTemplate?: boolean;
    syncToClientPortal?: boolean;
  }) =>
    request<{ report: import('@/types').SavedCustomReport }>('/reports/custom', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteCustomReport: (id: string) =>
    request<{ success: boolean }>(`/reports/custom/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

// Outstand.so Social Hub, Analytics, Scheduling & Unified Inbox API
export const socialApi = {
  getUsage: () =>
    request<{
      usage: any;
      webhookConfig: { hasSecret: boolean; recommendedUrl: string; orgId: string | null };
    }>('/social/usage'),
  listNetworks: () => request<{ networks: any; configured?: string[] }>('/social/networks'),
  getWebhookLogs: () => request<{ logs: any[] }>('/social/webhooks/logs'),
  listAccounts: (params?: { clientId?: string; unmappedOnly?: boolean }) => {
    const sp = new URLSearchParams();
    if (params?.clientId) sp.set('clientId', params.clientId);
    if (params?.unmappedOnly) sp.set('unmappedOnly', 'true');
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return request<{
      accounts: import('@/types').SocialAccount[];
      unmappedAccounts: import('@/types').SocialAccount[];
      allAccounts: import('@/types').SocialAccount[];
    }>(`/social/accounts${qs}`);
  },
  syncAccounts: () =>
    request<{
      syncedCount: number;
      unmappedCount: number;
      accounts: import('@/types').SocialAccount[];
    }>('/social/accounts/sync', { method: 'POST' }),
  assignAccount: (id: string, client_id: string, run_initial_import = true) =>
    request<{ account: import('@/types').SocialAccount; initialImport: any }>(
      `/social/accounts/${encodeURIComponent(id)}/assign`,
      {
        method: 'PATCH',
        body: JSON.stringify({ client_id, run_initial_import }),
      }
    ),
  startOAuth: (data: { network: string; clientId: string; redirectUri?: string; includeMessagingScopes?: boolean }) =>
    request<{ authUrl: string; raw?: any }>('/social/oauth/start', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getPendingOAuth: (sessionToken: string) =>
    request<any>(`/social/oauth/pending/${encodeURIComponent(sessionToken)}`),
  finalizePendingOAuth: (sessionToken: string, data: { accountIds: string[]; clientId?: string; network?: string }) =>
    request<{
      finalized: any;
      importedJobs: any[];
      autoAssigned?: boolean;
      connectedCount?: number;
      unassignedAccountIds?: string[];
    }>(
      `/social/oauth/finalize/${encodeURIComponent(sessionToken)}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    ),
  disconnectAccount: (id: string, localOnly = false) =>
    request<{ success: boolean }>(
      `/social/accounts/${encodeURIComponent(id)}${localOnly ? '?localOnly=true' : ''}`,
      { method: 'DELETE' }
    ),
  getClientOverview: (
    clientId: string,
    params?: {
      since?: string;
      until?: string;
      accountId?: string;
      platform?: string;
      months?: number;
      sortBy?: string;
      refresh?: boolean;
    }
  ) => {
    const sp = new URLSearchParams();
    if (params?.since) sp.set('since', params.since);
    if (params?.until) sp.set('until', params.until);
    if (params?.accountId) sp.set('accountId', params.accountId);
    if (params?.platform) sp.set('platform', params.platform);
    if (params?.months) sp.set('months', String(params.months));
    if (params?.sortBy) sp.set('sortBy', params.sortBy);
    if (params?.refresh) sp.set('refresh', 'true');
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return request<import('@/types').SocialAnalyticsOverview>(
      `/social/clients/${encodeURIComponent(clientId)}/overview${qs}`
    );
  },
  syncClientHistory: (
    clientId: string,
    data?: { months?: number; includePostImport?: boolean; forceRefresh?: boolean }
  ) =>
    request<{ syncedAccounts: number; totalMonthsSynced: number; queuedImports: number; warning?: string }>(
      `/social/clients/${encodeURIComponent(clientId)}/sync-history`,
      { method: 'POST', body: JSON.stringify(data || {}) }
    ),
  getAgencyOverview: (refresh = false) =>
    request<{ clients: any[] }>(`/social/overview/agency${refresh ? '?refresh=true' : ''}`),
  syncAccountMetrics: (accountId: string, data?: { since?: string; until?: string }) =>
    request<{ success: boolean; result: any }>(
      `/social/accounts/${encodeURIComponent(accountId)}/sync-metrics`,
      { method: 'POST', body: JSON.stringify(data || {}) }
    ),
  getPostAnalytics: (outstandPostId: string, includeRetention = false) =>
    request<{ analytics: any }>(
      `/social/posts/${encodeURIComponent(outstandPostId)}/analytics${includeRetention ? '?includeRetention=true' : ''}`
    ),
  importAccountPosts: (accountId: string, data?: { since?: string; until?: string; limit?: number }) =>
    request<{ job?: any; skippedReason?: string }>(
      `/social/accounts/${encodeURIComponent(accountId)}/import`,
      { method: 'POST', body: JSON.stringify(data || {}) }
    ),
  listImportJobs: (accountId: string) =>
    request<{ jobs: any[] }>(`/social/accounts/${encodeURIComponent(accountId)}/imports`),
  getImportJob: (accountId: string, importId: string) =>
    request<{
      job: { status: string; imported_count?: number; skipped_count?: number; failed_count?: number; error?: string | null };
      sync: 'waiting' | 'running' | 'done';
      totals: { posts: number; hiddenReelCopies: number } | null;
    }>(`/social/accounts/${encodeURIComponent(accountId)}/imports/${encodeURIComponent(importId)}`),
  /** Import the last 24 hours of posts from every linked page, one client's pages, or one account. */
  importTodayPosts: (scope: { clientId?: string; accountId?: string } = {}) =>
    request<{
      since: string;
      jobs: Array<{ accountId: string; accountName: string; platform: string; importId: string }>;
      failures: Array<{ accountId: string; accountName: string; platform: string; error: string; code: string }>;
    }>('/social/import-today', { method: 'POST', body: JSON.stringify(scope) }),
  importTodayStatus: (jobs: Array<{ accountId: string; importId: string }>) =>
    request<{
      statuses: Array<{
        accountId: string;
        importId: string;
        status: string;
        sync: 'waiting' | 'running' | 'done';
        imported: number;
        skipped: number;
        failed: number;
        error: string | null;
      }>;
    }>('/social/import-today/status', { method: 'POST', body: JSON.stringify({ jobs }) }),
  getUnreadInboxCount: () =>
    request<{ unreadDms: number; openComments: number; total: number }>('/social/inbox/unread-count'),
  listConversations: (params?: {
    clientId?: string;
    accountId?: string;
    network?: string;
    status?: string;
    unreadOnly?: boolean;
    /** true: full pull from Outstand; 'recent': cheap shared pull used for live polling. */
    sync?: boolean | 'recent';
  }) => {
    const sp = new URLSearchParams();
    if (params?.clientId) sp.set('clientId', params.clientId);
    if (params?.accountId) sp.set('accountId', params.accountId);
    if (params?.network) sp.set('network', params.network);
    if (params?.status) sp.set('status', params.status);
    if (params?.unreadOnly) sp.set('unreadOnly', 'true');
    if (params?.sync) sp.set('sync', params.sync === 'recent' ? 'recent' : 'true');
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return request<{ conversations: import('@/types').SocialConversation[]; syncError?: string | null }>(
      `/social/inbox/conversations${qs}`
    );
  },
  listConversationMessages: (id: string, sync = true) =>
    request<{
      conversation: import('@/types').SocialConversation;
      messages: import('@/types').SocialMessage[];
      syncError?: string | null;
    }>(`/social/inbox/conversations/${encodeURIComponent(id)}/messages?sync=${sync}`),
  replyConversation: (
    id: string,
    data: {
      content?: string;
      media_urls?: string[];
      scheduled_at?: string;
      instagram?: Record<string, any>;
    }
  ) =>
    request<{ message: import('@/types').SocialMessage; warning?: string }>(
      `/social/inbox/conversations/${encodeURIComponent(id)}/reply`,
      { method: 'POST', body: JSON.stringify(data) }
    ),
  markConversationRead: (id: string) =>
    request<{ success: boolean }>(`/social/inbox/conversations/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),
  updateConversationStatus: (id: string, status: 'open' | 'resolved' | 'archived') =>
    request<{ conversation: import('@/types').SocialConversation }>(
      `/social/inbox/conversations/${encodeURIComponent(id)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    ),
  reactToMessage: (conversationId: string, messageId: string, emoji: string) =>
    request<{ success: boolean; reaction: string | null }>(
      `/social/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/react`,
      { method: 'POST', body: JSON.stringify({ emoji }) }
    ),
  listComments: (params?: {
    clientId?: string;
    accountId?: string;
    network?: string;
    status?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.clientId) sp.set('clientId', params.clientId);
    if (params?.accountId) sp.set('accountId', params.accountId);
    if (params?.network) sp.set('network', params.network);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return request<{ comments: import('@/types').SocialComment[] }>(`/social/inbox/comments${qs}`);
  },
  syncPostComments: (outstandPostId: string, accountId?: string) =>
    request<{ syncedCount: number }>(
      `/social/inbox/posts/${encodeURIComponent(outstandPostId)}/sync-comments`,
      { method: 'POST', body: JSON.stringify({ accountId }) }
    ),
  replyComment: (commentRowId: string, content: string) =>
    request<{ reply: any }>(`/social/inbox/comments/${encodeURIComponent(commentRowId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  privateReplyComment: (
    commentRowId: string,
    data: { content: string; quick_replies?: Array<{ title: string; id: string }> }
  ) =>
    request<{ result: any }>(
      `/social/inbox/comments/${encodeURIComponent(commentRowId)}/private-reply`,
      { method: 'POST', body: JSON.stringify(data) }
    ),
  hideComment: (commentRowId: string, hidden: boolean) =>
    request<{ success: boolean; hidden: boolean }>(
      `/social/inbox/comments/${encodeURIComponent(commentRowId)}/hide`,
      { method: 'PATCH', body: JSON.stringify({ hidden }) }
    ),
  deleteComment: (commentRowId: string) =>
    request<{ success: boolean }>(`/social/inbox/comments/${encodeURIComponent(commentRowId)}`, {
      method: 'DELETE',
    }),
  getModeratorStats: (params?: { since?: string; until?: string }) => {
    const sp = new URLSearchParams();
    if (params?.since) sp.set('since', params.since);
    if (params?.until) sp.set('until', params.until);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return request<{ stats: import('@/types').SocialReplyStat[] }>(
      `/social/inbox/moderator-stats${qs}`
    );
  },
  uploadMediaToOutstand: (file: File, onProgress?: (percent: number) => void) => {
    const fd = new FormData();
    fd.append('file', file);
    return uploadFile('/social/media/upload', fd, onProgress) as Promise<{ id: string; url: string }>;
  },
  publishContent: (contentId: string, data?: { publish_mode?: string; scheduled_date?: string }) =>
    request<any>(`/social/posts/publish-content/${encodeURIComponent(contentId)}`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),
  cancelPost: (outstandPostId: string) =>
    request<{ success: boolean }>(`/social/posts/${encodeURIComponent(outstandPostId)}/cancel`, {
      method: 'POST',
    }),
  deleteRemotePost: (outstandPostId: string) =>
    request<{ success: boolean }>(`/social/posts/${encodeURIComponent(outstandPostId)}/remote`, {
      method: 'DELETE',
    }),
};

async function fetchWithAuth(endpoint: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const buildHeaders = (authToken: string | null): Record<string, string> => ({
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    ...(init.headers as Record<string, string>),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  let res = await fetch(`${API_BASE}${endpoint}`, {
    cache: 'no-store',
    ...init,
    headers: buildHeaders(token),
  });

  if (res.status === 401) {
    if (!isRefreshing) {
      isRefreshing = true;
      refreshPromise = attemptTokenRefresh().finally(() => {
        isRefreshing = false;
        refreshPromise = null;
      });
    }
    const refreshed = await (refreshPromise || Promise.resolve(false));
    if (refreshed) {
      res = await fetch(`${API_BASE}${endpoint}`, {
        cache: 'no-store',
        ...init,
        headers: buildHeaders(getToken()),
      });
    }
  }

  return res;
}

async function downloadAuthorizedFile(
  endpoint: string,
  fallbackFilename: string,
  init: RequestInit = {}
): Promise<void> {
  const res = await fetchWithAuth(endpoint, init);
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    const err = new Error(errData.error || `HTTP ${res.status}`) as Error & { code?: string };
    if (errData.code) err.code = errData.code;
    throw err;
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const asciiMatch = disposition.match(/filename="([^"]+)"/i);
  const filename = utf8Match
    ? decodeURIComponent(utf8Match[1])
    : asciiMatch
      ? asciiMatch[1]
      : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Feature Access Control API ─────────────────────────────────────────────
export const featureAccessApi = {
  me: () =>
    request<{ features: Record<string, boolean>; policyVersion: number; updatedAt: string }>(
      '/feature-access/me'
    ),

  getPolicy: () =>
    request<import('@/types').FeatureAccessPolicyResponse>('/feature-access/policy'),

  updatePolicy: (payload: {
    roles?: Record<string, Record<string, boolean>>;
    users?: Record<string, Record<string, import('@/types').FeatureUserOverride>>;
  }) =>
    request<{ policy: import('@/types').FeatureAccessPolicy }>('/feature-access/policy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  resetPolicy: (payload: { scope: 'all' | 'role' | 'user'; role?: string; userId?: string }) =>
    request<{ policy: import('@/types').FeatureAccessPolicy }>('/feature-access/reset', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

// ── Account Manager KPIs API ───────────────────────────────────────────────
export const accountManagersApi = {
  performance: (month: string) =>
    request<import('@/types').AmPerformanceResponse>(`/account-managers/performance?month=${encodeURIComponent(month)}`),
  assignments: () =>
    request<import('@/types').AmAssignmentsResponse>('/account-managers/assignments'),
  assign: (clientId: string, accountManagerId: string | null) =>
    request<{ client: { id: string; account_manager_id: string | null } }>(`/account-managers/assignments/${clientId}`, {
      method: 'PUT',
      body: JSON.stringify({ account_manager_id: accountManagerId }),
    }),
};

export const workflowApi = {
  templates: () => request<{ templates: import('@/types').WorkflowTemplate[] }>('/workflow/templates'),
  addTemplate: (data: Partial<import('@/types').WorkflowTemplate>) =>
    request<{ template: import('@/types').WorkflowTemplate }>('/workflow/templates', { method: 'POST', body: JSON.stringify(data) }),
  updateTemplate: (id: string, data: Partial<import('@/types').WorkflowTemplate>) =>
    request<{ template: import('@/types').WorkflowTemplate; resynced?: number }>(`/workflow/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  client: (clientId: string, cycle?: string) =>
    request<import('@/types').ClientWorkflowResponse>(`/workflow/clients/${clientId}${cycle ? `?cycle=${encodeURIComponent(cycle)}` : ''}`),
  summary: () => request<{ clients: Record<string, import('@/types').WorkflowClientSummary> }>('/workflow/summary'),
  overdue: () => request<{ steps: import('@/types').WorkflowOverdueStep[] }>('/workflow/overdue'),
  updateStep: (stepId: string, data: { action: 'done' | 'undo' | 'skip' | 'reschedule'; scheduled_date?: string | null; due_date?: string; notes?: string | null }) =>
    request<{ step: import('@/types').WorkflowStep }>(`/workflow/steps/${stepId}`, { method: 'PUT', body: JSON.stringify(data) }),
};

// ── Team Models Directory API ──────────────────────────────────────────────
export const modelsApi = {
  list: () =>
    request<{ models: import('@/types').TeamModel[]; warning?: string }>('/models'),

  create: (data: { name: string; phone: string; notes?: string | null }) =>
    request<{ model: import('@/types').TeamModel }>('/models', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: { name?: string; phone?: string; notes?: string | null }) =>
    request<{ model: import('@/types').TeamModel }>(`/models/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/models/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadPhotos: (id: string, files: File[]) => {
    const fd = new FormData();
    for (const file of files) {
      fd.append('photos', file);
    }
    return uploadFile(`/models/${encodeURIComponent(id)}/photos`, fd) as Promise<{
      model: import('@/types').TeamModel;
    }>;
  },

  setPrimaryPhoto: (id: string, photoId: string) =>
    request<{ model: import('@/types').TeamModel }>(
      `/models/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}/primary`,
      { method: 'PUT' }
    ),

  deletePhoto: (id: string, photoId: string) =>
    request<{ model: import('@/types').TeamModel }>(
      `/models/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`,
      { method: 'DELETE' }
    ),
};




