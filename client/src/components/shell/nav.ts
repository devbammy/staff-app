import {
  BadgeCheck,
  BookOpen,
  Briefcase,
  Building2,
  Contact,
  CalendarCheck2,
  CalendarDays,
  CalendarClock,
  ClipboardCheck,
  Timer,
  ClipboardList,
  FileText,
  History,
  Inbox,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  Megaphone,
  MessageCircleHeart,
  HeartHandshake,
  MessageSquare,
  ScrollText,
  Settings,
  Sun,
  Target,
  UserRound,
  Users,
  Wallet,
  ChartColumn,
  Receipt,
  Laptop,
  type LucideIcon,
  ShieldCheck,
} from 'lucide-react';
import type { Permission, Session } from '@/lib/types';
import { can, isEmployee } from '@/features/auth/session';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Exact match for the active state (section roots) */
  end?: boolean;
  /** Shown in the phone tab bar */
  tab?: boolean;
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const admin = (
  session: Session,
  permission: Permission | null,
  item: NavItem,
): NavItem[] => ((permission ? can(session, permission) : session.isAdmin) ? [item] : []);

/** Navigation for this user, by role and permission. */
export const navFor = (session: Session): NavGroup[] => {
  const groups: NavGroup[] = [];
  // One "Hiring" entry: admin group for HR and approvers, team group for
  // leads, otherwise "Open jobs" (referrals, interviews) under My work [3.6]
  const hiresAdmin =
    can(session, 'recruitment:manage') || can(session, 'recruitment:approve');
  const hiresLead = !hiresAdmin && session.isTeamLead;

  if (isEmployee(session)) {
    groups.push({
      label: 'My work',
      items: [
        {
          to: '/staff',
          label: 'Today',
          icon: Sun,
          end: true,
          tab: true,
          keywords: ['clock in', 'home'],
        },
        { to: '/staff/tasks', label: 'Tasks', icon: ListChecks, tab: true },
        {
          to: '/staff/my-attendance',
          label: 'Attendance',
          icon: CalendarCheck2,
          keywords: ['history'],
        },
        ...(['contract', 'part_time'].includes(session.user?.employmentType ?? '')
          ? [
              {
                to: '/staff/timesheets',
                label: 'Timesheet',
                icon: Timer,
                keywords: ['hours', 'week'],
              },
            ]
          : []),
        {
          to: '/staff/leave',
          label: 'Leave',
          icon: CalendarDays,
          tab: true,
          keywords: ['holiday', 'sick'],
        },
        {
          to: '/staff/payroll',
          label: 'Pay',
          icon: Wallet,
          tab: true,
          keywords: ['salary', 'payslip'],
        },
        {
          to: '/staff/expenses',
          label: 'Expenses',
          icon: Receipt,
          keywords: ['claim', 'reimbursement', 'receipt'],
        },
        {
          to: '/staff/assets',
          label: 'My equipment',
          icon: Laptop,
          keywords: ['assets', 'laptop', 'phone', 'id card'],
        },
        {
          to: '/staff/reviews',
          label: 'Performance',
          icon: BadgeCheck,
          keywords: ['reviews', 'appraisal', 'goals', 'okr', 'feedback'],
        },
        {
          to: '/staff/tickets',
          label: 'Help desk',
          icon: MessageSquare,
          keywords: ['tickets', 'support'],
        },
        { to: '/staff/my-reports', label: 'Reports', icon: FileText },
        ...(!hiresAdmin && !hiresLead
          ? [
              {
                to: '/hiring',
                label: 'Open jobs',
                icon: Briefcase,
                keywords: ['refer', 'referral', 'interviews', 'careers', 'hiring'],
              },
            ]
          : []),
        {
          to: '/directory',
          label: 'Directory',
          icon: Contact,
          keywords: ['org chart', 'colleagues', 'people', 'who'],
        },
        {
          to: '/staff/profile',
          label: 'Profile',
          icon: UserRound,
          keywords: ['me', 'account', 'bank', 'details', 'documents', 'password'],
        },
        {
          to: '/staff/rules',
          label: 'Policies',
          icon: ScrollText,
          keywords: ['rules', 'handbook', 'accept'],
        },
        {
          to: '/staff/announcements',
          label: 'Announcements',
          icon: Megaphone,
          keywords: ['news', 'notices'],
        },
        {
          to: '/staff/feedback',
          label: 'Speak up',
          icon: MessageCircleHeart,
          keywords: ['anonymous', 'feedback', 'suggestion', 'concern'],
        },
      ],
    });
  }

  if (session.isTeamLead) {
    groups.push({
      label: 'My team',
      items: [
        { to: '/staff/manager-dashboard', label: 'Team overview', icon: Users },
        { to: '/staff/team-tasks', label: 'Team tasks', icon: ClipboardList },
        ...(hiresLead
          ? [
              {
                to: '/hiring',
                label: 'Hiring',
                icon: Briefcase,
                keywords: [
                  'recruitment',
                  'jobs',
                  'candidates',
                  'interviews',
                  'request to hire',
                ],
              },
            ]
          : []),
        {
          to: '/staff/team-report',
          label: 'Team report',
          icon: ChartColumn,
          keywords: ['dashboard', 'analytics', 'attendance rate', 'export'],
        },
        {
          to: '/staff/team-performance',
          label: 'Team performance',
          icon: Target,
          keywords: ['reviews', 'appraisal', 'goals', 'improvement plan', 'pip'],
        },
        {
          to: '/staff/team-approvals',
          label: 'Approvals',
          icon: ClipboardCheck,
          keywords: ['leave', 'overtime', 'timesheets', 'corrections', 'fixes'],
        },
        { to: '/staff/team-notifications', label: 'Team notices', icon: Megaphone },
      ],
    });
  }

  if (session.isAdmin) {
    const items = [
      ...admin(session, null, {
        to: '/admin',
        label: 'Overview',
        icon: LayoutDashboard,
        end: true,
      }),
      ...admin(session, 'staff:read', {
        to: '/admin/staff',
        label: 'People',
        icon: Users,
        keywords: ['staff', 'employees'],
      }),
      ...admin(session, 'departments:manage', {
        to: '/admin/departments',
        label: 'Departments',
        icon: Building2,
      }),
      ...admin(session, 'attendance:read', {
        to: '/admin/manage-attendance',
        label: 'Attendance',
        icon: CalendarCheck2,
      }),
      ...admin(session, 'attendance:manage', {
        to: '/admin/time',
        label: 'Working time',
        icon: CalendarClock,
        keywords: [
          'schedules',
          'shifts',
          'holidays',
          'kiosk',
          'overtime',
          'timesheets',
          'corrections',
        ],
      }),
      ...admin(session, 'leave:approve', {
        to: '/admin/leaves',
        label: 'Leave',
        keywords: ['leave requests', 'balances', 'holiday', 'leave types'],
        icon: CalendarDays,
      }),
      ...admin(session, 'payroll:read', {
        to: '/admin/payroll',
        label: 'Payroll',
        icon: Wallet,
        keywords: ['salary'],
      }),
      ...admin(session, 'payroll:read', {
        to: '/admin/expenses',
        label: 'Expenses',
        icon: Receipt,
        keywords: ['claims', 'reimbursement'],
      }),
      ...admin(session, 'assets:manage', {
        to: '/admin/assets',
        label: 'Assets',
        icon: Laptop,
        keywords: ['equipment', 'laptops', 'register', 'inventory'],
      }),
      ...admin(session, 'reviews:manage', {
        to: '/admin/reviews',
        label: 'Performance',
        icon: BadgeCheck,
        keywords: [
          'reviews',
          'appraisal',
          'cycles',
          'calibration',
          'improvement plan',
          'pip',
        ],
      }),
      // Approvers (finance) need it too [3.6]
      ...(hiresAdmin
        ? [
            {
              to: '/hiring',
              label: 'Hiring',
              icon: Briefcase,
              keywords: [
                'recruitment',
                'jobs',
                'candidates',
                'offers',
                'onboarding',
                'offboarding',
              ],
            },
          ]
        : []),
      ...admin(session, 'tasks:manage', {
        to: '/admin/tasks',
        label: 'Tasks',
        icon: ListChecks,
      }),
      ...admin(session, 'tickets:manage', {
        to: '/admin/manage-tickets',
        label: 'Help desk',
        icon: Inbox,
        keywords: ['tickets'],
      }),
      ...admin(session, 'announcements:manage', {
        to: '/admin/notification',
        label: 'Announcements',
        icon: Megaphone,
        keywords: ['notices', 'read receipts'],
      }),
      ...admin(session, 'engagement:manage', {
        to: '/admin/engagement',
        label: 'Engagement',
        icon: HeartHandshake,
        keywords: [
          'surveys',
          'pulse',
          'anonymous feedback',
          'policies',
          'acknowledgement',
        ],
      }),
      ...admin(session, 'reports:read', {
        to: '/admin/analytics',
        label: 'Analytics',
        icon: ChartColumn,
        keywords: [
          'dashboard',
          'headcount',
          'turnover',
          'reports',
          'export',
          'excel',
          'pdf',
        ],
      }),
      ...admin(session, 'reports:read', {
        to: '/admin/manage-reports',
        label: 'Staff reports',
        icon: FileText,
      }),
      ...admin(session, 'insights:read', {
        to: '/admin/recommendations',
        label: 'Insights',
        icon: Lightbulb,
      }),
      ...admin(session, 'audit:read', {
        to: '/admin/audit-log',
        label: 'Audit log',
        icon: History,
      }),
      ...admin(session, 'privacy:manage', {
        to: '/admin/privacy',
        label: 'Privacy',
        icon: ShieldCheck,
        keywords: ['data request', 'NDPA', 'retention', 'anonymise'],
      }),
      ...admin(session, 'settings:manage', {
        to: '/admin/settings',
        label: 'Settings',
        icon: Settings,
        keywords: ['policy', 'office', 'geofence'],
      }),
    ];
    // Admin-only accounts don't have "My work", so the directory lives here
    if (!isEmployee(session)) {
      items.splice(2, 0, {
        to: '/directory',
        label: 'Directory',
        icon: Contact,
        keywords: ['org chart', 'colleagues'],
      });
    }
    groups.push({ label: 'Administration', items });
  }

  // Everyone: the docs show only the sections for this person's screens [Phase 4]
  groups.push({
    label: 'Help',
    items: [
      {
        to: '/docs',
        label: 'Docs',
        icon: BookOpen,
        keywords: ['help', 'guide', 'how to', 'manual', 'documentation', 'faq'],
      },
    ],
  });

  return groups;
};

/** Where to land after sign-in. */
export const homeFor = (session: Session) => (isEmployee(session) ? '/staff' : '/admin');

export const allItems = (session: Session) => navFor(session).flatMap((g) => g.items);
