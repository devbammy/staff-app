import { useEffect, useState } from 'react';
import { fetchRecommendations } from '../../../api/admin';
import styles from './recommendations.module.scss';
import { toast } from 'sonner';

const Recommendations = () => {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetchRecommendations();
        if (res?.success) setData(res.data.data);
      } catch (error) {
        toast.error('Failed to load department insights');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading)
    return <div className={styles.loader}>Analyzing department data...</div>;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h2>Performance Insights</h2>
        <p>AI-driven recommendations based on department activity</p>
      </header>

      <div className={styles.grid}>
        {data?.map((d, i) => (
          <div key={i} className={styles.card}>
            <div className={styles.cardHeader}>
              <h3>{d.department}</h3>
              <span className={styles.memberCount}>{d.members} Members</span>
            </div>

            <div className={styles.statsBar}>
              <div className={styles.statItem}>
                <span className={styles.label}>Tasks</span>
                <span className={styles.value}>{d.stats.tasks}</span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.label}>Pending</span>
                <span className={styles.value}>{d.stats.pending}</span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.label}>Avg. Time</span>
                <span className={styles.value}>
                  {d.stats.avgCompletionTimeHours}h
                </span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.label}>Read Rate</span>
                <span className={styles.value}>
                  {d.stats.avgNotificationReadRate}%
                </span>
              </div>
            </div>

            <div className={styles.recommendationSection}>
              <h4>Recommendations</h4>
              {d.recommendations.length === 0 ? (
                <div className={styles.successState}>
                  <span className={styles.icon}>✓</span>
                  <p>Team is performing above target</p>
                </div>
              ) : (
                <ul className={styles.recommendationList}>
                  {d.recommendations.map((r, idx) => (
                    <li key={idx} className={styles.recItem}>
                      <span className={styles.bullet}>•</span>
                      {r}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Recommendations;
