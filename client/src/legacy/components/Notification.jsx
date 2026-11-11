import { assets } from '../assets';
import { formatDate } from './formatHelper';
import styles from './comps.module.scss';

const Notification = ({ notifications, readNotification }) => {
  return (
    <>
      {notifications.length === 0 ? (
        <p>No notification at this time</p>
      ) : (
        notifications?.map((notification) => {
          return (
            <div
              className={`${styles.notificationModalItem} ${
                !notification.isRead ? styles.unread : ''
              }`}
              key={notification._id}
            >
              <div className={styles.item}>
                <h3>{notification.title}</h3>
                <h6>Sent by: {notification.senderRole}</h6>
                <p>{notification.message}</p>
                <p>{formatDate(notification.createdAt)}</p>
              </div>

              <div
                className={styles.close}
                onClick={() => readNotification(notification._id)}
              >
                <img src={assets.checkmark} alt="" />
              </div>
            </div>
          );
        })
      )}
    </>
  );
};

export default Notification;
