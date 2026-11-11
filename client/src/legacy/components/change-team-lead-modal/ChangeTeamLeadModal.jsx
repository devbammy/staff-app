import { toast } from 'sonner';
import { useState } from 'react';
import { useDepartments } from '../../context/DepartmentContext';
import { useStaff } from '../../context/StaffContext';
import Modal from '../Modal';

const ChangeTeamLeadModal = ({ department }) => {
  const { changeTeamLead } = useDepartments();
  const { staff } = useStaff();

  const [teamLeadId, setTeamLeadId] = useState(department.teamLead?._id || '');
  const [open, setOpen] = useState(false);

  const managers = staff.filter((s) => s.role === 'manager');

  const handleSubmit = async () => {
    if (!teamLeadId) return;
    const res = await changeTeamLead(department._id, teamLeadId);
    if (!res?.success) {
      toast.error(res?.message || 'Failed to change team lead'); // [UI-01]
      return;
    }
    toast.success('Team lead updated');
    setOpen(false);
  };

  return (
    <>
      <button onClick={() => setOpen(true)}>Change Team Lead</button>

      {open && (
        <Modal
          title={`Change Team Lead – ${department.name}`}
          onClose={() => setOpen(false)}
        >
          <select
            value={teamLeadId}
            onChange={(e) => setTeamLeadId(e.target.value)}
          >
            <option value="">Select team lead</option>
            {managers.map((m) => (
              <option key={m._id} value={m._id}>
                {m.name}
              </option>
            ))}
          </select>

          <button onClick={handleSubmit}>Update</button>
        </Modal>
      )}
    </>
  );
};

export default ChangeTeamLeadModal;
