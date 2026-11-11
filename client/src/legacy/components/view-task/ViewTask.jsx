import { useState } from 'react';
import { toast } from 'sonner';
import { formatDate } from '../formatHelper';
import { updateTask } from '../../api/admin';
import styles from './viewTask.module.scss';

const ViewTask = ({
  showDetailsModal,
  setShowDetailsModal,
  staffList,
  fetchTasks,
}) => {
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    title: showDetailsModal.title,
    description: showDetailsModal.description,
    assignedTo: showDetailsModal.assignedTo?._id || '',
    department: showDetailsModal.department,
    dueDate: showDetailsModal.dueDate
      ? showDetailsModal.dueDate.split('T')[0]
      : '',
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    setLoading(true);
    // department is derived by the server from the assignee
    const { department: _department, ...payload } = formData;
    const res = await updateTask(showDetailsModal._id, payload);
    setLoading(false);

    // handleResponse never throws; branch on success [UI-01]
    if (!res.success) {
      toast.error(res.message || 'Failed to update task');
      return;
    }
    toast.success('Task updated successfully');
    setEditing(false);
    await fetchTasks();
    setShowDetailsModal(null);
  };

  return (
    <div
      className={styles.viewTaskModalOverlay}
      onClick={() => setShowDetailsModal(null)}
    >
      {/* Prevents closing when clicking inside the modal */}
      <div
        className={styles.viewTaskModal}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <span className={styles.categoryLabel}>Task Details</span>
            <h3>{editing ? 'Edit Task' : showDetailsModal.title}</h3>
          </div>
          {!editing && (
            <div
              className={`${styles.statusBadge} ${
                styles[showDetailsModal.status]
              }`}
            >
              {showDetailsModal.status}
            </div>
          )}
        </div>

        {!editing ? (
          <div className={styles.modalBody}>
            <section className={styles.infoSection}>
              <label>Description</label>
              <p className={styles.descriptionText}>
                {showDetailsModal.description}
              </p>
            </section>

            <div className={styles.detailsGrid}>
              <div className={styles.detailItem}>
                <label>Assigned To</label>
                <div className={styles.userChip}>
                  <div className={styles.avatar}>
                    {showDetailsModal.assignedTo?.name?.charAt(0) || '?'}
                  </div>
                  <span>
                    {showDetailsModal.assignedTo?.name || 'Unassigned'}
                  </span>
                </div>
              </div>
              <div className={styles.detailItem}>
                <label>Department</label>
                <p>
                  {showDetailsModal?.assignedTo?.department?.name || 'General'}
                </p>
              </div>
              <div className={styles.detailItem}>
                <label>Due Date</label>
                <p className={styles.dateText}>
                  {showDetailsModal.dueDate
                    ? formatDate(showDetailsModal.dueDate)
                    : 'No deadline'}
                </p>
              </div>
            </div>

            {showDetailsModal.comments?.length > 0 && (
              <section className={styles.commentSection}>
                <label>Recent Activity / Comments</label>
                <div className={styles.commentList}>
                  {showDetailsModal.comments.map((c, i) => (
                    <div key={i} className={styles.commentBubble}>
                      {c.text}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className={styles.modalActions}>
              <button
                className={styles.editBtn}
                onClick={() => setEditing(true)}
              >
                Edit Details
              </button>
              <button
                className={styles.closeBtn}
                onClick={() => setShowDetailsModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleUpdate} className={styles.editForm}>
            <div className={styles.formGroup}>
              <label>Title</label>
              <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label>Description</label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows="4"
                required
              />
            </div>

            <div className={styles.formRow}>
              <div className={styles.formGroup}>
                <label>Assign To</label>
                <select
                  name="assignedTo"
                  value={formData.assignedTo}
                  onChange={handleChange}
                >
                  <option value="">-- Select Staff --</option>
                  {staffList.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.formGroup}>
                <label>Due Date</label>
                <input
                  type="date"
                  name="dueDate"
                  value={formData.dueDate}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className={styles.modalActions}>
              <button
                type="submit"
                disabled={loading}
                className={styles.saveBtn}
              >
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                type="button"
                className={styles.cancelBtn}
                onClick={() => setEditing(false)}
              >
                Back to View
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default ViewTask;
