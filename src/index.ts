import dns from 'dns';
import net from 'net';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

// Prefer IPv4 on dual-stack hosts so Node fetch avoids Windows IPv6 ETIMEDOUT hiccups.
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import taskRoutes from './routes/tasks';
import commentRoutes from './routes/comments';
import attachmentRoutes from './routes/attachments';
import clientRoutes from './routes/clients';
import projectRoutes from './routes/projects';
import contractRoutes from './routes/contracts';
import contentIdeasRoutes from './routes/content_ideas';
import expensesRoutes from './routes/expenses';
import salariesRoutes from './routes/salaries';
import analyticsRoutes from './routes/finance_analytics';
import salesRoutes from './routes/sales';
import chatRoutes from './routes/chat';
import closedClientRoutes from './routes/closed_clients';
import remindersRoutes from './routes/reminders';
import contentRoutes from './routes/contents';
import clientChatRoutes from './routes/client_chat';
import notesRoutes from './routes/notes';
import campaignsRoutes from './routes/campaigns';
import rolesRoutes from './routes/roles';
import clientOnboardingRoutes from './routes/client_onboarding';
import clientMeetingsRoutes from './routes/client_meetings';
import reportsRoutes from './routes/reports';
import socialRoutes, { outstandWebhookHandler } from './routes/social';
import featureAccessRoutes from './routes/feature_access';
import modelsRoutes from './routes/models';
import accountManagerRoutes from './routes/account_managers';
import workflowRoutes from './routes/workflow';
import { startWorkflowWorker } from './lib/workflow';
import { startSocialSyncWorker } from './lib/socialSyncCron';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    // Allow any origin to support both localhost and vercel.app deployments
    callback(null, true);
  },
  credentials: true,
}));
// Outstand webhook MUST run before express.json() so HMAC verifies raw request bytes
app.post('/api/social/webhooks/outstand', express.raw({ type: 'application/json', limit: '5mb' }), outstandWebhookHandler);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/tasks/:taskId/comments', commentRoutes);
app.use('/api/tasks/:taskId/attachments', attachmentRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/contracts', contractRoutes);
app.use('/api/ideas', contentIdeasRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/salaries', salariesRoutes);
app.use('/api/finance-analytics', analyticsRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/closed-clients', closedClientRoutes);
app.use('/api/reminders', remindersRoutes);
app.use('/api/contents', contentRoutes);
app.use('/api/client-chat', clientChatRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/campaigns', campaignsRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/client-onboarding', clientOnboardingRoutes);
app.use('/api/client-meetings', clientMeetingsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/social', socialRoutes);
app.use('/api/feature-access', featureAccessRoutes);
app.use('/api/models', modelsRoutes);
app.use('/api/account-managers', accountManagerRoutes);
app.use('/api/workflow', workflowRoutes);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Global error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`🚀 Sawaqly CRM Server running on http://localhost:${PORT}`);
  if (process.env.ENABLE_SOCIAL_CRON !== 'false') {
    startSocialSyncWorker();
  }
  // Hourly follow-up of the account manager steps (creates the month's steps, sends overdue reminders).
  if (process.env.ENABLE_WORKFLOW_CRON !== 'false') {
    startWorkflowWorker();
  }
});

export default app;
