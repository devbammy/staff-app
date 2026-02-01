import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import StaffHeader from '../../../components/StaffHeader';
import { getMyReviews } from '../../../api/staff';
import Loader from '../../../components/Loader';
import styles from './reviews.module.scss';

const MyReviews = () => {
  const [reviews, setReviews] = useState([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchReviews = async () => {
      try {
        const res = await getMyReviews();
        if (res?.success) {
          setReviews(res.data.reviews || []);
          setReviewCount(res.data.count);
        }
      } catch (error) {
        toast.error('Error fetching reviews');
      } finally {
        setLoading(false);
      }
    };
    fetchReviews();
  }, []);

  const avgRating = useMemo(() => {
    if (!reviews.length) return 0;
    const sum = reviews.reduce((acc, curr) => acc + curr.rating, 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  if (loading) return <Loader text="Analyzing performance data..." />;

  return (
    <div className={styles.reviewsPage}>
      <StaffHeader title="Performance Reviews" />

      <div className={styles.container}>
        <header className={styles.pageHeader}>
          <div className={styles.titleInfo}>
            <h1>My Performance</h1>
            <p>Track your growth and feedback from management.</p>
          </div>
          {reviews.length > 0 && (
            <div className={styles.statsCard}>
              <span>Average Rating</span>
              <div className={styles.bigScore}>
                <span className={styles.star}>★</span> {avgRating}
              </div>
            </div>
          )}
        </header>

        <div className={styles.reviewsList}>
          {reviews.length === 0 ? (
            <div className={styles.emptyState}>
              <p>No reviews have been posted yet. Keep up the great work!</p>
            </div>
          ) : (
            reviews.map((review) => (
              <div key={review._id} className={styles.reviewCard}>
                <div className={styles.cardSide}>
                  <div
                    className={`${styles.ratingPill} ${
                      review.rating >= 4
                        ? styles.high
                        : review.rating >= 3
                        ? styles.mid
                        : styles.low
                    }`}
                  >
                    {review.rating.toFixed(1)}
                  </div>
                  <span className={styles.period}>{review.period}</span>
                </div>

                <div className={styles.cardMain}>
                  <div className={styles.meta}>
                    <span className={styles.reviewer}>
                      Reviewed by: <strong>{review.reviewer}</strong>
                    </span>
                  </div>
                  <p className={styles.comments}>"{review.comments}"</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default MyReviews;
