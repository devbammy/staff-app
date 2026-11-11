import { Navigate } from 'react-router-dom';
import { useStaffAuth } from '../context/StaffAuthContext';
import { useAdminAuth } from '../context/AdminAuthContext';

/**
 * role: 'admin' | 'staff'  — which session is required
 * staffRole: optional staff role(s) required inside the staff area, e.g.
 *   'manager' for team-lead pages [UI-05]. The server enforces this too;
 *   this just keeps people off pages that would only show errors.
 */
const ProtectedRoute = ({ children, role, staffRole }) => {
  const { isAuthenticated, staff } = useStaffAuth();
  const { adminAuthenticated } = useAdminAuth();

  if (isAuthenticated === null || adminAuthenticated === null) {
    return null;
  }

  if (role === 'admin' && !adminAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }

  if (role === 'staff') {
    if (!isAuthenticated) return <Navigate to="/staff/login" replace />;

    if (staffRole) {
      const allowed = Array.isArray(staffRole) ? staffRole : [staffRole];
      // Profile not loaded yet: render nothing rather than redirecting
      if (!staff) return null;
      if (!allowed.includes(staff.role)) return <Navigate to="/staff" replace />;
    }
  }

  return children;
};

export default ProtectedRoute;
