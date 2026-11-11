import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { assets } from '../../assets';
import styles from './auth.module.scss';
import { useStaffAuth } from '../../context/StaffAuthContext';

const StaffLogin = () => {
  const navigate = useNavigate();
  const { login, authLoading } = useStaffAuth();
  const [searchParams] = useSearchParams();

  // Set by the 401 interceptor in api/axios.js [UI-05]
  useEffect(() => {
    if (searchParams.get('expired')) {
      toast.info('Your session has expired. Please sign in again.');
    }
  }, [searchParams]);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({ email: '', password: '' });

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    login(formData, navigate);
  };

  return (
    <div className={styles.authPage}>
      <div className={styles.authContainer}>
        {/* Left Side: Illustration & Brand */}
        <div className={styles.brandSide}>
          <div className={styles.logo}>
            <img src={assets.logo} alt="Logo" />
          </div>
          <div className={styles.illustration}>
            <img src={assets.staffLogin} alt="Secure Access" />
          </div>
          <div className={styles.brandText}>
            <h2>Streamline your workday.</h2>
            <p>
              Access your payroll, reports, and support tickets in one place.
            </p>
          </div>
        </div>

        {/* Right Side: Form */}
        <div className={styles.formSide}>
          <div className={styles.formWrapper}>
            <div className={styles.header}>
              <h1>Staff Login</h1>
              <p>Welcome back! Please enter your details.</p>
            </div>

            <form onSubmit={handleSubmit}>
              <div className={styles.inputGroup}>
                <label>Email Address</label>
                <input
                  type="email"
                  name="email"
                  placeholder="name@company.com"
                  value={formData.email}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Password</label>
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
                {authLoading ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>

            <div className={styles.footer}>
              <p>
                Are you an administrator?{' '}
                <Link to="/admin/login">Admin Login</Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StaffLogin;
