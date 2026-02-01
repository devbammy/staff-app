import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { toast } from 'sonner';
import * as auth from '../api/staff';

export const StaffAuthContext = createContext();

export const StaffAuthProvider = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(
    !!localStorage.getItem('staffToken'),
  );
  const [staffToken, setStaffToken] = useState(
    localStorage.getItem('staffToken') || null,
  );
  const [staff, setStaff] = useState(
    JSON.parse(localStorage.getItem('staff')) || null,
  );

  const [authLoading, setAuthLoading] = useState(false);

  const login = async (credentials, navigate) => {
    try {
      setAuthLoading(true);
      const { data, success, message } = await auth.staffLogin(credentials);

      if (success) {
        setStaff(data.staff);
        setStaffToken(data.staffToken);
        setIsAuthenticated(true);

        localStorage.setItem('staffToken', data.staffToken);
        localStorage.setItem('staff', JSON.stringify(data.staff));

        navigate('/staff', { replace: true });
        toast.success(message);
      } else {
        toast.error(message);
        console.log(message);
      }
    } catch (err) {
      setStaff(null);
      toast.error(err?.response?.data?.message || 'Login failed');
      console.log(err);
    } finally {
      setAuthLoading(false);
    }
  };

  // ✅ Logout clears both token and staff data
  const logout = async () => {
    try {
      await auth.logOut();
    } catch (err) {
      console.log('Logout API failed silently');
    } finally {
      setStaff(null);
      setIsAuthenticated(false);
      setStaffToken(null);
      localStorage.removeItem('staffToken');
      localStorage.removeItem('staff');
      toast.success('Logged out successfully!');
    }
  };

  // ✅ Automatically restore session on reload
  useEffect(() => {
    const savedToken = localStorage.getItem('staffToken');
    const savedStaff = localStorage.getItem('staff');

    if (savedToken && savedStaff) {
      setStaffToken(savedToken);
      setStaff(JSON.parse(savedStaff));
      setIsAuthenticated(true);
    }
  }, []);

  useEffect(() => {
    const getUser = async () => {
      try {
        const { data, success } = await auth.getCurrentUser();
        if (success) setStaff(data.staff);
      } catch (error) {
        console.log(error);
      }
    };

    if (staffToken) getUser();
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
