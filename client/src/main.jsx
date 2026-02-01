import { createRoot } from 'react-dom/client';
import AppRoutes from './routes/AppRoute';
import { Toaster } from 'sonner';
import { StaffAuthProvider } from './context/StaffAuthContext';
import './index.css';
import { AdminAuthProvider } from './context/AdminAuthContext';
import { DepartmentProvider } from './context/DepartmentContext';
import { StaffProvider } from './context/StaffContext';
import { TeamLeadProvider } from './context/ManagerContext';

createRoot(document.getElementById('root')).render(
  <AdminAuthProvider>
    <DepartmentProvider>
      <TeamLeadProvider>
        <StaffAuthProvider>
          <StaffProvider>
            <AppRoutes />
            <Toaster position="top-right" />
          </StaffProvider>
        </StaffAuthProvider>
      </TeamLeadProvider>
    </DepartmentProvider>
  </AdminAuthProvider>,
);
