import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { assets } from '../../../assets';
import {
  getAllStaff,
  getTasks,
  getPendingAttendance,
  getAllTickets,
  getAttendanceForWeek,
} from '../../../api/admin';
import { buildWeeklyAttendanceChartData } from '../../../components/getcurrentWeekDates';
import AttendanceBarChart from '../../../components/attendance-chart/AttendanceChart';
import AdminHeader from '../../../components/AdminHeader';
import Loader from '../../../components/Loader';
import styles from './dashboard.module.scss';

const AdminDashboard = () => {
  const navigate = useNavigate();
  const [summary, setSummary] = useState({
    staffCount: 0,
    taskCount: 0,
    pendingAttendance: 0,
    ticketCount: 0,
  });
  const [summaryData, setSummaryData] = useState(null);
  const [recentTasks, setRecentTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        setLoading(true);

        // handleResponse never throws, so we don't strictly need Promise.allSettled for crash protection,
        // but parallel execution is good.
        // We must check .success on each result.
        const [staffRes, taskRes, attendanceRes, ticketRes, weekRes] =
          await Promise.all([
            getAllStaff(),
            getTasks(),
            getPendingAttendance(),
            getAllTickets(),
            getAttendanceForWeek(),
          ]);

        // 🔍 DEBUGGING: Log failures specifically
        if (!staffRes.success)
          console.error('❌ Staff Fetch Failed:', staffRes.message);
        if (!taskRes.success)
          console.error('❌ Tasks Fetch Failed:', taskRes.message);
        if (!attendanceRes.success)
          console.error('❌ Attendance Fetch Failed:', attendanceRes.message);
        if (!ticketRes.success)
          console.error('❌ Ticket Fetch Failed:', ticketRes.message);

        // Optional: Show toast if CRITICAL data fails
        if (!staffRes.success || !taskRes.success) {
          toast.error('Some dashboard data failed to load. Check console.');
        }

        setSummary({
          staffCount: staffRes?.data?.count ?? 0,
          taskCount: taskRes?.data?.count ?? 0,
          pendingAttendance: attendanceRes?.data?.count ?? 0,
          ticketCount: ticketRes?.data?.tickets?.length ?? 0,
        });

        setRecentTasks(taskRes?.data?.tasks?.slice(-5).reverse() || []);

        if (weekRes.success) {
          const chartData = buildWeeklyAttendanceChartData(
            weekRes.data.attendances,
          );
          setSummaryData(chartData);
        }
      } catch (err) {
        console.error('🔥 Dashboard Fatal Error:', err);
        toast.error('Failed to load dashboard metrics');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, []);

  if (loading) return <Loader text="Assembling your dashboard..." />;

  return (
    <div className={styles.dashboardPage}>
      <AdminHeader />

      <div className={styles.mainContainer}>
        <header className={styles.welcome}>
          <h1>System Overview</h1>
          <p>Here is what's happening across your organization today.</p>
        </header>

        {/* Metric Cards */}
        <div className={styles.metricsGrid}>
          <div className={`${styles.metricCard} ${styles.blue}`}>
            <div className={styles.metricInfo}>
              <span>Total Staff</span>
              <h3>{summary?.staffCount}</h3>
            </div>
            <img src={assets.staff} alt="staff" />
          </div>

          <div className={`${styles.metricCard} ${styles.purple}`}>
            <div className={styles.metricInfo}>
              <span>Active Tasks</span>
              <h3>{summary?.taskCount}</h3>
            </div>
            <img src={assets.taskColored} alt="tasks" />
          </div>

          <div className={`${styles.metricCard} ${styles.orange}`}>
            <div className={styles.metricInfo}>
              <span>Pending Attendance</span>
              <h3>{summary?.pendingAttendance}</h3>
            </div>
            <img src={assets.pending} alt="pending" />
          </div>

          <div className={`${styles.metricCard} ${styles.green}`}>
            <div className={styles.metricInfo}>
              <span>Support Tickets</span>
              <h3>{summary.ticketCount}</h3>
            </div>
            <img src={assets.feedbackColored} alt="tickets" />
          </div>
        </div>

        {/* Charts & Tasks Section */}
        <div className={styles.insightsGrid}>
          <div className={styles.chartContainer}>
            <div className={styles.cardHeader}>
              <h4>Weekly Attendance Trends</h4>
              <p>Visual representation of staff check-ins</p>
            </div>
            <AttendanceBarChart summary={summaryData} />
          </div>

          <div className={styles.tasksContainer}>
            <div className={styles.cardHeader}>
              <h4>Recent Assignments</h4>
              <button
                className={styles.viewAll}
                onClick={() => navigate('/admin/tasks')}
              >
                View All
              </button>
            </div>
            <div className={styles.taskList}>
              {recentTasks.length > 0 ? (
                recentTasks.map((t) => (
                  <div key={t._id} className={styles.taskItem}>
                    <div className={styles.taskMain}>
                      <p className={styles.taskTitle}>{t.title}</p>
                      <span className={styles.taskAssignee}>
                        To:{' '}
                        {typeof t.assignedTo === 'object' &&
                        t.assignedTo !== null
                          ? t.assignedTo.name
                          : 'Unassigned'}
                      </span>
                    </div>
                    <span
                      className={`${styles.statusBadge} ${
                        styles[t.status?.toLowerCase()]
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))
              ) : (
                <p className={styles.empty}>No recent tasks found.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
