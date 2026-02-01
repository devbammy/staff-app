import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import { getMyLeaves } from '../../../api/staff';
import StaffHeader from '../../../components/StaffHeader';
import Loader from '../../../components/Loader';
import styles from './leave.module.scss';

const LeaveStatus = () => {
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLeaves = async () => {
      try {
        const res = await getMyLeaves();
        if (res.success) {
          setLeaves(res.data.leaves || []);
        } else {
          toast.error(res.message || 'Failed to load records');
        }
      } catch (error) {
        toast.error('Failed to fetch leave requests');
      } finally {
        setLoading(false);
      }
    };
    fetchLeaves();
  }, []);

  // Quick stats for the top bar
  const stats = useMemo(
    () => ({
      total: leaves.length,
      pending: leaves.filter((l) => l.status === 'pending').length,
      approved: leaves.filter((l) => l.status === 'approved').length,
    }),
    [leaves]
  );

  if (loading) return <Loader text="Fetching leave history..." />;

  return (
    <div className={styles.leaveStatusPage}>
      <StaffHeader title="Leave History" />

      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.titleArea}>
            <h1>My Leave Requests</h1>
            <p>View the status of your current and past applications.</p>
          </div>
          <div className={styles.summaryGrid}>
            <div className={styles.statItem}>
              <span>Pending</span>
              <strong>{stats.pending}</strong>
            </div>
            <div className={styles.statItem}>
              <span>Approved</span>
              <strong>{stats.approved}</strong>
            </div>
          </div>
        </header>

        <div className={styles.tableCard}>
          {leaves.length === 0 ? (
            <div className={styles.empty}>
              <p>You haven't submitted any leave requests yet.</p>
            </div>
          ) : (
            <div className={styles.tableWrapper}>
              <table className={styles.customTable}>
                <thead>
                  <tr>
                    <th>Leave Type</th>
                    <th>Date Range</th>
                    <th>Reason</th>
                    <th>Applied On</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.map((leave) => (
                    <tr key={leave._id}>
                      <td className={styles.typeCell}>{leave.leaveType}</td>
                      <td className={styles.dateCell}>
                        {new Date(leave.startDate).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                        })}
                        <span> → </span>
                        {new Date(leave.endDate).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </td>
                      <td className={styles.reasonCell}>{leave.reason}</td>
                      <td className={styles.appliedCell}>
                        {new Date(leave.createdAt).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            styles[leave.status.toLowerCase()]
                          }`}
                        >
                          {leave.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LeaveStatus;
