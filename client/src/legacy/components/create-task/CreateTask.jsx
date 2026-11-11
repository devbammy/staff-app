import { useState } from 'react';
import styles from './createTask.module.scss';

const CreateTask = ({
  handleCreateTask,
  newTask,
  handleChange,
  staffList,
  setShowCreateModal,
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  // Filter staff list based on search
  const filteredStaff = staffList?.filter(
    (s) =>
      s?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s?.department?.name?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <div
      className={styles.createModalOverlay}
      onClick={() => setShowCreateModal(false)}
    >
      <div className={styles.createModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div>
            <span className={styles.categoryLabel}>Administration</span>
            <h3>Assign New Task</h3>
          </div>
        </div>

        <form onSubmit={handleCreateTask} className={styles.modernForm}>
          <div className={styles.formGroup}>
            <label>Task Title</label>
            <input
              type="text"
              name="title"
              placeholder="e.g. Monthly Financial Audit"
              value={newTask.title}
              onChange={handleChange}
              required
            />
          </div>

          <div className={styles.formGroup}>
            <label>Detailed Description</label>
            <textarea
              name="description"
              placeholder="What needs to be done?"
              value={newTask.description}
              onChange={handleChange}
              rows="4"
              required
            ></textarea>
          </div>

          <div className={styles.assignmentSection}>
            <label>Assign Personnel</label>
            <div className={styles.searchWrapper}>
              <input
                type="text"
                placeholder="Search by name or department..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={styles.searchInput}
              />
            </div>

            <select
              name="assignedTo"
              value={newTask.assignedTo}
              onChange={handleChange}
              required
              className={styles.mainSelect}
            >
              <option value="">Select Staff Member</option>
              {filteredStaff?.length > 0 ? (
                filteredStaff.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} — {s.department?.name}
                  </option>
                ))
              ) : (
                <option disabled>No matching staff found</option>
              )}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label>Deadline Date</label>
            <input
              type="date"
              name="dueDate"
              value={newTask.dueDate}
              onChange={handleChange}
              className={styles.dateInput}
            />
          </div>

          <div className={styles.modalActions}>
            <button type="submit" className={styles.saveBtn}>
              Create & Assign
            </button>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={() => setShowCreateModal(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateTask;
