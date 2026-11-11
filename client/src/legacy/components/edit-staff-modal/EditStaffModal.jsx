import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getDepartments } from '../../api/admin';
import styles from './editStaff.module.scss';

const EditStaffModal = ({
  updating,
  editData,
  handleChange,
  setEditingId,
  handleUpdate,
}) => {
  const [departments, setDepartments] = useState([]);

  useEffect(() => {
    const loadDepartments = async () => {
      // handleResponse never throws; setError didn't exist here [UI-01]
      const res = await getDepartments();
      if (res.success) setDepartments(res.data?.data || []);
      else toast.error(res.message || 'Failed to load departments');
    };

    loadDepartments();
  }, []);

  return (
    <div className={styles.staffModalOverlay}>
      <div className={styles.staffModal}>
        <h3>Edit Staff</h3>
        <form onSubmit={handleUpdate}>
          <div className={styles.formGroup}>
            <label>Name</label>
            <input
              type="text"
              name="name"
              value={editData.name}
              onChange={handleChange}
            />
          </div>
          <div className={styles.formGroup}>
            <label>Email</label>
            <input
              type="email"
              name="email"
              value={editData.email}
              onChange={handleChange}
            />
          </div>
          <div className={styles.formGroup}>
            <label>Role</label>
            <select
              name="role"
              value={editData.role}
              onChange={handleChange}
              required
            >
              <option value="">Select role</option>
              <option value="siwes">SIWES</option>
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
            </select>
          </div>
          <div className={styles.formGroup}>
            <label>Salary</label>
            <input
              type="number"
              name="number"
              value={editData.salary}
              onChange={handleChange}
            />
          </div>
          <div className={styles.formGroup}>
            <label>Department</label>
            <select
              name="department"
              value={editData.department}
              onChange={handleChange}
              required
            >
              <option value="">Select department</option>

              {departments &&
                departments.map((dept) => (
                  <option key={dept._id} value={dept._id}>
                    {dept.name}
                  </option>
                ))}
            </select>
          </div>
          <div className={styles.formGroup}>
            <label>Phone Number</label>
            <input
              type="number"
              name="phone"
              value={editData.phone}
              onChange={handleChange}
            />
          </div>
          <div className={styles.modalBtns}>
            <button type="submit" className="btn">
              {updating ? 'Updating...' : 'Save Changes'}
            </button>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={() => setEditingId(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditStaffModal;
