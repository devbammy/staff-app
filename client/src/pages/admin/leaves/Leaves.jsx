import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getAllLeaves, updateLeaveStatus } from "../../../api/admin";
import { formatDate } from "../../../components/formatHelper";
import Loader from "../../../components/Loader";
import styles from "./leaves.module.scss";
import AdminHeader from "../../../components/AdminHeader";
import LeaveModal from "../../../components/leave-modal/LeaveModal";

const Leaves = () => {
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [selectedLeave, setSelectedLeave] = useState(null);

  const fetchLeaves = async () => {
    try {
      setLoading(true);
      const res = await getAllLeaves();

      if (res.success) {
        setLeaves(res.data.leaves);
      }
    } catch (err) {
      toast.error("Failed to fetch leaves");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaves();
  }, []);

  const handleStatusChange = async (id, status) => {
    setUpdating(true);
    const res = await updateLeaveStatus(id, { status });
    setUpdating(false);

    // handleResponse never throws; branch on success [UI-01]
    if (!res.success) {
      toast.error(res.message || "Failed to update status");
      return;
    }
    setSelectedLeave(null);
    // Server message includes any absences/penalties reversed [BUG-12]
    toast.success(res.message || `Leave request ${status}`, { duration: 8000 });
    fetchLeaves();
  };

  const pendingCount = leaves?.filter((l) => l.status === "pending").length;

  if (loading) return <Loader text="Fetching leave records..." />;

  return (
    <div className={styles.leavesPage}>
      <AdminHeader />

      <div className={styles.container}>
        <header className={styles.header}>
          <div>
            <h2>Leave Management</h2>
            <p>
              You have <strong>{pendingCount}</strong> pending requests to
              review
            </p>
          </div>
        </header>

        {leaves?.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No leave requests found.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.modernTable}>
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Leave Type</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th className={styles.alignRight}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaves?.map((leave) => (
                  <tr key={leave._id}>
                    <td>
                      <div className={styles.staffInfo}>
                        <div className={styles.avatar}>
                          {leave.staff?.name?.charAt(0) || "S"}
                        </div>
                        <div>
                          <p className={styles.name}>
                            {leave.staff?.name || "Unknown"}
                          </p>
                          <p className={styles.dept}>
                            {leave.staff?.department?.name || "General"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`${styles.typeChip} ${
                          styles[leave.leaveType?.toLowerCase()]
                        }`}
                      >
                        {leave.leaveType}
                      </span>
                    </td>
                    <td>
                      <div className={styles.dateRange}>
                        <span>{formatDate(leave.startDate)}</span>
                        <span className={styles.arrow}>→</span>
                        <span>{formatDate(leave.endDate)}</span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`${styles.statusBadge} ${
                          styles[leave.status?.toLowerCase()]
                        }`}
                      >
                        {leave.status}
                      </span>
                    </td>
                    <td className={styles.alignRight}>
                      <div className={styles.actionGroup}>
                        <button
                          className={styles.viewBtn}
                          onClick={() => setSelectedLeave(leave)}
                        >
                          Details
                        </button>
                        {leave.status === "pending" && (
                          <div className={styles.quickActions}>
                            <button
                              className={styles.approveBtn}
                              onClick={() =>
                                handleStatusChange(leave._id, "approved")
                              }
                              disabled={updating}
                            >
                              Approve
                            </button>
                            <button
                              className={styles.rejectBtn}
                              onClick={() =>
                                handleStatusChange(leave._id, "rejected")
                              }
                              disabled={updating}
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedLeave && (
        <LeaveModal
          updating={updating}
          selectedLeave={selectedLeave}
          setSelectedLeave={setSelectedLeave}
          handleStatusChange={handleStatusChange}
        />
      )}
    </div>
  );
};

export default Leaves;
