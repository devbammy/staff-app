import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../context/AdminAuthContext';
import { assets } from '../assets';
import styles from './comps.module.scss';

const AdminHeader = () => {
  const { logout } = useAdminAuth();
  const nav = useNavigate();
  const hour = new Date().getHours();

  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className={styles.adminHeader}>
      <div className={styles.left}>
        <h3>Admin</h3>
        <p>{greeting}, Admin.</p>
      </div>

      <div className={styles.right}>
        <div className={styles.logout} onClick={logout}>
          <img src={assets.logout} alt="" />
        </div>
      </div>
    </div>
  );
};

export default AdminHeader;
