import { useEffect, useState } from 'react';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { assets } from '../../../assets';
import { toast } from 'sonner';
import {
  getMyTasks,
  getMyLeaves,
  getMyReviews,
  getMyPayRoll,
  getMyAttendance,
} from '../../../api/staff';
import { formatCurrency } from '../../../components/formatHelper';
import { Eye, EyeSlash } from 'iconsax-reactjs';
import StaffHeader from '../../../components/StaffHeader';
import Loader from '../../../components/Loader';
import styles from './dashboard.module.scss';

const StaffDashboard = () => {
  const { staff } = useStaffAuth();
  const [summary, setSummary] = useState({
    taskCount: 0,
    leaveCount: 0,
    reviewCount: 0,
    payrollCount: 0,
    attendanceCount: 0,
    myTaskCount: [],
  });

  const [recentTasks, setRecentTasks] = useState([]);
  const [recentReviews, setRecentReviews] = useState([]);
  const [recentLeaves, setRecentLeaves] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [latestNet, setLatestNet] = useState(null);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        setLoading(true);
        const [taskRes, leaveRes, reviewRes, payrollRes, attendanceRes] =
          await Promise.all([
            getMyTasks(),
            getMyLeaves(),
            getMyReviews(),
            getMyPayRoll(),
            getMyAttendance(),
          ]);

        setSummary({
          taskCount: taskRes?.data?.tasks?.length || 0,
          leaveCount: leaveRes?.data?.leaves?.length || 0,
          reviewCount: reviewRes?.data?.reviews?.length || 0,
          payrollCount: payrollRes?.data?.payrolls?.length || 0,
          attendanceCount: attendanceRes?.data?.count || 0,
          myTask: taskRes?.data?.tasks,
        });

        // Latest payslip net pay (payrolls come sorted newest month first) [UI-09]
        setLatestNet(payrollRes?.data?.payrolls?.[0]?.netSalary ?? null);

        // APIs return newest first, so take from the front [UI-06]
        setRecentTasks(taskRes?.data?.tasks?.slice(0, 4) || []);
        setRecentReviews(reviewRes?.data?.reviews?.slice(0, 3) || []);
        setRecentLeaves(leaveRes?.data?.leaves?.slice(0, 4) || []);
      } catch (error) {
        toast.error('Failed to sync dashboard data');
      } finally {
        setLoading(false);
      }
    };

    if (staff?._id) fetchDashboardData();
  }, [staff?._id]);

  const taskCount = summary?.myTask?.filter(
    (t) => t.status === 'pending' || t.status === 'in-progress',
  )?.length;

  if (loading) return <Loader text="Setting up your workspace..." />;

  // mask salary

  const toggleVisibility = () => setIsVisible(!isVisible);
  const maskValue = (value) => (isVisible ? formatCurrency(value) : '••••••');

  return (
    <div className={styles.staffDashboardPage}>
      <StaffHeader />

      <div className={styles.mainContent}>
        {/* Welcome Section */}
        <header className={styles.welcomeHero}>
          <div className={styles.textSide}>
            <h1>Hello, {staff?.name?.split(' ')[0] || 'Staff'}! 👋</h1>
            <p>
              Welcome back.
              {taskCount > 0 ? (
                <>
                  {' '}
                  You have <strong>{taskCount}</strong> active tasks to look at
                  today.
                </>
              ) : (
                <> You have no active tasks today.</>
              )}
            </p>
          </div>
          <div className={styles.payPreview}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>Last Net Pay</span>
              <span
                onClick={toggleVisibility}
                className={styles.iconButton}
                type="button"
                aria-label={isVisible ? 'Hide salary' : 'Show salary'}
              >
                {isVisible ? <EyeSlash size={14} /> : <Eye size={14} />}
              </span>
            </div>

            <h2>{latestNet === null ? '—' : maskValue(latestNet)}</h2>
          </div>
        </header>

        {/* Quick Stats Grid */}
        <div className={styles.statsGrid}>
          <div className={styles.statMiniCard}>
            <div className={`${styles.iconBox} ${styles.blue}`}>
              <img src={assets.taskColored} alt="" />
            </div>
            <div className={styles.info}>
              <h3>{summary.taskCount}</h3>
              <p>Tasks</p>
            </div>
          </div>
          <div className={styles.statMiniCard}>
            <div className={`${styles.iconBox} ${styles.orange}`}>
              <img src={assets.leaveColored} alt="" />
            </div>
            <div className={styles.info}>
              <h3>{summary.leaveCount}</h3>
              <p>Leaves</p>
            </div>
          </div>
          <div className={styles.statMiniCard}>
            <div className={`${styles.iconBox} ${styles.green}`}>
              <img src={assets.attendanceColored} alt="" />
            </div>
            <div className={styles.info}>
              <h3>{summary.attendanceCount}</h3>
              <p>Attendance</p>
            </div>
          </div>
          <div className={styles.statMiniCard}>
            <div className={`${styles.iconBox} ${styles.purple}`}>
              <img src={assets.feedbackColored} alt="" />
            </div>
            <div className={styles.info}>
              <h3>{summary.reviewCount}</h3>
              <p>Reviews</p>
            </div>
          </div>
        </div>

        {/* Info Bento Grid */}
        <div className={styles.bentoGrid}>
          {/* Tasks Column */}
          <div className={styles.gridCard}>
            <div className={styles.cardHeader}>
              <h4>Current Tasks</h4>
              <button className={styles.textBtn}>View All</button>
            </div>
            <div className={styles.list}>
              {recentTasks.length > 0 ? (
                recentTasks.map((t) => (
                  <div key={t._id} className={styles.listItem}>
                    <p>{t.title}</p>
                    <span
                      className={`${styles.tag} ${
                        styles[t.status?.toLowerCase()]
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))
              ) : (
                <p className={styles.emptyMsg}>You're all caught up!</p>
              )}
            </div>
          </div>

          {/* Leaves Column */}
          <div className={styles.gridCard}>
            <div className={styles.cardHeader}>
              <h4>Leave History</h4>
              <button className={styles.textBtn}>Request Leave</button>
            </div>
            <div className={styles.list}>
              {recentLeaves.length > 0 ? (
                recentLeaves.map((l) => (
                  <div key={l._id} className={styles.listItem}>
                    <p>{l.reason}</p>
                    <span
                      className={`${styles.dot} ${
                        styles[l.status?.toLowerCase()]
                      }`}
                    ></span>
                  </div>
                ))
              ) : (
                <p className={styles.emptyMsg}>No leave requests found.</p>
              )}
            </div>
          </div>

          {/* Performance Summary (Wide) */}
          <div className={`${styles.gridCard} ${styles.fullWidth}`}>
            <h4>Performance Reviews</h4>
            <div className={styles.tableWrapper}>
              <table>
                <thead>
                  <tr>
                    <th>Month/Period</th>
                    <th>Rating</th>
                    <th>Manager Feedback</th>
                  </tr>
                </thead>
                <tbody>
                  {recentReviews.map((r) => (
                    <tr key={r._id}>
                      <td className={styles.bold}>{r.period || 'N/A'}</td>
                      <td>
                        <span className={styles.ratingBox}>
                          ⭐ {r.rating?.toFixed(1)}
                        </span>
                      </td>
                      <td className={styles.commentCell}>{r.comments}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StaffDashboard;
