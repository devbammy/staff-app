import { toast } from 'sonner';
import { useState } from 'react';
import { useDepartments } from '../../context/DepartmentContext';
import { useStaff } from '../../context/StaffContext';
import Modal from '../Modal';
import styles from './editMembersModal.module.scss';

const EditMembersModal = ({ department }) => {
  const { changeMembers } = useDepartments();
  const { staff } = useStaff();

  const [memberIds, setMemberIds] = useState(
    department && department?.members.map((m) => m._id),
  );
  const [open, setOpen] = useState(false);

  const handleToggle = (id) => {
    setMemberIds((prev) =>
      prev.includes(id) ? prev.filter((mid) => mid !== id) : [...prev, id],
    );
  };

  // The server enforces department rules (e.g. a member who leads another
  // department); show its reason instead of closing silently [UI-01]
  const handleSubmit = async () => {
    const res = await changeMembers(department?._id, memberIds);
    if (!res?.success) {
      toast.error(res?.message || 'Failed to update members');
      return;
    }
    toast.success('Members updated');
    setOpen(false);
  };

  return (
    <>
      <button className={styles.editTableBtn} onClick={() => setOpen(true)}>
        Edit Members
      </button>

      {open && (
        <Modal
          title={`Edit Members – ${department?.name}`}
          onClose={() => setOpen(false)}
        >
          <div className={styles.editMemberHeader}>
            <span>{memberIds?.length} staff selected</span>
          </div>

          <div className={styles.memberScrollList}>
            {staff.map((s) => {
              const isChecked = memberIds?.includes(s._id);
              return (
                <div
                  key={s._id}
                  className={`${styles.memberRow} ${isChecked ? styles.activeRow : ''}`}
                  onClick={() => handleToggle(s._id)}
                >
                  <div className={styles.memberInfo}>
                    <p className={styles.memberName}>{s.name}</p>
                    <span className={styles.memberRole}>{s.role}</span>
                  </div>

                  <div className={styles.checkboxWrapper}>
                    <div
                      className={`${styles.customCheck} ${isChecked ? styles.checked : ''}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className={styles.actions}>
            <button className={styles.cancelBtn} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className={styles.submitBtn} onClick={handleSubmit}>
              Update Members
            </button>
          </div>
        </Modal>
      )}
    </>
  );
};

export default EditMembersModal;
