import styles from './reviewModal.module.scss';

const ReviewModal = ({
  handleAddReview,
  setNewReview,
  newReview,
  setShowModal,
  staffList,
}) => {
  // Handle interactive star clicking
  const handleStarClick = (rating) => {
    setNewReview({ ...newReview, rating });
  };

  return (
    <div className={styles.modalOverlay} onClick={() => setShowModal(false)}>
      <div className={styles.modernModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3>New Performance Review</h3>
          <p>
            Evaluate staff performance and provide constructive feedback for the
            selected period.
          </p>
        </div>

        <form onSubmit={handleAddReview} className={styles.modalForm}>
          <div className={styles.formGroup}>
            <label>Employee</label>
            <select
              value={newReview.staffId}
              onChange={(e) =>
                setNewReview({ ...newReview, staffId: e.target.value })
              }
              required
            >
              <option value="">Select Employee...</option>
              {staffList.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} — {s.department}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label>Review Period</label>
            <input
              type="month"
              value={newReview.period}
              onChange={(e) =>
                setNewReview({ ...newReview, period: e.target.value })
              }
              required
            />
          </div>

          <div className={styles.formGroup}>
            <label>Performance Rating</label>
            <div className={styles.starPicker}>
              {[1, 2, 3, 4, 5].map((num) => (
                <span
                  key={num}
                  className={
                    num <= newReview.rating
                      ? styles.starActive
                      : styles.starInactive
                  }
                  onClick={() => handleStarClick(num)}
                >
                  ★
                </span>
              ))}
              {newReview.rating > 0 && (
                <span className={styles.ratingText}>
                  {newReview.rating} of 5 Stars
                </span>
              )}
            </div>
          </div>

          <div className={styles.formGroup}>
            <label>Comments & Feedback</label>
            <textarea
              placeholder="What did this employee do well? Where can they improve?"
              rows="4"
              value={newReview.comments}
              onChange={(e) =>
                setNewReview({ ...newReview, comments: e.target.value })
              }
            />
          </div>

          <div className={styles.modalActions}>
            <button type="submit" className="btn">
              Publish Review
            </button>
            <button
              type="button"
              className={styles.btn}
              onClick={() => setShowModal(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ReviewModal;
