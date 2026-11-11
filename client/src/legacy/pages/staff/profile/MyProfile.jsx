import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { updateStaffProfile } from '../../../api/staff';
import StaffHeader from '../../../components/StaffHeader';
import styles from './profile.module.scss';

const MyProfile = () => {
  const { staff } = useStaffAuth();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);

  // Real profile data only; no placeholder values [UI-07]
  const [profile, setProfile] = useState({});

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
  });

  useEffect(() => {
    if (staff) {
      setProfile((prev) => ({
        ...prev,
        ...staff,
      }));

      setFormData({
        name: staff.name || '',
        email: staff.email || '',
        phone: staff.phone || '',
      });
    }
  }, [staff]);

  const handleEdit = () => setEditing(true);

  const handleCancel = () => {
    setEditing(false);
    setFormData({
      name: profile.name || '',
      email: profile.email || '',
      phone: profile.phone || '',
    });
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  // ✅ Save to backend
  const handleSave = async (e) => {
    e.preventDefault();
    if (!staff?._id) {
      toast.error('Staff ID not found');
      return;
    }

    setLoading(true);
    // Only fields the API accepts; email is admin-managed [UI-07]
    const res = await updateStaffProfile({
      name: formData.name,
      phone: formData.phone,
    });
    setLoading(false);

    if (res?.success) {
      toast.success('Profile updated successfully');
      setProfile((prev) => ({ ...prev, ...formData }));
      setEditing(false);
    } else {
      toast.error(res?.message || 'Failed to update profile');
    }
  };

  return (
    <div className={styles.myProfile}>
      <StaffHeader />

      <div className={styles.profileContainer}>
        <h2>My Profile</h2>

        <form className={styles.profileForm} onSubmit={handleSave}>
          <div className={styles.formGroup}>
            <label>Full Name</label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              disabled={!editing}
            />
          </div>

          <div className={styles.formGroup}>
            <label>Email</label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              disabled
            />
          </div>

          <div className={styles.formGroup}>
            <label>Phone Number</label>
            <input
              type="text"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              disabled={!editing}
            />
          </div>

          <div className={styles.formGrid}>
            <div className={styles.formGroup}>
              <label>Role</label>
              <input
                type="text"
                value={profile.role || '—'}
                disabled
              />
            </div>
            <div className={styles.formGroup}>
              <label>Department</label>
              <input
                type="text"
                value={profile.department?.name || 'Not assigned'}
                disabled
              />
            </div>
          </div>

          <div className={styles.formGrid}>
            <div className={styles.formGroup}>
              <label>Salary</label>
              <input
                type="text"
                value={`₦${(profile.salary || 0).toLocaleString()}`}
                disabled
              />
            </div>
            <div className={styles.formGroup}>
              <label>Gender</label>
              <input type="text" value={profile.gender || '—'} disabled />
            </div>
          </div>

          <div className={styles.documents}>
            <h3>Documents</h3>
            {profile.documents?.length ? (
              <ul>
                {profile.documents.map((url, i) => (
                  <li key={url}>
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      Document {i + 1}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No documents on file. HR will upload them here.</p>
            )}
          </div>

          <div className={styles.btnGroup}>
            {!editing && (
              <button
                type="button"
                className={styles.editBtn}
                onClick={handleEdit}
              >
                Edit Profile
              </button>
            )}

            {editing && (
              <>
                <button
                  type="submit"
                  className={styles.saveBtn}
                  disabled={loading}
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  className={styles.cancelBtn}
                  onClick={handleCancel}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

export default MyProfile;
