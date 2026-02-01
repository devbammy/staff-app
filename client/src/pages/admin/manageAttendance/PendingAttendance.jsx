import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import {
  changeAttendanceStatus,
  getPendingAttendance,
} from '../../../api/admin';
import styles from './manageAttendance.module.scss';
import { toast } from 'sonner';
import { formatTime } from '../../../components/formatHelper';
import Loader from '../../../components/Loader';

const PendingAttendance = () => {
  const [pendingList, setpendingList] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchPendingAttendance = async () => {
    try {
      setLoading(true);
      const { data, success, message } = await getPendingAttendance();
      if (success) {
        setpendingList(data?.attendances || []);
      } else {
        toast.error(message);
      }
    } catch (error) {
      console.error('Failed to fetch attendance:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      const res = await changeAttendanceStatus(id, status);
      toast.success(res?.message || `Attendance marked ${status}`);
      await fetchPendingAttendance();
    } catch (error) {
      console.error('Failed to update attendance status:', error);
    }
  };

  useEffect(() => {
    fetchPendingAttendance();
  }, []);

  return (
    <div className={styles.attendance}>
      <AdminHeader />

      <div className={styles.container}>
        <h3>Pending Attendance</h3>

        {loading ? (
          <Loader text="Loading pending attendance..." />
        ) : pendingList?.length === 0 ? (
          <p>No pending attendance found.</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>#</th>
                <th>Staff</th>
                <th>Date</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {pendingList?.map((a, index) => (
                <tr key={a._id}>
                  <td>{index + 1}</td>
                  <td>{a.staff?.name || 'N/A'}</td>
                  <td>
                    {a.date ? new Date(a.date).toLocaleDateString() : '—'}
                  </td>
                  <td>{formatTime(a.clockInTime) || '—'}</td>
                  <td>{formatTime(a.clockOutTime) || '—'}</td>

                  <td>
                    <span className={`${styles.status} ${styles[a.status]}`}>
                      {a.status}
                    </span>
                  </td>
                  <td className={styles.actions}>
                    <button
                      onClick={() => handleStatusChange(a._id, 'present')}
                      className={styles.approveBtn}
                    >
                      Present
                    </button>
                    <button
                      onClick={() => handleStatusChange(a._id, 'absent')}
                      className={styles.rejectBtn}
                    >
                      Absent
                    </button>

                    {/* <button
                      className="btn"
                      onClick={() => exportCsv(a.staff._id)}
                      disabled={exporting}
                    >
                      {exporting ? 'Exporting...' : 'Export CSV'}
                    </button> */}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default PendingAttendance;
