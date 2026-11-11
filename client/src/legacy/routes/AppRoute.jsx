import { BrowserRouter, Routes, Route, Outlet } from 'react-router-dom';
import { DepartmentProvider } from '../context/DepartmentContext';
import { StaffProvider } from '../context/StaffContext';
import { TeamLeadProvider } from '../context/ManagerContext';

import App from '../App';
import NotFound from '../pages/NotFound';

// Admin Routes
import AdminLayout from '../layouts/AdminLayout';
import AdminLogin from '../pages/auth/AdminLogin';
import AdminDashboard from '../pages/admin/dashboard/AdminDashboard';
import ManageStaff from '../pages/admin/managaStaff/ManageStaff';
import Payroll from '../pages/admin/payroll/Payroll';
import Reviews from '../pages/admin/reviews/Reviews';
import CreateSfaff from '../pages/admin/createStaff/CreateSfaff';
import Notification from '../pages/admin/notification/Notification';
import Tasks from '../pages/admin/tasks/Tasks';
import Leaves from '../pages/admin/leaves/Leaves';
import ManageAttendance from '../pages/admin/manageAttendance/ManageAttendance';
import ManageTickets from '../pages/admin/tickets/ManageTickets';
import SalaryHistory from '../pages/admin/salary/SalaryHistory';
import Department from '../pages/admin/departments/Department.jsx';

// Staff Routes
import StaffLayout from '../layouts/StaffLayout';
import StaffLogin from '../pages/auth/StaffLogin';
import ProtectedRoute from './ProtectedRoute';
import Tickets from '../pages/staff/tickets/Tickets';
import TicketDetails from '../pages/staff/tickets/TicketDetails';
import StaffDashboard from '../pages/staff/dashboard/StaffDashboard';
import MyTasks from '../pages/staff/tasks/MyTasks';
import MyAttendance from '../pages/staff/attendance/MyAttendance';
import Leave from '../pages/staff/leave/Leave';
import MyReviews from '../pages/staff/reviews/MyReviews';
import StaffPayroll from '../pages/staff/payroll/StaffPayroll';
import LeaveStatus from '../pages/staff/leave/LeaveStatus';
import MyProfile from '../pages/staff/profile/MyProfile';
import MyReports from '../pages/staff/report/MyReports';
import Reports from '../pages/admin/reports/Reports';
import Rules from '../pages/staff/rules/Rules';
import ManagerDashboard from '../pages/manager/dashboard/ManagerDashboard.jsx';
import ManagerNotification from '../pages/manager/notifications/ManagerNotification.jsx';
import ManagerTask from '../pages/manager/task/ManagerTask.jsx';
import Recommendations from '../pages/admin/recommendations/Recommendations.jsx';

// Manager Routes

const AppRoutes = () => {
  return (
    <BrowserRouter>
      <Routes>
        {/* Auth */}
        <Route path="/" element={<App />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/staff/login" element={<StaffLogin />} />

        {/* Admin */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute role="admin">
              {/* Admin-only data, fetched only once an admin is signed in [UI-02] */}
              <DepartmentProvider>
                <StaffProvider>
                  <AdminLayout />
                </StaffProvider>
              </DepartmentProvider>
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminDashboard />} />
          <Route path="manage-attendance" element={<ManageAttendance />} />
          <Route path="staff" element={<ManageStaff />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="leaves" element={<Leaves />} />
          <Route path="payroll" element={<Payroll />} />
          <Route path="salary-history" element={<SalaryHistory />} />
          <Route path="reviews" element={<Reviews />} />
          <Route path="notification" element={<Notification />} />
          <Route path="add-staff" element={<CreateSfaff />} />
          <Route path="manage-tickets" element={<ManageTickets />} />
          <Route path="manage-reports" element={<Reports />} />
          <Route path="departments" element={<Department />} />
          <Route path="recommendations" element={<Recommendations />} />
        </Route>

        {/* Staff */}
        <Route
          path="/staff"
          element={
            <ProtectedRoute role="staff">
              <StaffLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<StaffDashboard />} />
          <Route path="tasks" element={<MyTasks />} />
          <Route path="my-attendance" element={<MyAttendance />} />
          <Route path="reviews" element={<MyReviews />} />
          <Route path="leave" element={<Leave />} />
          <Route path="leave-status" element={<LeaveStatus />} />
          <Route path="payroll" element={<StaffPayroll />} />
          <Route path="profile" element={<MyProfile />} />
          <Route path="tickets" element={<Tickets />} />
          <Route path="/staff/tickets/:id" element={<TicketDetails />} />
          <Route path="/staff/my-reports" element={<MyReports />} />
          <Route path="/staff/rules" element={<Rules />} />

          {/* Team-lead pages: managers only, with their own data provider [UI-02][UI-05] */}
          <Route
            element={
              <ProtectedRoute role="staff" staffRole="manager">
                <TeamLeadProvider>
                  <Outlet />
                </TeamLeadProvider>
              </ProtectedRoute>
            }
          >
            <Route path="manager-dashboard" element={<ManagerDashboard />} />
            <Route path="team-notifications" element={<ManagerNotification />} />
            <Route path="team-tasks" element={<ManagerTask />} />
          </Route>
        </Route>

        {/* 404 */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
};

export default AppRoutes;
