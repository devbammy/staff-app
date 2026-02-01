import { createContext, useContext, useEffect, useState } from 'react';
import {
  createDepartment,
  getDepartments,
  makeDepartmentTeamLead,
  updateDepartmentMembers,
} from '../api/admin';

const DepartmentContext = createContext();

export const DepartmentProvider = ({ children }) => {
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchDepartments = async () => {
    setLoading(true);
    const { success, data } = await getDepartments();

    if (success && Array.isArray(data)) {
      setDepartments(data);
    } else if (data?.data && Array.isArray(data.data)) {
      setDepartments(data.data);
    } else {
      setDepartments([]);
    }

    setLoading(false);
  };

  const addDepartment = async (data) => {
    const res = await createDepartment(data);
    if (res?.success) {
      setDepartments((prev) => [...prev, res.data]);
    }
    return res;
  };

  const changeTeamLead = async (departmentId, teamLeadId) => {
    const res = await makeDepartmentTeamLead(departmentId, {
      teamLeadId,
    });
    if (res?.success) {
      fetchDepartments();
    }
    return res;
  };

  const changeMembers = async (departmentId, memberIds) => {
    const res = await updateDepartmentMembers(departmentId, {
      memberIds,
    });
    if (res?.success) {
      fetchDepartments();
    }
    return res;
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  return (
    <DepartmentContext.Provider
      value={{
        departments,
        loading,
        addDepartment,
        changeTeamLead,
        changeMembers,
        fetchDepartments,
      }}
    >
      {children}
    </DepartmentContext.Provider>
  );
};

export const useDepartments = () => {
  const context = useContext(DepartmentContext);
  if (!context) {
    throw new Error('useDepartments must be used within a DepartmentProvider');
  }
  return context;
};
