import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import { toast } from 'sonner';
import { getAllStaff, postReview, fetchAllReviews } from '../../../api/admin';
import styles from './reviews.module.scss';
import Loader from '../../../components/Loader';
import ReviewModal from '../../../components/review-modal/ReviewModal';

const Reviews = () => {
  const [reviews, setReviews] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [filters, setFilters] = useState({ staffId: '', period: '' });
  const [showModal, setShowModal] = useState(false);
  const [newReview, setNewReview] = useState({
    staffId: '',
    rating: '',
    comments: '',
    period: '',
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadReviews();
    loadStaff();
  }, []);

  const loadReviews = async () => {
    try {
      setLoading(true);
      const res = await fetchAllReviews(filters);
      if (res.success) setReviews(res.data.reviews);
    } catch {
      toast.error('Error loading reviews');
    } finally {
      setLoading(false);
    }
  };

  const loadStaff = async () => {
    try {
      const res = await getAllStaff();
      if (res.success) setStaffList(res.data.staff);
    } catch {
      toast.error('Failed to load staff list');
    }
  };

  const handleAddReview = async (e) => {
    e.preventDefault();
    try {
      const res = await postReview(newReview);
      if (res.success) {
        toast.success('Review added successfully');
        loadReviews();
        setShowModal(false);
        setNewReview({ staffId: '', rating: '', comments: '', period: '' });
      } else {
        // e.g. duplicate review for the period [UI-01]
        toast.error(res.message || 'Error adding review');
      }
    } catch {
      toast.error('Error adding review');
    }
  };

  // Helper to render stars based on numeric rating
  const renderStars = (rating) => {
    return Array.from({ length: 5 }, (_, i) => (
      <span
        key={i}
        className={i < rating ? styles.starFilled : styles.starEmpty}
      >
        ★
      </span>
    ));
  };

  return (
    <div className={styles.reviewsPage}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.topBar}>
          <div>
            <h2>Performance Reviews</h2>
            <p>Manage and monitor staff performance ratings</p>
          </div>
          <button onClick={() => setShowModal(true)} className={styles.addBtn}>
            + Add New Review
          </button>
        </div>

        {/* Modern Filter Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadReviews();
          }}
          className={styles.filterBar}
        >
          <div className={styles.filterGroup}>
            <select
              value={filters.staffId}
              onChange={(e) =>
                setFilters({ ...filters, staffId: e.target.value })
              }
            >
              <option value="">All Employees</option>
              {staffList?.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="month"
              value={filters.period}
              onChange={(e) =>
                setFilters({ ...filters, period: e.target.value })
              }
            />
            <button type="submit" className={styles.filterBtn}>
              Filter
            </button>
          </div>
        </form>

        {loading ? (
          <Loader text="Fetching reviews..." />
        ) : reviews.length === 0 ? (
          <div className={styles.emptyState}>
            No reviews found for this selection.
          </div>
        ) : (
          <div className={styles.reviewGrid}>
            {reviews.map((r) => (
              <div key={r._id} className={styles.reviewCard}>
                <div className={styles.cardHeader}>
                  <div className={styles.staffInfo}>
                    <div className={styles.avatar}>
                      {r.staff?.name?.charAt(0)}
                    </div>
                    <div>
                      <h4>{r.staff?.name}</h4>
                      <span>{r.staff?.department?.name || 'General'}</span>
                    </div>
                  </div>
                  <div className={styles.periodBadge}>{r.period}</div>
                </div>

                <div className={styles.ratingContainer}>
                  {renderStars(r.rating)}
                  <span className={styles.ratingNumber}>({r.rating}/5)</span>
                </div>

                <div className={styles.commentBox}>
                  <p>{r.comments || 'No comments provided for this period.'}</p>
                </div>

                <div className={styles.cardFooter}>
                  <span>
                    Reviewed by: <strong>{r.reviewer || 'Admin'}</strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showModal && (
        <ReviewModal
          handleAddReview={handleAddReview}
          setNewReview={setNewReview}
          newReview={newReview}
          setShowModal={setShowModal}
          staffList={staffList}
        />
      )}
    </div>
  );
};

export default Reviews;
