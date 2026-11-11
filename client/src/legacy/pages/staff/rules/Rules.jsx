import styles from './rules.module.scss';

const Rules = () => {
  return (
    <section className={styles.rules}>
      <h2 className={styles.title}>Company Documents</h2>
      <p className={styles.subtitle}>
        View official policies and guidelines. Each document opens in a new tab.
      </p>

      <div className={styles.cards}>
        <a
          href="/Rules_and_Regulation_2026.pdf"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.card}
        >
          <span className={styles.cardTitle}>Rules & Regulations</span>
          <span className={styles.cardMeta}>PDF Document</span>
        </a>

        <a
          href="/StarTechOne_Full_HR_Policy_Explanatory_Guide.pdf"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.card}
        >
          <span className={styles.cardTitle}>HR Policy Guide</span>
          <span className={styles.cardMeta}>PDF Document</span>
        </a>
      </div>
    </section>
  );
};

export default Rules;
