import { useState, useEffect } from 'react';
import {
  deleteNotificationApi,
  getNotificationReport,
} from '../../../api/admin';
import { formatDate } from '../../../components/formatHelper';
import AdminHeader from '../../../components/AdminHeader';
import styles from './notification.module.scss';
import { toast } from 'sonner';
import Loader from '../../../components/Loader';
import CreateNotification from '../../../components/create-notification/CreateNotification';
import ReadersModal from '../../../components/readers-modal/ReadersModal';

const Notification = () => {
  const [createNotification, setCreateNotification] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [selectedReaders, setSelectedReaders] = useState([]);
  const [showReadersModal, setShowReadersModal] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchNotifications = async () => {
    try {
      setLoading(true);
      const { data } = await getNotificationReport();
      if (data.success) setNotifications(data.data);
    } catch {
      toast.error('Failed to fetch notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const handleViewReaders = (readers) => {
    setSelectedReaders(readers);
    setShowReadersModal(true);
  };

  const deleteNotification = async (id) => {
    if (!window.confirm('Are you sure you want to delete this announcement?'))
      return;
    // handleResponse never throws; this always reported success [UI-01]
    const res = await deleteNotificationApi(id);
    if (!res.success) {
      toast.error(res.message || 'Failed to delete');
      return;
    }
    toast.success('Notification removed');
    fetchNotifications();
  };

  return (
    <div className={styles.notificationPage}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.pageHeader}>
          <div>
            <h2>Broadcast Center</h2>
            <p>Create and monitor internal staff announcements.</p>
          </div>
          <button
            onClick={() => setCreateNotification(true)}
            className={styles.createBtn}
          >
            + New Announcement
          </button>
        </div>

        {loading ? (
          <Loader text="Fetching broadcast history..." />
        ) : notifications.length === 0 ? (
          <div className={styles.emptyState}>
            No notifications have been sent yet.
          </div>
        ) : (
          <div className={styles.notificationGrid}>
            {notifications.map((n) => {
              const readPercent =
                Math.round((n.totalRead / n.totalRecipients) * 100) || 0;
              return (
                <div key={n._id} className={styles.card}>
                  <div className={styles.cardHeader}>
                    <span className={styles.date}>
                      {formatDate(n.createdAt)}
                    </span>
                    <button
                      className={styles.delBtn}
                      onClick={() => deleteNotification(n._id)}
                    >
                      🗑
                    </button>
                  </div>

                  <div className={styles.cardBody}>
                    <h4>{n.title}</h4>
                    <p>{n.message}</p>
                    <p>Sender: {n?.sender?.name}</p>
                  </div>

                  <div className={styles.reachSection}>
                    <div className={styles.reachInfo}>
                      <span>
                        Reach: <strong>{readPercent}%</strong>
                      </span>
                      <span>
                        {n.totalRead}/{n.totalRecipients} Read
                      </span>
                    </div>
                    <div className={styles.progressBar}>
                      <div
                        className={styles.progressFill}
                        style={{ width: `${readPercent}%` }}
                      ></div>
                    </div>
                  </div>

                  <div className={styles.cardFooter}>
                    <button
                      onClick={() => handleViewReaders(n.readers)}
                      className={styles.viewLink}
                    >
                      View Detailed Read List
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {createNotification && (
        <CreateNotification
          setCreateNotification={setCreateNotification}
          onSuccess={fetchNotifications}
        />
      )}

      {showReadersModal && (
        <ReadersModal
          selectedReaders={selectedReaders}
          setShowReadersModal={setShowReadersModal}
        />
      )}
    </div>
  );
};

export default Notification;
