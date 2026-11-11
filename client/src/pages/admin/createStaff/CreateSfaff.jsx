import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import AdminHeader from '../../../components/AdminHeader';
import { registerStaff, getDepartments } from '../../../api/admin';
import styles from './createStaff.module.scss';
import { assets } from '../../../assets';

const CreateStaff = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: '',
    department: '',
    salary: '',
    phone: '',
    gender: '',
  });
  const [loading, setLoading] = useState(false);
  const [departments, setDepartments] = useState([]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await registerStaff(formData);
      // handleResponse never throws; branch on success [UI-01]
      if (!res.success) {
        toast.error(res.message || 'Error registering staff');
        return;
      }
      toast.success(res.message || 'Staff registered successfully');
      setFormData({
        name: '',
        email: '',
        password: '',
        role: '',
        department: '',
        salary: '',
        phone: '',
        gender: '',
      });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error registering staff');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const loadDepartments = async () => {
      // handleResponse never throws; setError didn't exist here [UI-01]
      setLoading(true);
      const res = await getDepartments();
      if (res.success) setDepartments(res.data?.data || []);
      else toast.error(res.message || 'Failed to load departments');
      setLoading(false);
    };

    loadDepartments();
  }, []);

  return (
    <div className={styles.createStaffPage}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.formCard}>
          <div className={styles.formHeader}>
            <div className={styles.iconCircle}>👤</div>
            <div>
              <h2>Onboard New Staff</h2>
              <p>Create a secure account and profile for a new team member.</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className={styles.modernForm}>
            <div className={styles.formGrid}>
              {/* Row 1 */}
              <div className={styles.formGroup}>
                <label>Full Name</label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="John Doe"
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label>Email Address</label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="j.doe@company.com"
                  required
                />
              </div>

              {/* Row 2 */}
              <div className={styles.formGroup}>
                <label>Access Password</label>
                <div className={styles.passwordWrapper}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    <img
                      style={{ width: '20px' }}
                      src={showPassword ? assets.eye_hidden : assets.eye}
                      alt="toggle"
                    />
                  </button>
                </div>
              </div>

              <div className={styles.formGroup}>
                <label>Primary Phone</label>
                <input
                  type="text"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="+234..."
                />
              </div>

              {/* Row 3 */}
              <div className={styles.formGroup}>
                <label>Organizational Role</label>
                <select
                  name="role"
                  value={formData.role}
                  onChange={handleChange}
                  required
                >
                  <option value="">Select role</option>
                  <option value="siwes">SIWES / Intern</option>
                  <option value="staff">Regular Staff</option>
                  <option value="manager">Manager</option>
                </select>
              </div>

              <div className={styles.formGroup}>
                <label>Department</label>
                <select
                  name="department"
                  value={formData.department}
                  onChange={handleChange}
                  required
                >
                  <option value="">Select department</option>

                  {loading && <option>Loading...</option>}

                  {!loading &&
                    departments.map((dept) => (
                      <option key={dept._id} value={dept._id}>
                        {dept.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Row 4 */}
              <div className={styles.formGroup}>
                <label>Monthly Salary (₦)</label>
                <input
                  type="number"
                  name="salary"
                  value={formData.salary}
                  onChange={handleChange}
                  placeholder="0.00"
                />
              </div>

              <div className={styles.formGroup}>
                <label>Gender</label>
                <select
                  name="gender"
                  value={formData.gender}
                  onChange={handleChange}
                >
                  <option value="">Select gender</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
            </div>

            <div className={styles.formActions}>
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={loading}
              >
                {loading ? 'Processing...' : 'Register Staff Member'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default CreateStaff;
