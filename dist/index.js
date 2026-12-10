"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dns_1 = __importDefault(require("dns"));
const net_1 = __importDefault(require("net"));
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
// Prefer IPv4 on dual-stack hosts so Node fetch avoids Windows IPv6 ETIMEDOUT hiccups.
dns_1.default.setDefaultResultOrder('ipv4first');
if (typeof net_1.default.setDefaultAutoSelectFamily === 'function') {
    net_1.default.setDefaultAutoSelectFamily(false);
}
const auth_1 = __importDefault(require("./routes/auth"));
const users_1 = __importDefault(require("./routes/users"));
const tasks_1 = __importDefault(require("./routes/tasks"));
const comments_1 = __importDefault(require("./routes/comments"));
const attachments_1 = __importDefault(require("./routes/attachments"));
const clients_1 = __importDefault(require("./routes/clients"));
const projects_1 = __importDefault(require("./routes/projects"));
const contracts_1 = __importDefault(require("./routes/contracts"));
const content_ideas_1 = __importDefault(require("./routes/content_ideas"));
const expenses_1 = __importDefault(require("./routes/expenses"));
const salaries_1 = __importDefault(require("./routes/salaries"));
const finance_analytics_1 = __importDefault(require("./routes/finance_analytics"));
const sales_1 = __importDefault(require("./routes/sales"));
const chat_1 = __importDefault(require("./routes/chat"));
const closed_clients_1 = __importDefault(require("./routes/closed_clients"));
const reminders_1 = __importDefault(require("./routes/reminders"));
const contents_1 = __importDefault(require("./routes/contents"));
const client_chat_1 = __importDefault(require("./routes/client_chat"));
const notes_1 = __importDefault(require("./routes/notes"));
const campaigns_1 = __importDefault(require("./routes/campaigns"));
const roles_1 = __importDefault(require("./routes/roles"));
const client_onboarding_1 = __importDefault(require("./routes/client_onboarding"));
const client_meetings_1 = __importDefault(require("./routes/client_meetings"));
const reports_1 = __importDefault(require("./routes/reports"));
const social_1 = __importStar(require("./routes/social"));
const feature_access_1 = __importDefault(require("./routes/feature_access"));
const models_1 = __importDefault(require("./routes/models"));
const socialSyncCron_1 = require("./lib/socialSyncCron");
dotenv_1.default.config();
const app = (0, express_1.default)();
const PORT = process.env.PORT || 4000;
// Middleware
app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        // Allow any origin to support both localhost and vercel.app deployments
        callback(null, true);
    },
    credentials: true,
}));
// Outstand webhook MUST run before express.json() so HMAC verifies raw request bytes
app.post('/api/social/webhooks/outstand', express_1.default.raw({ type: 'application/json', limit: '5mb' }), social_1.outstandWebhookHandler);
app.use(express_1.default.json({ limit: '10mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '10mb' }));
// Health check
app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
// Routes
app.use('/api/auth', auth_1.default);
app.use('/api/users', users_1.default);
app.use('/api/tasks', tasks_1.default);
app.use('/api/tasks/:taskId/comments', comments_1.default);
app.use('/api/tasks/:taskId/attachments', attachments_1.default);
app.use('/api/clients', clients_1.default);
app.use('/api/projects', projects_1.default);
app.use('/api/contracts', contracts_1.default);
app.use('/api/ideas', content_ideas_1.default);
app.use('/api/expenses', expenses_1.default);
app.use('/api/salaries', salaries_1.default);
app.use('/api/finance-analytics', finance_analytics_1.default);
app.use('/api/sales', sales_1.default);
app.use('/api/chat', chat_1.default);
app.use('/api/closed-clients', closed_clients_1.default);
app.use('/api/reminders', reminders_1.default);
app.use('/api/contents', contents_1.default);
app.use('/api/client-chat', client_chat_1.default);
app.use('/api/notes', notes_1.default);
app.use('/api/campaigns', campaigns_1.default);
app.use('/api/roles', roles_1.default);
app.use('/api/client-onboarding', client_onboarding_1.default);
app.use('/api/client-meetings', client_meetings_1.default);
app.use('/api/reports', reports_1.default);
app.use('/api/social', social_1.default);
app.use('/api/feature-access', feature_access_1.default);
app.use('/api/models', models_1.default);
// 404 handler
app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
});
// Global error handler
app.use((err, _req, res, _next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
});
app.listen(PORT, () => {
    console.log(`🚀 Sawaqly CRM Server running on http://localhost:${PORT}`);
    if (process.env.ENABLE_SOCIAL_CRON !== 'false') {
        (0, socialSyncCron_1.startSocialSyncWorker)();
    }
});
exports.default = app;
