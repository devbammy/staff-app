import { useManager } from '../../../context/ManagerContext';
import styles from './dashboard.module.scss';

const ManagerDashboard = () => {
  const { dashboard, loading } = useManager();

  if (loading)
    return <div className={styles.loading}>Loading dashboard...</div>;
  if (!dashboard) return <div className={styles.error}>No data available</div>;

  const { department, taskStats, notificationStats } = dashboard.data;

  return (
    <div className={styles.dashboardContainer}>
      <header className={styles.header}>
        <h1>{department.name}</h1>
        <span className={styles.badge}>Team Lead Dashboard</span>
      </header>

      <div className={styles.statsGrid}>
        {/* Team Overview Card */}
        <section className={`${styles.card} ${styles.overviewCard}`}>
          <h3>Team Overview</h3>
          <div className={styles.bigStat}>
            <span className={styles.number}>{department.membersCount}</span>
            <span className={styles.label}>Active Members</span>
          </div>
        </section>

        {/* Notification Card */}
        <section className={`${styles.card} ${styles.notifCard}`}>
          <h3>Engagement</h3>
          <div className={styles.engagementDetails}>
            <div className={styles.statLine}>
              <span>Total Notifications Sent</span>
              <strong>{notificationStats.totalSent}</strong>
            </div>
            <div className={styles.progressSection}>
              <div className={styles.progressLabel}>
                <span>Read Rate</span>
                <span>{notificationStats.readRate}%</span>
              </div>
              <div className={styles.progressBar}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${notificationStats.readRate}%` }}
                ></div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Task Breakdown Section */}
      <section className={styles.taskSection}>
        <h3>Task Breakdown</h3>
        <div className={styles.taskGrid}>
          <div className={styles.taskStat}>
            <span className={styles.taskNum}>{taskStats.total}</span>
            <span className={styles.taskLabel}>Total Tasks</span>
          </div>
          <div className={`${styles.taskStat} ${styles.pending}`}>
            <span className={styles.taskNum}>{taskStats.pending}</span>
            <span className={styles.taskLabel}>Pending</span>
          </div>
          <div className={`${styles.taskStat} ${styles.progress}`}>
            <span className={styles.taskNum}>{taskStats.inProgress}</span>
            <span className={styles.taskLabel}>In Progress</span>
          </div>
          <div className={`${styles.taskStat} ${styles.completed}`}>
            <span className={styles.taskNum}>{taskStats.completed}</span>
            <span className={styles.taskLabel}>Completed</span>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ManagerDashboard;
