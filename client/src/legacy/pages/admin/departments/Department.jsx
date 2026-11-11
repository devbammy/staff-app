import React from 'react';

import { useDepartments } from '../../../context/DepartmentContext';
import styles from './department.module.scss';
import DepartmentTable from '../../../components/department-table/DepartmentTable';
import CreateDepartmentModal from '../../../components/create-department/CreateDepartmentModal';

const Department = () => {
  const { departments, loading } = useDepartments();

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.titleSection}>
          <h1>Departments</h1>
          <p>Manage and organize your organization's structural units.</p>
        </div>
        <div className={styles.actions}>
          <CreateDepartmentModal />
        </div>
      </header>

      <main className={styles.contentCard}>
        {departments && (
          <DepartmentTable departments={departments} loading={loading} />
        )}
      </main>
    </div>
  );
};

export default Department;
