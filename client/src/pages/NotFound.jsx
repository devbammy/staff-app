import { Link } from 'react-router-dom';
import styles from './notFound.module.scss';
import { assets } from '../assets';

const NotFound = () => {
  return (
    <section className={styles.notFound}>
      <div className={styles.content}>
        <img src={assets.error} alt="" />
        <h2>Page Not Found</h2>
        <p>
          Sorry, the page you’re looking for doesn’t exist or has been moved.
        </p>
        <Link to="/" className={styles.btn}>
          Go Back Home
        </Link>
      </div>
    </section>
  );
};

export default NotFound;
