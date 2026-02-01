import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { applyForLeave } from '../../../api/staff';
import StaffHeader from '../../../components/StaffHeader';
import styles from './leave.module.scss';

const Leave = () => {
  const nav = useNavigate();
  const { staff } = useStaffAuth();
  const [formData, setFormData] = useState({
    leaveType: '',
    startDate: '',
    endDate: '',
    reason: '',
  });
  const [loading, setLoading] = useState(false);

  // Real-time day counter
  const dayCount = useMemo(() => {
    if (formData.startDate && formData.endDate) {
      const start = new Date(formData.startDate);
      const end = new Date(formData.endDate);
      const diff = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
      return diff > 0 ? diff : 0;
    }
    return 0;
  }, [formData.startDate, formData.endDate]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (dayCount <= 0) return toast.error('Invalid date range selected');

    setLoading(true);
    try {
      const res = await applyForLeave(staff._id, formData);
      toast.success(res.message || 'Leave request submitted successfully');
      nav('/staff/leave-status');
    } catch (error) {
      toast.error(
        error.response?.data?.message || 'Failed to submit leave request'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.leavePage}>
      <StaffHeader title="Leave Application" />

      <div className={styles.container}>
        <div className={styles.formLayout}>
          {/* Main Form Section */}
          <div className={styles.formCard}>
            <div className={styles.cardHeader}>
              <h2>Application Form</h2>
              <p>Please provide details for your leave request.</p>
            </div>

            <form onSubmit={handleSubmit} className={styles.actualForm}>
              <div className={styles.formGroup}>
                <label>Type of Leave</label>
                <select
                  name="leaveType"
                  value={formData.leaveType}
                  onChange={handleChange}
                  required
                >
                  <option value="">Choose leave category</option>
                  <option value="casual leave">Casual Leave</option>
                  <option value="sick leave">Sick Leave</option>
                  <option value="annual leave">Annual Leave</option>
                  <option value="emergency leave">Emergency Leave</option>
                  <option value="unpaid leave">Unpaid Leave</option>
                </select>
              </div>

              <div className={styles.dateGrid}>
                <div className={styles.formGroup}>
                  <label>Start Date</label>
                  <input
                    type="date"
                    name="startDate"
                    value={formData.startDate}
                    onChange={handleChange}
                    required
                  />
                </div>
                <div className={styles.formGroup}>
                  <label>End Date</label>
                  <input
                    type="date"
                    name="endDate"
                    value={formData.endDate}
                    onChange={handleChange}
                    required
                  />
                </div>
              </div>

              <div className={styles.formGroup}>
                <label>Reason / Description</label>
                <textarea
                  name="reason"
                  value={formData.reason}
                  onChange={handleChange}
                  placeholder="e.g. Family vacation, medical appointment..."
                  rows="4"
                  required
                />
              </div>

              <button
                type="submit"
                className={styles.submitBtn}
                disabled={loading}
              >
                {loading ? 'Processing...' : 'Submit Request'}
              </button>
            </form>
          </div>

          {/* Sidebar / Info Section */}
          <div className={styles.infoSidebar}>
            <div className={styles.summaryBox}>
              <h3>Request Summary</h3>
              <div className={styles.statRow}>
                <span>Selected Duration:</span>
                <strong>{dayCount} Days</strong>
              </div>
              <p className={styles.note}>
                Note: Requests are subject to manager approval. Ensure you have
                handed over your current tasks.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Leave;
