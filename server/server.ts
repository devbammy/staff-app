import dotenv from 'dotenv';
dotenv.config();

import app from './app.js';
import connectDB from './config/db.js';
import { env } from './config/env.js';
import { ensureDefaultOrganization } from './models/Organization.js';
import { ensureBootstrapAdmin } from './services/authService.js';
import connectCloudinary from './config/cloudinary.js';
import { isEncryptionConfigured } from './lib/crypto.js';

// Cron jobs
import startAutoAbsentJob from './utils/autoAbsentJob.js';
import startAutoWeekendJob from './cronJobs/autoWeekendMark.js';
import startLeaveAccrualJob from './cronJobs/leaveAccrual.js';
import startCelebrationsJob from './cronJobs/celebrations.js';
import startReportScheduleJob from './cronJobs/reportSchedules.js';
import startRetentionJob from './cronJobs/retention.js';

/**
 * 🚀 Bootstrap services in correct order
 */
const bootstrap = async () => {
  try {
    await connectDB();
    await ensureDefaultOrganization(); // [D5]
    const admin = await ensureBootstrapAdmin(); // [SEC-06]
    if (admin === 'created' || admin === 'promoted') {
      console.log(`🔐 Super admin account ${admin} from ADMIN_EMAIL`);
    }
    await connectCloudinary();
    // Throws on a malformed key, so a bad value fails the boot loudly
    if (!isEncryptionConfigured()) {
      console.warn(
        '⚠️ FIELD_ENCRYPTION_KEY is not set: bank and statutory numbers can’t be saved',
      );
    }

    // Scheduled jobs write absences and ₦ penalties, so they are opt-in:
    // on in production (NODE_ENV=production, as on Render) or with
    // RUN_JOBS=true; off for local dev servers. RUN_JOBS=false disables them
    // anywhere.
    if (env.runJobs) {
      startAutoAbsentJob();
      startAutoWeekendJob();
      startLeaveAccrualJob();
      startCelebrationsJob();
      startReportScheduleJob();
      startRetentionJob();
      console.log('✅ Services & scheduled jobs initialized');
    } else {
      console.log(
        '✅ Services initialized (scheduled jobs OFF: set RUN_JOBS=true to enable)',
      );
    }
  } catch (err) {
    console.error('❌ Startup failed:', err);
    process.exit(1);
  }
};

bootstrap();

/**
 * 💓 Keep-alive pinger (Render free tier sleeps after inactivity)
 */
const KEEP_ALIVE =
  process.env.KEEP_ALIVE === 'true' || process.env.NODE_ENV === 'production';

const PING_URL =
  process.env.PING_URL || 'https://staff-management-r8is.onrender.com/keep-alive';

if (KEEP_ALIVE) {
  setInterval(
    async () => {
      try {
        // Built-in fetch (axios removed in the Phase 4 dependency pass)
        const res = await fetch(PING_URL, { signal: AbortSignal.timeout(15_000) });
        console.log(`💓 Keep-alive ping sent (${res.status})`);
      } catch (err) {
        console.error('❌ Ping failed:', (err as Error).message);
      }
    },
    1000 * 60 * 14,
  );
}

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
