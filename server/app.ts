// Express app definition, with no side effects (no DB connect, no listen, no
// cron), so tests can import it. Runtime bootstrap lives in server.js.
import express from 'express';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { logger } from './lib/logger.js';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { errorHandler, notFound } from './middleware/errorHandler.js';

// Routes
import staffRoutes from './routes/staffRoutes.js';
import leaveRoutes from './routes/leaveRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';
import tasksRoutes from './routes/taskRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import ticketRoutes from './routes/ticketRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import departmentRoutes from './routes/departmentRoutes.js';
import managerRoutes from './routes/managerRoutes.js';
import authRoutes from './routes/authRoutes.js';
import peopleRoutes from './routes/peopleRoutes.js';
import timesheetRoutes from './routes/timesheetRoutes.js';
import kioskRoutes from './routes/kioskRoutes.js';
import performanceRoutes from './routes/performanceRoutes.js';
import recruitmentRoutes from './routes/recruitmentRoutes.js';
import careersRoutes from './routes/careersRoutes.js';
import {
  announcementRoutes,
  engagementRoutes,
  policyRoutes,
} from './routes/commsRoutes.js';
import { assetRoutes, expenseRoutes } from './routes/assetExpenseRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import privacyRoutes from './routes/privacyRoutes.js';
import docsRoutes from './routes/docsRoutes.js';
import verifyRoutes from './routes/verifyRoutes.js';

const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'https://startech-product-one.vercel.app',
  'https://staff-startechone.com.ng',
  'https://www.staff-startechone.com.ng',
];

// Comma-separated list in env; falls back to the current deployments [SEC-16]
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  : DEFAULT_ORIGINS;

const app = express();
// Trust the proxy (Render/Heroku/Vercel) to ensure secure cookies work and
// rate limiting sees the real client IP
app.set('trust proxy', 1);

// Security headers. This is a JSON API, so CSP is not needed here. [SEC-13]
app.use(helmet({ contentSecurityPolicy: false }));

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders: ['Content-Type', 'X-Kiosk-Token'],
  }),
);

// gzip JSON lists (staff are often on mobile data); skips small and
// already-compressed responses such as Excel and PDF exports [Phase 4]
app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
// Structured request logs; health/keep-alive pings are skipped to avoid noise
app.use(
  pinoHttp({
    logger,
    autoLogging: {
      // Anonymous feedback and survey answers aren't logged either: the IP
      // and time could identify who sent them [3.7]
      ignore: (req) =>
        /^\/(api\/health|keep-alive)/.test(req.url ?? '') ||
        /^\/api\/engagement\/(feedback|surveys\/[^/]+\/respond)/.test(req.url ?? ''),
    },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
  }),
);

// Brute-force protection on logins: 10 attempts / 15 min / IP [SEC-13]
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: {
    success: false,
    message: 'Too many login attempts. Try again in 15 minutes.',
  },
});
// Codes after a correct password get the same limit [Phase 4]
app.use(['/api/auth/login', '/api/auth/2fa/verify'], loginLimiter);
// Reset requests always return 200, so count every request (not just
// failures): 5 per 15 minutes per IP stops the endpoint being used to spam.
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Try again in 15 minutes.' },
});
app.use(['/api/auth/forgot-password', '/api/auth/reset-password'], resetLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/tasks', tasksRoutes);
app.use('/api/review', reviewRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/manager', managerRoutes);
app.use('/api/people', peopleRoutes);
app.use('/api/timesheets', timesheetRoutes);
app.use('/api/kiosk', kioskRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/recruitment', recruitmentRoutes);
// Public, no sign-in [3.6]
app.use('/api/careers', careersRoutes);
// Engagement and communication [3.7]
app.use('/api/announcements', announcementRoutes);
app.use('/api/policies', policyRoutes);
app.use('/api/engagement', engagementRoutes);
// Assets and expenses [3.8]
app.use('/api/assets', assetRoutes);
app.use('/api/expenses', expenseRoutes);
// Reports and analytics [3.9]
app.use('/api/analytics', analyticsRoutes);
// Personal data rights and retention (NDPA) [Phase 4]
app.use('/api/privacy', privacyRoutes);
// In-app documentation, filtered per viewer [Phase 4]
app.use('/api/docs', docsRoutes);
// Public ID card check from the QR code [ID cards]
app.use('/api/verify', verifyRoutes);

// Health check
// Health: 200 only when the database is connected (usable by Render's
// health check); 503 otherwise so a broken instance is visible.
app.get('/api/health', (_, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? 'ok' : 'degraded',
    db: dbUp ? 'connected' : 'disconnected',
    uptimeSeconds: Math.round(process.uptime()),
    // Which build is live (check after a deploy or rollback) [Phase 4]
    env: process.env.APP_ENV || process.env.NODE_ENV || 'development',
    commit:
      (process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || '').slice(0, 7) || null,
  });
});

// Keep-alive
app.get('/keep-alive', (_, res) => res.status(204).end());

app.use('/api', notFound);
app.use(errorHandler);

export default app;
