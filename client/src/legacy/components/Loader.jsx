import styles from './comps.module.scss';

const Loader = ({ text = 'Loading...' }) => {
  return (
    <div className={styles.loaderContainer}>
      <div className={styles.spinner}></div>
      <p>{text}</p>
    </div>
  );
};

export default Loader;
