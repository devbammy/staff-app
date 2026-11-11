import React from 'react';
import styles from './departmentTable.module.scss';
import ChangeTeamLeadModal from '../change-team-lead-modal/ChangeTeamLeadModal';
import EditMembersModal from '../edit-team-members-modal/EditMembersModal';

const DepartmentTable = ({ departments, loading }) => {
  if (loading)
    return (
      <div className={styles.loadingState}>
        <div className={styles.spinner}></div>
        <p>Fetching departments...</p>
      </div>
    );

  return (
    <div className={styles.tableWrapper}>
      <table className={styles.customTable}>
        <thead>
          <tr>
            <th>Department Name</th>
            <th>Team Lead</th>
            <th>Team Size</th>
            <th className={styles.actionsHeader}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {departments && departments.length > 0 ? (
            departments?.map((dep) => (
              <tr key={dep._id}>
                <td className={styles.depName}>{dep?.name}</td>
                <td>
                  <div className={styles.leadCell}>
                    <div className={styles.leadAvatar}>
                      {dep.teamLead?.name?.charAt(0) || '?'}
                    </div>
                    <span>{dep.teamLead?.name || 'Unassigned'}</span>
                  </div>
                </td>
                <td>
                  <span className={styles.memberBadge}>
                    {dep?.members?.length} Members
                  </span>
                </td>
                <td>
                  <div className={styles.actionCell}>
                    <ChangeTeamLeadModal department={dep} />
                    <EditMembersModal department={dep} />
                  </div>
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan="4" className={styles.emptyState}>
                No departments found. Create your first one above!
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

export default DepartmentTable;
