import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { assets } from '../../assets';
import styles from './auth.module.scss';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAdminAuth } from '../../context/AdminAuthContext';

const AdminLogin = () => {
  const navigate = useNavigate();
  const { login, authLoading } = useAdminAuth();
  const [searchParams] = useSearchParams();

  // Set by the 401 interceptor in api/axios.js [UI-05]
  useEffect(() => {
    if (searchParams.get('expired')) {
      toast.info('Your session has expired. Please sign in again.');
    }
  }, [searchParams]);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });

  const handleChange = (e) => {
    setFormData((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    login(formData, navigate);
  };

  return (
    <div className={styles.authPage}>
      <div className={`${styles.authContainer} ${styles.adminVariant}`}>
        {/* Left Side: Admin Brand Identity */}
        <div className={styles.brandSide}>
          <div className={styles.logo}>
            <img src={assets.logo} alt="Logo" />
          </div>
          <div className={styles.illustration}>
            {/* You can use a different 'admin' specific icon here if available */}
            <img
              src={assets.staffLogin}
              alt="Admin Secure Portal"
              style={{ filter: 'hue-rotate(45deg)' }}
            />
          </div>
          <div className={styles.brandText}>
            <h2>Administrative Console</h2>
            <p>
              System-wide management, payroll approvals, and staff oversight.
            </p>
          </div>
        </div>

        {/* Right Side: Form */}
        <div className={styles.formSide}>
          <div className={styles.formWrapper}>
            <div className={styles.header}>
              <span className={styles.adminBadge}>Admin Access</span>
              <h1>Welcome Back</h1>
              <p>Enter your administrative credentials to continue.</p>
            </div>

            <form onSubmit={handleSubmit}>
              <div className={styles.inputGroup}>
                <label>Administrator Email</label>
                <input
                  type="email"
                  name="email"
                  placeholder="admin@system.com"
                  value={formData.email}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Security Key</label>
                <div className={styles.passwordWrapper}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    placeholder="••••••••"
                    value={formData.password}
                    onChange={handleChange}
                    required
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    <img
                      src={showPassword ? assets.eye_hidden : assets.eye}
                      alt="toggle"
                    />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className={styles.submitBtn}
                disabled={authLoading}
              >
                {authLoading ? 'Verifying...' : 'Authorize Login'}
              </button>
            </form>

            <div className={styles.footer}>
              <p>
                Looking for the employee portal?{' '}
                <Link to="/staff/login">Staff Login</Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;
