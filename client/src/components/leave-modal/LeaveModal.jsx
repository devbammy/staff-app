import { formatDate } from '../formatHelper';
import styles from './leaveModal.module.scss';

const LeaveModal = ({
  updating,
  selectedLeave,
  setSelectedLeave,
  handleStatusChange,
}) => {
  return (
    <div
      className={styles.leaveModalOverlay}
      onClick={() => setSelectedLeave(null)}
    >
      <div className={styles.leaveModal} onClick={(e) => e.stopPropagation()}>
        {/* Header Section */}
        <div className={styles.modalHeader}>
          <div className={styles.staffProfile}>
            <div className={styles.avatar}>
              {selectedLeave.staff?.name?.charAt(0)}
            </div>
            <div>
              <span className={styles.categoryLabel}>Leave Request</span>
              <h3>{selectedLeave.staff?.name}</h3>
              <p className={styles.email}>{selectedLeave.staff?.email}</p>
            </div>
          </div>
          <span
            className={`${styles.statusBadge} ${
              styles[selectedLeave.status?.toLowerCase()]
            }`}
          >
            {selectedLeave.status}
          </span>
        </div>

        {/* Content Grid */}
        <div className={styles.detailsGrid}>
          <div className={styles.infoBlock}>
            <label>Department</label>
            <p>{selectedLeave.staff?.department?.name || 'N/A'}</p>
          </div>
          <div className={styles.infoBlock}>
            <label>Leave Type</label>
            <p className={styles.typeHighlight}>{selectedLeave.leaveType}</p>
          </div>
          <div className={styles.infoBlock}>
            <label>Duration</label>
            <p>
              {formatDate(selectedLeave.startDate)} —{' '}
              {formatDate(selectedLeave.endDate)}
            </p>
          </div>
        </div>

        {/* Reason Section */}
        <div className={styles.reasonSection}>
          <label>Reason for Leave</label>
          <div className={styles.reasonBox}>
            {selectedLeave.reason || 'No detailed reason provided.'}
          </div>
        </div>

        {/* Action Buttons */}
        <div className={styles.modalFooter}>
          {selectedLeave.status === 'pending' ? (
            <div className={styles.approvalGroup}>
              <button
                className={styles.approveBtn}
                onClick={() =>
                  handleStatusChange(selectedLeave._id, 'approved')
                }
                disabled={updating}
              >
                {updating ? 'Processing...' : 'Approve Request'}
              </button>
              <button
                className={styles.rejectBtn}
                onClick={() =>
                  handleStatusChange(selectedLeave._id, 'rejected')
                }
                disabled={updating}
              >
                Reject
              </button>
            </div>
          ) : (
            <button
              className={styles.closeBtn}
              onClick={() => setSelectedLeave(null)}
            >
              Close Record
            </button>
          )}

          {selectedLeave.status === 'pending' && (
            <button
              className={styles.secondaryCancel}
              onClick={() => setSelectedLeave(null)}
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default LeaveModal;
