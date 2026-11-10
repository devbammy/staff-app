// Express app definition, with no side effects (no DB connect, no listen, no
// cron), so tests can import it. Runtime bootstrap lives in server.js.
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import cookieParser from 'cookie-parser';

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

const app = express();
// Trust the proxy (Render/Heroku/Vercel) to ensure secure cookies work
app.set('trust proxy', 1);

app.use(
  cors({
    origin: [
      'http://localhost:5173',
      'https://startech-product-one.vercel.app',
      'https://staff-startechone.com.ng',
      'https://www.staff-startechone.com.ng',
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

app.use(express.json());
app.use(cookieParser());
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Routes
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

// Health check
app.get('/api/health', (_, res) => res.send('Staff Management API is healthy'));

// Keep-alive
app.get('/keep-alive', (_, res) => res.status(204).end());

export default app;
