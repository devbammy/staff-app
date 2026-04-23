import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { assets } from '../assets';
import { useStaffAuth } from '../context/StaffAuthContext';
import {
  clockIn,
  clockOut,
  getNotification,
  markNotificationAsRead,
  getTodayAttendance,
} from '../api/staff';
import { toast } from 'sonner';
import Notification from './Notification';
import styles from './comps.module.scss';

const StaffHeader = () => {
  const nav = useNavigate();
  const { logout, staff } = useStaffAuth();

  const [loading, setLoading] = useState(false);
  const [attendance, setAttendance] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [showNotification, setShowNotification] = useState(false);

  const canClockIn = attendance?.canClockIn ?? false;
  const canClockOut = attendance?.canClockOut ?? false;
  const status = attendance?.status;

  const greeting =
    new Date().getHours() < 12
      ? 'Good morning'
      : new Date().getHours() < 18
        ? 'Good afternoon'
        : 'Good evening';

  // 🔁 Fetch attendance state
  const refreshAttendance = async () => {
    try {
      const data = await getTodayAttendance();
      setAttendance(data?.data || null);
    } catch (err) {
      setAttendance(null);
    }
  };

  useEffect(() => {
    refreshAttendance();
  }, []);

  // 🔐 Safe action handler
  const handleAction = async (actionFn) => {
    if (loading) return;

    setLoading(true);
    try {
      const { success, message } = await actionFn();
      toast[success ? 'success' : 'error'](message);
      await refreshAttendance(); // 🔄 sync UI with backend
    } catch (error) {
      toast.error(error.response?.data?.message || error.message);
    } finally {
      setLoading(false);
    }
  };

  // 🔔 Notifications
  useEffect(() => {
    getNotification()
      .then((res) => {
        const dataToSet = Array.isArray(res.data.data)
          ? res.data.data
          : res.data || [];

        setNotifications(dataToSet);
      })
      .catch((err) => {
        console.error('Failed to fetch notifications:', err);
        setNotifications([]); // Fallback to empty array on error
      });
  }, []);
  const unreadCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.isRead).length
    : 0;

  const readNotification = async (id) => {
    const { success, message } = await markNotificationAsRead(id);
    if (success) {
      toast.success(message);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
      );
    }
  };

  const isDisabled = loading || !attendance || (!canClockIn && !canClockOut);

  const isClosed =
    attendance && !canClockIn && !canClockOut && status !== 'weekend';

  const buttonLabel = loading
    ? 'Loading...'
    : canClockOut
      ? 'Clock Out'
      : canClockIn
        ? 'Clock In'
        : isClosed
          ? 'Closed'
          : 'Clock In';

  const buttonIcon = canClockOut ? assets.clockOut : assets.clockIn;

  const actionFn = canClockOut ? clockOut : canClockIn ? clockIn : null;

  return (
    <>
      <header className={styles.staffHeader}>
        <div className={styles.left}>
          <h3>{staff?.role}</h3>
          <p>
            {greeting}, {staff?.name}
          </p>
        </div>

        <button
          className={`btn ${styles.btn}`}
          disabled={isDisabled}
          onClick={() => {
            if (!actionFn) return;

            if (canClockOut) {
              const confirmLogout = window.confirm(
                'Are you sure you want to clock out?',
              );
              if (!confirmLogout) return;
            }

            handleAction(actionFn);
          }}
        >
          <img src={buttonIcon} alt={buttonLabel} />
          <p>{buttonLabel}</p>
        </button>

        <div className={styles.right}>
          <div
            className={styles.notification}
            onClick={() => setShowNotification((p) => !p)}
          >
            <img src={assets.bell} alt="" />
            {unreadCount > 0 && (
              <span className={styles.badge}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </div>

          <div
            className={styles.avatar}
            onClick={() => nav('/staff/profile')}
            role="button"
          >
            <img src={assets.male} alt="profile" />
          </div>

          <div className={styles.logout} onClick={logout} role="button">
            <img src={assets.logout} alt="logout" />
          </div>
        </div>
      </header>

      {showNotification && (
        <div className={`${styles.notificationModal} ${styles.show}`}>
          <Notification
            notifications={notifications}
            readNotification={readNotification}
          />
        </div>
      )}
    </>
  );
};

export default StaffHeader;
