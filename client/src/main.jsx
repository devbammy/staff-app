import { createRoot } from 'react-dom/client';
import AppRoutes from './routes/AppRoute';
import { Toaster } from 'sonner';
import { StaffAuthProvider } from './context/StaffAuthContext';
import './index.css';
import { AdminAuthProvider } from './context/AdminAuthContext';

// Only auth providers are global. Data providers (departments, staff list,
// team-lead dashboard) are mounted inside their protected routes so they
// don't fire admin/manager requests for every visitor. [UI-02]
createRoot(document.getElementById('root')).render(
  <AdminAuthProvider>
    <StaffAuthProvider>
      <AppRoutes />
      <Toaster position="top-right" />
    </StaffAuthProvider>
  </AdminAuthProvider>,
);
