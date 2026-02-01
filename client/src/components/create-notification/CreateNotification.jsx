import { useState } from 'react';
import { toast } from 'sonner';
import { sendNotification } from '../../api/admin';
import styles from './createNotification.module.scss';

const CreateNotification = ({ setCreateNotification, onSuccess }) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await sendNotification({ title, message });
      if (res.success) {
        toast.success('Announcement broadcasted successfully');
        setTitle('');
        setMessage('');
        onSuccess?.(); // Refresh the list in the background
        setCreateNotification(false);
      }
    } catch (error) {
      console.log(error);
      toast.error('Failed to send notification');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={styles.modalOverlay}
      onClick={() => setCreateNotification(false)}
    >
      <div className={styles.modernModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div className={styles.badgeLabel}>Broadcast</div>
          <h3>New Announcement</h3>
          <p>
            This message will be instantly visible to all staff members across
            the platform.
          </p>
        </div>

        <form onSubmit={handleSubmit} className={styles.modalForm}>
          <div className={styles.formGroup}>
            <label htmlFor="notifTitle">Headline</label>
            <input
              id="notifTitle"
              type="text"
              placeholder="e.g. Office Closure, Monthly Review..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="notifMsg">Detailed Message</label>
            <textarea
              id="notifMsg"
              placeholder="Write the content of your announcement here..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows="6"
              required
            />
          </div>

          <div className={styles.modalActions}>
            <button
              type="submit"
              className={`btn ${styles.submitBtn}`}
              disabled={loading}
            >
              {loading ? 'Broadcasting...' : 'Send to All Staff'}
            </button>
            <button
              type="button"
              className={`btn ${styles.cancelLink}`}
              onClick={() => setCreateNotification(false)}
            >
              Discard Draft
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateNotification;
