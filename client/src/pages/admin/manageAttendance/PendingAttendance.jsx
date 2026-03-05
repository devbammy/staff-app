import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import {
  changeAttendanceStatus,
  getPendingAttendance,
  bulkAttendanceStatus,
} from '../../../api/admin';
import { toast } from 'sonner';
import { formatTime } from '../../../components/formatHelper';
import Loader from '../../../components/Loader';
import styles from './manageAttendance.module.scss';

const PendingAttendance = () => {
  const [pendingList, setpendingList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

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

  // Toggle individual selection
  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  // Toggle "Select All"
  const toggleSelectAll = () => {
    if (selectedIds.length === pendingList.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingList.map((a) => a._id));
    }
  };

  const handleBulkUpdate = async (status) => {
    if (selectedIds.length === 0)
      return toast.error('Please select records first');

    try {
      setLoading(true);
      const res = await bulkAttendanceStatus(selectedIds, status);

      if (res.success) {
        toast.success(res.message);
        setSelectedIds([]);
        await fetchPendingAttendance();
      } else {
        toast.error(res.message);
      }
    } catch (error) {
      toast.error('Bulk update failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.attendance}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.headerRow}>
          <h3>Pending Attendance</h3>

          {/* Render Bulk Actions only if items are selected */}
          {selectedIds.length > 0 && (
            <div className={styles.bulkActionsBar}>
              <span>{selectedIds.length} records selected</span>
              <div className={styles.btnGroup}>
                <button
                  onClick={() => handleBulkUpdate('present')}
                  className={styles.approveBtn}
                >
                  Mark Present
                </button>
                <button
                  onClick={() => handleBulkUpdate('absent')}
                  className={styles.rejectBtn}
                >
                  Mark Absent
                </button>
              </div>
            </div>
          )}
        </div>

        {loading ? (
          <Loader text="Loading pending attendance..." />
        ) : pendingList?.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No pending attendance found.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.checkboxCol}>
                    <input
                      type="checkbox"
                      onChange={toggleSelectAll}
                      checked={
                        pendingList.length > 0 &&
                        selectedIds.length === pendingList.length
                      }
                    />
                  </th>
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
                {/* Using toReversed() to show latest first without mutating state */}
                {pendingList.toReversed().map((a, index) => {
                  const isSelected = selectedIds.includes(a._id);
                  return (
                    <tr
                      key={a._id}
                      className={isSelected ? styles.selectedRow : ''}
                    >
                      <td>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(a._id)}
                        />
                      </td>
                      <td>{index + 1}</td>
                      <td className={styles.staffName}>
                        {a.staff?.name || 'N/A'}
                      </td>
                      <td>
                        {a.date ? new Date(a.date).toLocaleDateString() : '—'}
                      </td>
                      <td>{formatTime(a.clockInTime) || '—'}</td>
                      <td>{formatTime(a.clockOutTime) || '—'}</td>
                      <td>
                        <span
                          className={`${styles.status} ${styles[a.status]}`}
                        >
                          {a.status}
                        </span>
                      </td>
                      <td className={styles.actions}>
                        <button
                          onClick={() => handleStatusChange(a._id, 'present')}
                          className={styles.approveBtn}
                          disabled={selectedIds.length > 0} // Disable single actions if bulk is active
                        >
                          Present
                        </button>
                        <button
                          onClick={() => handleStatusChange(a._id, 'absent')}
                          className={styles.rejectBtn}
                          disabled={selectedIds.length > 0}
                        >
                          Absent
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default PendingAttendance;
