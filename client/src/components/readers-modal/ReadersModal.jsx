import styles from './readersModal.module.scss';

const ReadersModal = ({ selectedReaders, setShowReadersModal }) => {
  return (
    <div
      className={styles.modalOverlay}
      onClick={() => setShowReadersModal(false)}
    >
      <div className={styles.readersModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3>Read Receipts</h3>
          <p>
            The following staff members have opened and viewed this
            announcement.
          </p>
        </div>

        <div className={styles.readersContent}>
          {selectedReaders.length === 0 ? (
            <div className={styles.emptyReaders}>
              <div className={styles.icon}>🕒</div>
              <p>Waiting for the first reader...</p>
            </div>
          ) : (
            <div className={styles.readersList}>
              {selectedReaders.map((s) => (
                <div key={s._id} className={styles.readerRow}>
                  <div className={styles.readerInfo}>
                    <div className={styles.miniAvatar}>{s.name?.charAt(0)}</div>
                    <div>
                      <span className={styles.readerName}>{s.name}</span>
                      <span className={styles.readerMeta}>
                        {s.role} • {s.department}
                      </span>
                    </div>
                  </div>
                  <div className={styles.readStatus}>
                    <span className={styles.checkIcon}>✓</span> Read
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          <button
            className={`btn ${styles.closeFullBtn}`}
            onClick={() => setShowReadersModal(false)}
          >
            Close Audience Log
          </button>
        </div>
      </div>
    </div>
  );
};

export default ReadersModal;
