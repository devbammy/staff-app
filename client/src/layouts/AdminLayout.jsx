import { NavLink, Outlet } from 'react-router-dom';
import {
  Element3,
  CalendarTick,
  TaskSquare,
  MessageQuestion,
  CardTick,
  Notification,
  DocumentText,
  UserAdd,
  TrendUp,
  Profile2User,
  ReceiptItem,
  NoteAdd,
  Hierarchy2,
  LampCharge,
} from 'iconsax-reactjs';
import { assets } from '../assets';
import styles from './layout.module.scss';

const AdminLayout = () => {
  const menuGroups = [
    {
      group: 'Main',
      links: [
        { name: 'Dashboard', to: '/admin', icon: Element3 },
        {
          name: 'Departments Overview',
          to: '/admin/recommendations',
          icon: LampCharge,
        },
      ],
    },
    {
      group: 'Operations',
      links: [
        {
          name: 'Pending Attendance',
          to: '/admin/pending-attendance',
          icon: CalendarTick,
        },
        {
          name: 'Attendance Logs',
          to: '/admin/manage-attendance',
          icon: ReceiptItem,
        },
        { name: 'Staff Tasks', to: '/admin/tasks', icon: TaskSquare },
        { name: 'Reports', to: '/admin/manage-reports', icon: DocumentText },
      ],
    },
    {
      group: 'People',
      links: [
        {
          name: 'Manage Departments',
          to: '/admin/departments',
          icon: Hierarchy2,
        },
        { name: 'Manage Staff', to: '/admin/staff', icon: Profile2User },
        { name: 'Add New Staff', to: '/admin/add-staff', icon: UserAdd },
        { name: 'Manage Leaves', to: '/admin/leaves', icon: NoteAdd },
        { name: 'Performance Reviews', to: '/admin/reviews', icon: TrendUp },
      ],
    },
    {
      group: 'Finance & Support',
      links: [
        { name: 'Payroll', to: '/admin/payroll', icon: CardTick },
        { name: 'Tickets', to: '/admin/manage-tickets', icon: MessageQuestion },
        {
          name: 'Announcements',
          to: '/admin/notification',
          icon: Notification,
        },
      ],
    },
  ];

  return (
    <div className={styles.staffLayout}>
      <nav className={styles.navLinks}>
        <div className={styles.logo}>
          <img src={assets.logo} alt="" />
        </div>
        {menuGroups.map((group, idx) => (
          <div key={idx} className={styles.navGroup}>
            <p className={styles.groupTitle}>{group.group}</p>
            {group.links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === '/admin'}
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

      <main>
        <Outlet />
      </main>
    </div>
  );
};

export default AdminLayout;
