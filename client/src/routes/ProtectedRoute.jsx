import { Navigate } from 'react-router-dom';
import { useStaffAuth } from '../context/StaffAuthContext';
import { useAdminAuth } from '../context/AdminAuthContext';

const ProtectedRoute = ({ children, role }) => {
  const { isAuthenticated } = useStaffAuth();
  const { adminAuthenticated } = useAdminAuth();

  if (isAuthenticated === null || adminAuthenticated === null) {
    return null;
  }

  // Role-based protection
  if (role === 'admin') {
    if (!adminAuthenticated) {
      return <Navigate to="/" replace />;
    }
  } else if (role === 'staff') {
    if (!isAuthenticated) {
      return <Navigate to="/" replace />;
    }
  }

  return children;
};

export default ProtectedRoute;
