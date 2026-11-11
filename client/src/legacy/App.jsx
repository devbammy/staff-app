import { Link } from 'react-router-dom';
import { assets } from './assets';
import styles from './app.module.scss';
import { useState } from 'react';

const App = () => {
  const [isOpen, setIsOpen] = useState(false);

  const videoSrc =
    'https://www.youtube.com/embed/aYC5FkWAyrk?si=GldrSOJItVHfUmCq';

  return (
    <div className={styles.landingPage}>
      {/* Background Glows for Modern Feel */}
      <div className={styles.glow} />

      {isOpen && (
        <div className={styles.modalOverlay} onClick={() => setIsOpen(false)}>
          <div
            className={styles.modalContent}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className={styles.closeBtn}
              onClick={() => setIsOpen(false)}
            >
              &times;
            </button>
            <div className={styles.videoWrapper}>
              <iframe
                src={videoSrc}
                title="YouTube video player"
                frameBorder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              ></iframe>
            </div>
          </div>
        </div>
      )}

      <header className={styles.navbar}>
        <div className={styles.logo}>
          <img src={assets.logo} alt="Company Logo" />
        </div>

        <nav className={styles.navActions}>
          <Link to="/staff/login" className={styles.textLink}>
            Staff Portal
          </Link>
          <Link to="/admin/login" className={styles.primaryBtn}>
            Admin Access
          </Link>
        </nav>
      </header>

      <main className={styles.heroSection}>
        <div className={styles.heroContent}>
          <span className={styles.badge}>New: Automated Payroll v2.0</span>
          <h1>
            Empower Your <span>Workforce</span>, <br />
            Simplify <span>Management</span>
          </h1>
          <p>
            The all-in-one workspace for modern teams. Streamline reports, track
            tickets, and manage payroll in one secure environment.
          </p>

          <div className={styles.ctaGroup}>
            <Link to="/staff/login" className={styles.mainCta}>
              Get Started
            </Link>
            <button
              className={styles.secondaryCta}
              onClick={() => setIsOpen(true)}
            >
              View Demo
            </button>
          </div>

          <div className={styles.trustLeads}>
            <div className={styles.avatars}>
              <img src={assets.dayo} alt="User" />
              <img src={assets.cto} alt="User" />
              <img src={assets.coo} alt="User" />
            </div>
            <p>
              Joined by over <strong>500+</strong> regional managers
            </p>
          </div>
        </div>

        <div className={styles.dashboardPreview}>
          <div className={styles.windowHeader}>
            <div className={styles.dots}>
              <span />
              <span />
              <span />
            </div>
          </div>
          {/* This is where your dashboard screenshot goes */}
          <img
            src={assets.dashboard}
            alt="Dashboard Preview"
            className={styles.screenshot}
          />
        </div>
      </main>
    </div>
  );
};

export default App;
