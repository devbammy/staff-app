import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import { getMyAttendance } from '../../../api/staff';
import StaffHeader from '../../../components/StaffHeader';
import { formatTime } from '../../../components/formatHelper';
import Loader from '../../../components/Loader';
import styles from './attendance.module.scss';

const RECORDS_PER_PAGE = 7; // Shows a full week at once

const MyAttendance = () => {
  const [attendances, setAttendances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  const fetchAttendance = async () => {
    try {
      setLoading(true);
      const { data, success } = await getMyAttendance();

      if (success) {
        // Sort by date (latest first)
        const sorted = data.attendances.sort(
          (a, b) => new Date(b.date) - new Date(a.date)
        );
        setAttendances(sorted);
      }
    } catch (error) {
      toast.error('Failed to sync attendance logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAttendance();
  }, []);

  // Summary logic for a quick snapshot
  const summary = useMemo(() => {
    const lastSeven = attendances.slice(0, 7);
    return {
      // Late arrivals still attended, so they count toward "present"
      present: lastSeven.filter(
        (r) => r.status === 'present' || r.status === 'late',
      ).length,
      late: lastSeven.filter((r) => r.status === 'late').length,
    };
  }, [attendances]);

  const totalPages = Math.ceil(attendances.length / RECORDS_PER_PAGE);
  const currentRecords = useMemo(() => {
    const start = (currentPage - 1) * RECORDS_PER_PAGE;
    return attendances.slice(start, start + RECORDS_PER_PAGE);
  }, [attendances, currentPage]);

  if (loading) return <Loader text="Retrieving your time logs..." />;

  return (
    <div className={styles.attendancePage}>
      <StaffHeader />

      <div className={styles.container}>
        <header className={styles.pageHeader}>
          <div className={styles.title}>
            <h1>Attendance Logs</h1>
            <p>Review your work hours and clock-in history.</p>
          </div>
          <div className={styles.summaryStrip}>
            <div className={styles.stat}>
              <span>Last 7 Working Days</span>
              <strong>{summary.present}/7 Present</strong>
            </div>
          </div>
        </header>

        {attendances.length === 0 ? (
          <div className={styles.emptyCard}>
            <p>No attendance records found for this period.</p>
          </div>
        ) : (
          <div className={styles.tableCard}>
            <div className={styles.tableWrapper}>
              <table className={styles.customTable}>
                <thead>
                  <tr>
                    <th>Work Date</th>
                    <th>Status</th>
                    <th>Clock In</th>
                    <th>Clock Out</th>
                    <th>Total Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {currentRecords.map((record) => (
                    <tr key={record._id}>
                      <td className={styles.dateCell}>
                        {new Date(record.date).toLocaleDateString('en-NG', {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            styles[record.status]
                          }`}
                        >
                          {record.status}
                        </span>
                      </td>
                      <td className={styles.timeCell}>
                        {record.clockInTime
                          ? formatTime(record.clockInTime)
                          : '--:--'}
                      </td>
                      <td className={styles.timeCell}>
                        {record.clockOutTime
                          ? formatTime(record.clockOutTime)
                          : '--:--'}
                      </td>
                      <td className={styles.hoursCell}>
                        {record.workedHours ? `${record.workedHours} hrs` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <footer className={styles.pagination}>
                <button
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={currentPage === 1}
                >
                  Previous
                </button>
                <div className={styles.pageInfo}>
                  Page <strong>{currentPage}</strong> of {totalPages}
                </div>
                <button
                  onClick={() =>
                    setCurrentPage((p) => Math.min(p + 1, totalPages))
                  }
                  disabled={currentPage === totalPages}
                >
                  Next
                </button>
              </footer>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MyAttendance;
