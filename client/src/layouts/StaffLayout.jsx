import { NavLink, Outlet } from 'react-router-dom';
import {
  Element3,
  CalendarTick,
  TaskSquare,
  MessageQuestion,
  WalletMoney,
  DocumentText,
  Airplane,
  Status,
  Judge,
  Ranking,
} from 'iconsax-reactjs';
import styles from './layout.module.scss';
import { useStaffAuth } from '../context/StaffAuthContext';

const StaffLayout = () => {
  const { staff } = useStaffAuth();

  const menuGroups = [
    {
      group: 'Overview',
      links: [{ name: 'Dashboard', to: '/staff', icon: Element3 }],
    },
    {
      group: 'Daily Work',
      links: [
        { name: 'My Tasks', to: '/staff/tasks', icon: TaskSquare },
        { name: 'Attendance', to: '/staff/my-attendance', icon: CalendarTick },
        { name: 'Reports', to: '/staff/my-reports', icon: DocumentText },
      ],
    },

    ...(staff?.role === 'manager'
      ? [
          {
            group: 'Team Management',
            links: [
              {
                name: 'Team Dashboard',
                to: '/staff/manager-dashboard',
                icon: Element3,
              },
              {
                name: 'Team Tasks',
                to: '/staff/team-tasks',
                icon: TaskSquare,
              },
              {
                name: 'Team Notifications',
                to: '/staff/team-notifications',
                icon: MessageQuestion,
              },
            ],
          },
        ]
      : []),
    {
      group: 'Self Service',
      links: [
        { name: 'Leave', to: '/staff/leave', icon: Airplane },
        { name: 'Leave Status', to: '/staff/leave-status', icon: Status },
        { name: 'Payroll', to: '/staff/payroll', icon: WalletMoney },
        { name: 'Tickets', to: '/staff/tickets', icon: MessageQuestion },
        { name: 'My Reviews', to: '/staff/reviews', icon: Ranking },
      ],
    },
    {
      group: 'Information',
      links: [{ name: 'Rules & Regs', to: '/staff/rules', icon: Judge }],
    },
  ];

  return (
    <div className={styles.staffLayout}>
      <nav className={styles.navLinks}>
        {menuGroups.map((group, idx) => (
          <div key={idx} className={styles.navGroup}>
            <p className={styles.groupTitle}>{group.group}</p>
            {group.links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === '/staff'}
                className={({ isActive }) => (isActive ? styles.active : '')}
              >
                {({ isActive }) => (
                  <>
                    <link.icon
                      size="22"
                      variant={isActive ? 'Bold' : 'Linear'}
                      className={styles.icon}
                    />
                    <span>{link.name}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
};

export default StaffLayout;
