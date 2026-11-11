import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useManager } from '../../../context/ManagerContext';
import {
  sendDepartmentNotification,
  deleteNotification as apiDeleteNotification,
} from '../../../api/manager';
import styles from './notification.module.scss';

const ManagerNotification = () => {
  const { loading, notifications, loadNotifications } = useManager();

  const [form, setForm] = useState({
    title: '',
    message: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    loadNotifications();
  }, []);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.message.trim()) {
      return toast.error('Please fill in all fields');
    }

    setIsSubmitting(true);
    try {
      const res = await sendDepartmentNotification(form);
      if (res?.success) {
        toast.success('Notification sent to your department');
        setForm({ title: '', message: '' });
        loadNotifications(); // Refresh list
      } else {
        toast.error(res?.message || 'Failed to send notification'); // [UI-01]
      }
    } catch {
      toast.error('Failed to send notification');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this notification?')) return;

    try {
      const res = await apiDeleteNotification(id);
      if (res?.success) {
        toast.success('Notification deleted');
        loadNotifications();
      } else {
        toast.error(res?.message || 'Failed to delete notification'); // [UI-01]
      }
    } catch {
      toast.error('Failed to delete notification');
    }
  };

  return (
    <section className={styles.container}>
      <header className={styles.pageHeader}>
        <div>
          <h2>Department Announcements</h2>
          <p>Broadcast important updates to your team members</p>
        </div>
      </header>

      <div className={styles.layout}>
        {/* CREATE FORM */}
        <div className={styles.formCard}>
          <h3>New Announcement</h3>
          <form onSubmit={handleSubmit}>
            <div className={styles.inputGroup}>
              <label>Title</label>
              <input
                type="text"
                name="title"
                placeholder="e.g., System Maintenance"
                value={form.title}
                onChange={handleChange}
              />
            </div>

            <div className={styles.inputGroup}>
              <label>Message</label>
              <textarea
                name="message"
                placeholder="Write your message here..."
                rows="5"
                value={form.message}
                onChange={handleChange}
              />
            </div>

            <button
              type="submit"
              className={styles.submitBtn}
              disabled={isSubmitting || loading}
            >
              {isSubmitting ? 'Sending...' : 'Post Announcement'}
            </button>
          </form>
        </div>

        {/* NOTIFICATIONS LIST */}
        <div className={styles.listSection}>
          <h3>Recent History</h3>
          {loading && <p className={styles.info}>Loading history...</p>}

          <div className={styles.grid}>
            {notifications?.length === 0 && !loading && (
              <div className={styles.emptyState}>
                <p>No notifications sent yet.</p>
              </div>
            )}

            {Array.isArray(notifications) &&
              notifications?.map((n) => (
                <div key={n._id} className={styles.card}>
                  <div className={styles.cardHeader}>
                    <h4>{n.title}</h4>
                    <div className={styles.badge}>{n.readRate || 0}% Seen</div>
                  </div>

                  <p className={styles.message}>{n.message}</p>

                  <div className={styles.cardFooter}>
                    <span>
                      {new Date(n.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>

                    <button
                      onClick={() => handleDelete(n._id)}
                      className={styles.deleteBtn}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default ManagerNotification;
