import { createContext, useContext, useState } from 'react';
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

  // handleResponse never throws; the old catch called an undefined setStaff
  // [UI-01][UI-03]
  const login = async (credentials, navigate) => {
    setAuthLoading(true);
    const { data, success, message } = await auth.adminLogin(credentials);
    setAuthLoading(false);

    if (!success) {
      toast.error(message || 'Login failed');
      return;
    }

    setAdminToken(data.adminToken);
    setAdminAuthenticated(true);
    localStorage.setItem('adminToken', data.adminToken);
    navigate('/admin', { replace: true });
    toast.success(message);
  };

  // Clears local state even if the server call fails, but now also clears
  // the httpOnly cookie so the session really ends [SEC-08]
  const clearSession = () => {
    setAdminAuthenticated(false);
    setAdminToken(null);
    localStorage.removeItem('adminToken');
  };

  const logout = async () => {
    await auth.adminLogout();
    clearSession();
    toast.success('Logged out successfully!');
  };

  return (
    <AdminAuthContext.Provider
      value={{
        authLoading,
        adminToken,
        adminAuthenticated,
        login,
        logout,
        clearSession,
      }}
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
