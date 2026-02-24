import express from 'express';
import dotenv from 'dotenv';
import connectDB from './config/db.js';
import morgan from 'morgan';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import axios from 'axios';
import connectCloudinary from './config/cloudinary.js';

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

// Cron jobs
import startAutoAbsentJob from './utils/autoAbsentJob.js';
import startAutoWeekendJob from './cronJobs/autoWeekendMark.js';

dotenv.config();

const app = express();
// Trust the proxy (Render/Heroku/Vercel) to ensure secure cookies work
app.set('trust proxy', 1);

/**
 * 🚀 Bootstrap services in correct order
 */
const bootstrap = async () => {
  try {
    await connectDB();
    await connectCloudinary();

    // ✅ Start cron jobs ONLY after DB is ready
    startAutoAbsentJob();
    startAutoWeekendJob();

    console.log('✅ Services & cron jobs initialized');
  } catch (err) {
    console.error('❌ Startup failed:', err);
    process.exit(1);
  }
};

bootstrap();

// Middleware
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
app.use(morgan('dev'));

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

/**
 * 💓 Keep-alive pinger
 */
const KEEP_ALIVE =
  process.env.KEEP_ALIVE === 'true' || process.env.NODE_ENV === 'production';

const PING_URL =
  process.env.PING_URL ||
  'https://staff-management-r8is.onrender.com/keep-alive';

// staff-management-r8is.onrender.com

https: if (KEEP_ALIVE) {
  setInterval(
    async () => {
      try {
        await axios.get(PING_URL);
        console.log('💓 Keep-alive ping sent');
      } catch (err) {
        console.error('❌ Ping failed:', err.message);
      }
    },
    1000 * 60 * 14,
  );
}

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
