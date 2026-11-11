import { createContext, useContext, useEffect, useState } from 'react';
import { getAllStaff } from '../api/admin';

const StaffContext = createContext();

export const StaffProvider = ({ children }) => {
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchStaff = async () => {
    setLoading(true);
    const res = await getAllStaff();
    if (res?.success) {
      setStaff(res.data.staff);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  return (
    <StaffContext.Provider
      value={{
        staff,
        loading,
        fetchStaff,
      }}
    >
      {children}
    </StaffContext.Provider>
  );
};

export const useStaff = () => {
  const context = useContext(StaffContext);
  if (!context) {
    throw new Error('useStaff must be used within a StaffProvider');
  }
  return context;
};
