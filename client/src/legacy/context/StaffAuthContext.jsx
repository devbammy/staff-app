import { createContext, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';
import * as auth from '../api/staff';

export const StaffAuthContext = createContext();

// A corrupt/missing value must not crash the whole app on startup [UI-04]
const readStoredStaff = () => {
  try {
    return JSON.parse(localStorage.getItem('staff')) || null;
  } catch {
    localStorage.removeItem('staff');
    return null;
  }
};

export const StaffAuthProvider = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(
    !!localStorage.getItem('staffToken'),
  );
  const [staffToken, setStaffToken] = useState(
    localStorage.getItem('staffToken') || null,
  );
  const [staff, setStaff] = useState(readStoredStaff);

  const [authLoading, setAuthLoading] = useState(false);

  // handleResponse never throws; branch on success [UI-01]
  const login = async (credentials, navigate) => {
    setAuthLoading(true);
    const { data, success, message } = await auth.staffLogin(credentials);
    setAuthLoading(false);

    if (!success) {
      setStaff(null);
      toast.error(message || 'Login failed');
      return;
    }

    setStaff(data.staff);
    setStaffToken(data.staffToken);
    setIsAuthenticated(true);

    localStorage.setItem('staffToken', data.staffToken);
    localStorage.setItem('staff', JSON.stringify(data.staff));

    navigate('/staff', { replace: true });
    toast.success(message);
  };

  // Clears the server cookie and local session; local state is cleared even
  // if the request fails
  const logout = async () => {
    await auth.logOut();
    setStaff(null);
    setIsAuthenticated(false);
    setStaffToken(null);
    localStorage.removeItem('staffToken');
    localStorage.removeItem('staff');
    toast.success('Logged out successfully!');
  };

  // Refresh the profile from the server so role/department changes show up
  // (and an expired session is caught by the 401 interceptor)
  useEffect(() => {
    if (!staffToken) return;
    auth.getCurrentUser().then(({ data, success }) => {
      if (success && data?.staff) {
        setStaff(data.staff);
        localStorage.setItem('staff', JSON.stringify(data.staff));
      }
    });
  }, [staffToken]);

  return (
    <StaffAuthContext.Provider
      value={{ staffToken, staff, isAuthenticated, authLoading, login, logout }}
    >
      {children}
    </StaffAuthContext.Provider>
  );
};

export const useStaffAuth = () => {
  const context = useContext(StaffAuthContext);
  if (!context) {
    throw new Error('useStaffAuth must be used within a StaffAuthProvider');
  }
  return context;
};
