import { toast } from 'sonner';
import { useState } from 'react';
import { useDepartments } from '../../context/DepartmentContext';
import { useStaff } from '../../context/StaffContext';
import Modal from '../Modal';
import MultiSelect from '../multi-select/MultiSelect';
import styles from './createDepartment.module.scss';

const CreateDepartmentModal = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { addDepartment } = useDepartments();
  const { staff } = useStaff();

  const [name, setName] = useState('');
  const [teamLeadId, setTeamLeadId] = useState('');
  const [memberIds, setMemberIds] = useState([]);
  const [creating, setCreating] = useState(false);

  const managers = Array.isArray(staff)
    ? staff.filter((s) => s.role === 'manager')
    : [];

  const handleSubmit = async () => {
    if (!name.trim()) return toast.error('Name is required');

    // handleResponse never throws: the old code always showed success, and
    // its catch referenced an undefined `err` [UI-01]
    setCreating(true);
    const res = await addDepartment({ name, teamLeadId, memberIds });
    setCreating(false);

    if (!res?.success) {
      toast.error(res?.message || 'Failed to create department');
      return;
    }

    setName('');
    setTeamLeadId('');
    setMemberIds([]);
    setIsOpen(false);
    toast.success('Department created!');
  };

  return (
    <div className={styles.createDepartmentModal}>
      {/* The modern Trigger Button */}
      <button className={styles.triggerBtn} onClick={() => setIsOpen(true)}>
        <span className={styles.plusIcon}>+</span> New Department
      </button>

      {isOpen && (
        <Modal title="Create Department" onClose={() => setIsOpen(false)}>
          <div className={styles.formGroup}>
            <label>Department Name</label>
            <input
              className={styles.input}
              placeholder="e.g. Design & Creative"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className={styles.formGroup}>
            <label>Team Lead</label>
            <select
              className={styles.select}
              onChange={(e) => setTeamLeadId(e.target.value)}
              value={teamLeadId}
            >
              <option value="">Select a manager...</option>
              {managers.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label>Add Members</label>
            <MultiSelect
              options={staff ?? []}
              value={memberIds}
              onChange={setMemberIds}
              labelKey="name"
            />
          </div>

          <div className={styles.actions}>
            <button
              className={styles.cancelBtn}
              onClick={() => setIsOpen(false)}
            >
              Cancel
            </button>
            <button
              className={styles.submitBtn}
              onClick={handleSubmit}
              disabled={creating}
            >
              {creating ? 'Creating department...' : 'Create Department'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default CreateDepartmentModal;
