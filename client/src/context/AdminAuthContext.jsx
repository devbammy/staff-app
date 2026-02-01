import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { toast } from 'sonner';
import * as auth from '../api/admin';

export const AdminAuthContext = createContext();

export const AdminAuthProvider = ({ children }) => {
  const [adminAuthenticated, setAdminAuthenticated] = useState(
    !!localStorage.getItem('adminToken'),
  );
  const [adminToken, setAdminToken] = useState(
    localStorage.getItem('adminToken') || null,
  );
  const [authLoading, setAuthLoading] = useState(false);

  const login = async (credentials, navigate) => {
    try {
      setAuthLoading(true);
      const { data, success, message } = await auth.adminLogin(credentials);

      if (success) {
        setAdminToken(data.adminToken);
        setAdminAuthenticated(true);
        localStorage.setItem('adminToken', data.adminToken);
        navigate('/admin', { replace: true });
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

  const logout = async () => {
    setAdminAuthenticated(false);
    setAdminToken(null);
    localStorage.removeItem('adminToken');
    toast.success('Logged out successfully!');
  };

  return (
    <AdminAuthContext.Provider
      value={{ authLoading, adminToken, adminAuthenticated, login, logout }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
};

export const useAdminAuth = () => {
  const context = useContext(AdminAuthContext);

  if (!context) {
    throw new Error('useApp must be used within an AdminAuthContext');
  }
  return context;
};
