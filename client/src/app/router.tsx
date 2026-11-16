import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/shell/AppShell';
import { homeFor } from '@/components/shell/nav';
import { Skeleton } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Brand } from '@/components/shell/Brand';
import { ApiError } from '@/lib/api';
import { can, isEmployee, useSession, useSessionEvents } from '@/features/auth/session';
import type { Permission, Session } from '@/lib/types';

const TodayPage = lazy(() =>
  import('@/features/staff/TodayPage').then((m) => ({ default: m.TodayPage })),
);
const OverviewPage = lazy(() =>
  import('@/features/admin/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);

const PageFallback = () => (
  <div className="flex flex-col gap-4" aria-busy>
    <Skeleton className="h-8 w-64" />
    <Skeleton className="h-40 w-full" />
  </div>
);

const Lazy = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<PageFallback />}>{children}</Suspense>
);

/** Signed in (and password changed) → render; otherwise go to sign-in. */
const RequireSession = () => {
  useSessionEvents();
  const { data: session, isPending, error, refetch, isFetching } = useSession();
  const location = useLocation();
  if (isPending)
    return (
      <div className="p-8">
        <PageFallback />
      </div>
    );
  // Offline or server asleep: say so instead of sending them to sign in
  if (
    !session &&
    error instanceof ApiError &&
    (error.status === 0 || error.status >= 500)
  )
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4">
        <Brand />
        <h1 className="text-2xl font-bold">Can’t reach StarTech Staff</h1>
        <p role="alert" className="text-muted">
          {error.status === 0
            ? 'Check your internet connection. You need to be online to clock in.'
            : 'The server is starting up. Try again in a moment.'}
        </p>
        <Button
          variant="primary"
          size="lg"
          loading={isFetching}
          onClick={() => refetch()}
        >
          Try again
        </Button>
      </main>
    );
  if (!session)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  if (session.mustChangePassword) return <Navigate to="/change-password" replace />;
  return <Outlet />;
};

/** Gate an area by a check on the session; otherwise send the user home. */
const Gate = ({ allow }: { allow: (s: Session) => boolean }) => {
  const { data: session } = useSession();
  if (!session) return null;
  return allow(session) ? <Outlet /> : <Navigate to={homeFor(session)} replace />;
};

/** A lazily loaded screen: page(() => import('…'), 'ExportName') */
const page = <M extends Record<string, unknown>>(
  load: () => Promise<M>,
  name: keyof M,
) => {
  const C = lazy(() => load().then((m) => ({ default: m[name] as ComponentType })));
  return (
    <Lazy>
      <C />
    </Lazy>
  );
};

const perm = (p: Permission) => (s: Session) => can(s, p);

export const router = createBrowserRouter([
  // Loaded on demand: most visits are already signed in [Phase 4]
  { path: '/login', element: page(() => import('@/features/auth/pages'), 'SignInPage') },
  // Old URLs from the previous app
  { path: '/staff/login', element: <Navigate to="/login" replace /> },
  { path: '/admin/login', element: <Navigate to="/login" replace /> },
  {
    path: '/forgot-password',
    element: page(() => import('@/features/auth/pages'), 'ForgotPasswordPage'),
  },
  {
    path: '/reset-password',
    element: page(() => import('@/features/auth/pages'), 'ResetPasswordPage'),
  },
  {
    path: '/change-password',
    element: page(() => import('@/features/auth/pages'), 'ChangePasswordPage'),
  },
  // Public careers page: no sign-in [3.6]
  {
    path: '/careers',
    element: page(() => import('@/features/hiring/CareersPages'), 'CareersPage'),
  },
  {
    path: '/careers/:slug',
    element: page(() => import('@/features/hiring/CareersPages'), 'CareerJobPage'),
  },
  // ID card check from the QR code: public, no sign-in [ID cards]
  {
    path: '/verify/:token',
    element: page(() => import('@/features/people/VerifyPage'), 'VerifyPage'),
  },
  // Reception tablet: no user session, authenticated by its kiosk token [3.2]
  {
    path: '/kiosk',
    element: page(() => import('@/features/time/KioskPage'), 'KioskPage'),
  },
  {
    element: <RequireSession />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <HomeRedirect /> },
          // Everyone signed in
          // One review or plan: the person, their manager, colleagues asked
          // for feedback and HR all land here; the server shapes the view [3.5]
          {
            path: '/reviews/:id',
            element: page(
              () => import('@/features/performance/AppraisalPage'),
              'AppraisalPage',
            ),
          },
          // Two-step sign-in [Phase 4]
          {
            path: '/security',
            element: page(() => import('@/features/auth/SecurityPage'), 'SecurityPage'),
          },
          // Notification centre, announcements and surveys [3.7]
          {
            path: '/notifications',
            element: page(
              () => import('@/features/comms/NotificationsPage'),
              'NotificationsPage',
            ),
          },
          {
            path: '/announcements/:id',
            element: page(
              () => import('@/features/comms/AnnouncementPages'),
              'AnnouncementPage',
            ),
          },
          {
            path: '/surveys/:id',
            element: page(() => import('@/features/comms/EngagementPages'), 'SurveyPage'),
          },
          // One expense claim: the person, their line manager and finance [3.8]
          {
            // One department's dashboard: HR (any) or its team lead [3.9]
            path: '/reports/departments/:id',
            element: page(
              () => import('@/features/analytics/AnalyticsPages'),
              'DepartmentReportPage',
            ),
          },
          {
            path: '/expenses/:id',
            element: page(() => import('@/features/expenses/ExpensePages'), 'ClaimPage'),
          },
          {
            path: '/plans/:id',
            element: page(() => import('@/features/performance/StaffPages'), 'PipPage'),
          },
          // Hiring [3.6]: tabs and actions follow permissions; the server
          // checks hiring manager, interviewer and checklist roles
          {
            path: '/hiring',
            element: page(() => import('@/features/hiring/HiringPages'), 'HiringPage'),
          },
          {
            path: '/hiring/jobs/:id',
            element: page(
              () => import('@/features/hiring/HiringPages'),
              'RequisitionPage',
            ),
          },
          {
            path: '/hiring/applications/:id',
            element: page(
              () => import('@/features/hiring/ApplicationPage'),
              'ApplicationPage',
            ),
          },
          {
            path: '/checklists/:id',
            element: page(
              () => import('@/features/hiring/ChecklistPage'),
              'ChecklistPage',
            ),
          },
          // How the system works; the server filters sections per person [Phase 4]
          {
            path: '/docs',
            element: page(() => import('@/features/docs/DocsPage'), 'DocsPage'),
          },
          {
            path: '/directory',
            element: page(
              () => import('@/features/people/DirectoryPage'),
              'DirectoryPage',
            ),
          },
          {
            element: <Gate allow={isEmployee} />,
            children: [
              {
                path: '/staff',
                element: (
                  <Lazy>
                    <TodayPage />
                  </Lazy>
                ),
              },
              {
                path: '/staff/tasks',
                element: page(() => import('@/features/staff/TasksPage'), 'TasksPage'),
              },
              {
                path: '/staff/my-attendance',
                element: page(
                  () => import('@/features/staff/AttendancePage'),
                  'AttendancePage',
                ),
              },
              {
                path: '/staff/leave',
                element: page(() => import('@/features/staff/LeavePage'), 'LeavePage'),
              },
              {
                path: '/staff/leave-status',
                element: <Navigate to="/staff/leave" replace />,
              },
              {
                path: '/staff/payroll',
                element: page(() => import('@/features/staff/PayPage'), 'PayPage'),
              },
              {
                path: '/staff/reviews',
                element: page(
                  () => import('@/features/performance/StaffPages'),
                  'MyPerformancePage',
                ),
              },
              {
                path: '/staff/tickets',
                element: page(
                  () => import('@/features/helpdesk/StaffHelpDeskPage'),
                  'StaffHelpDeskPage',
                ),
              },
              {
                path: '/staff/tickets/:id',
                element: page(
                  () => import('@/features/helpdesk/StaffHelpDeskPage'),
                  'StaffTicketPage',
                ),
              },
              {
                path: '/staff/my-reports',
                element: page(() => import('@/features/staff/MorePages'), 'ReportsPage'),
              },
              {
                path: '/staff/rules',
                element: page(
                  () => import('@/features/comms/PoliciesPage'),
                  'PoliciesPage',
                ),
              },
              {
                path: '/staff/announcements',
                element: page(
                  () => import('@/features/comms/AnnouncementPages'),
                  'AnnouncementsPage',
                ),
              },
              {
                path: '/staff/expenses',
                element: page(
                  () => import('@/features/expenses/ExpensePages'),
                  'MyExpensesPage',
                ),
              },
              {
                path: '/staff/assets',
                element: page(
                  () => import('@/features/assets/AssetPages'),
                  'MyAssetsPage',
                ),
              },
              {
                path: '/staff/feedback',
                element: page(
                  () => import('@/features/comms/EngagementPages'),
                  'FeedbackPage',
                ),
              },
              {
                path: '/staff/timesheets',
                element: page(
                  () => import('@/features/time/TimesheetPage'),
                  'TimesheetPage',
                ),
              },
              {
                path: '/staff/profile',
                element: page(
                  () => import('@/features/people/MyProfilePage'),
                  'MyProfilePage',
                ),
              },
            ],
          },
          {
            element: <Gate allow={(s) => s.isTeamLead} />,
            children: [
              {
                path: '/staff/team-report',
                element: page(
                  () => import('@/features/analytics/AnalyticsPages'),
                  'MyTeamReport',
                ),
              },
              {
                path: '/staff/team-performance',
                element: page(
                  () => import('@/features/performance/StaffPages'),
                  'TeamPerformancePage',
                ),
              },
              {
                path: '/staff/manager-dashboard',
                element: page(
                  () => import('@/features/team/TeamPages'),
                  'TeamOverviewPage',
                ),
              },
              {
                path: '/staff/team-tasks',
                element: page(() => import('@/features/team/TeamPages'), 'TeamTasksPage'),
              },
              {
                path: '/staff/team-approvals',
                element: page(
                  () => import('@/features/time/ApprovalsPage'),
                  'TeamApprovalsPage',
                ),
              },
              {
                path: '/staff/team-notifications',
                element: page(
                  () => import('@/features/comms/AnnouncementPages'),
                  'TeamNoticesPage',
                ),
              },
            ],
          },
          {
            element: <Gate allow={(s) => s.isAdmin} />,
            children: [
              {
                path: '/admin',
                element: (
                  <Lazy>
                    <OverviewPage />
                  </Lazy>
                ),
              },
              {
                element: <Gate allow={perm('staff:read')} />,
                children: [
                  {
                    path: '/admin/staff',
                    element: page(
                      () => import('@/features/admin/PeoplePage'),
                      'PeoplePage',
                    ),
                  },
                  {
                    path: '/admin/staff/:id',
                    element: page(
                      () => import('@/features/people/PersonPage'),
                      'PersonPage',
                    ),
                  },
                  {
                    path: '/admin/add-staff',
                    element: <Navigate to="/admin/staff?new=1" replace />,
                  },
                ],
              },
              {
                element: <Gate allow={perm('departments:manage')} />,
                children: [
                  {
                    path: '/admin/departments',
                    element: page(
                      () => import('@/features/admin/DepartmentsPage'),
                      'DepartmentsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('attendance:read')} />,
                children: [
                  {
                    path: '/admin/manage-attendance',
                    element: page(
                      () => import('@/features/admin/AttendanceAdminPage'),
                      'AttendanceAdminPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('attendance:manage')} />,
                children: [
                  {
                    path: '/admin/time',
                    element: page(
                      () => import('@/features/time/TimeAdminPage'),
                      'TimeAdminPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('leave:approve')} />,
                children: [
                  {
                    path: '/admin/leaves',
                    element: page(
                      () => import('@/features/admin/LeaveRequestsPage'),
                      'LeaveRequestsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('payroll:read')} />,
                children: [
                  {
                    path: '/admin/payroll',
                    element: page(
                      () => import('@/features/admin/PayrollPage'),
                      'PayrollPage',
                    ),
                  },
                  {
                    path: '/admin/payroll/runs/:id',
                    element: page(() => import('@/features/payroll/RunPage'), 'RunPage'),
                  },
                  {
                    path: '/admin/salary-history',
                    element: <Navigate to="/admin/payroll?tab=deductions" replace />,
                  },
                ],
              },
              {
                element: <Gate allow={perm('reviews:manage')} />,
                children: [
                  {
                    path: '/admin/reviews',
                    element: page(
                      () => import('@/features/performance/AdminPages'),
                      'PerformanceAdminPage',
                    ),
                  },
                  {
                    path: '/admin/reviews/cycles/:id',
                    element: page(
                      () => import('@/features/performance/AdminPages'),
                      'CyclePage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('tasks:manage')} />,
                children: [
                  {
                    path: '/admin/tasks',
                    element: page(
                      () => import('@/features/admin/WorkPages'),
                      'TasksAdminPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('tickets:manage')} />,
                children: [
                  {
                    path: '/admin/manage-tickets',
                    element: page(
                      () => import('@/features/helpdesk/AdminHelpDeskPage'),
                      'HelpDeskAdminPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('announcements:manage')} />,
                children: [
                  {
                    path: '/admin/notification',
                    element: page(
                      () => import('@/features/comms/AnnouncementPages'),
                      'ManageAnnouncementsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('assets:manage')} />,
                children: [
                  {
                    path: '/admin/assets',
                    element: page(
                      () => import('@/features/assets/AssetPages'),
                      'AssetsAdminPage',
                    ),
                  },
                  {
                    path: '/admin/assets/:id',
                    element: page(
                      () => import('@/features/assets/AssetPages'),
                      'AssetPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('payroll:read')} />,
                children: [
                  {
                    path: '/admin/expenses',
                    element: page(
                      () => import('@/features/expenses/ExpensePages'),
                      'ExpensesAdminPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('engagement:manage')} />,
                children: [
                  {
                    path: '/admin/engagement',
                    element: page(
                      () => import('@/features/comms/EngagementAdminPage'),
                      'EngagementAdminPage',
                    ),
                  },
                  {
                    path: '/admin/engagement/surveys/:id',
                    element: page(
                      () => import('@/features/comms/EngagementAdminPage'),
                      'SurveyResultsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('reports:read')} />,
                children: [
                  {
                    path: '/admin/manage-reports',
                    element: page(
                      () => import('@/features/admin/WorkPages'),
                      'ReportsAdminPage',
                    ),
                  },
                  // [3.9]
                  {
                    path: '/admin/analytics',
                    element: page(
                      () => import('@/features/analytics/AnalyticsPages'),
                      'HrAnalyticsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('insights:read')} />,
                children: [
                  {
                    path: '/admin/recommendations',
                    element: page(
                      () => import('@/features/admin/SystemPages'),
                      'InsightsPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('audit:read')} />,
                children: [
                  {
                    path: '/admin/audit-log',
                    element: page(
                      () => import('@/features/admin/SystemPages'),
                      'AuditLogPage',
                    ),
                  },
                ],
              },
              // Data requests and retention (NDPA) [Phase 4]
              {
                element: <Gate allow={perm('privacy:manage')} />,
                children: [
                  {
                    path: '/admin/privacy',
                    element: page(
                      () => import('@/features/admin/PrivacyPage'),
                      'PrivacyPage',
                    ),
                  },
                ],
              },
              {
                element: <Gate allow={perm('settings:manage')} />,
                children: [
                  {
                    path: '/admin/settings',
                    element: page(
                      () => import('@/features/admin/SystemPages'),
                      'SettingsPage',
                    ),
                  },
                ],
              },
            ],
          },
          { path: '*', element: page(() => import('./NotFound'), 'NotFound') },
        ],
      },
    ],
  },
]);

function HomeRedirect() {
  const { data: session } = useSession();
  return session ? <Navigate to={homeFor(session)} replace /> : null;
}
