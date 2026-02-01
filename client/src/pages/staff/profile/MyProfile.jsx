import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { updateStaffProfile } from '../../../api/staff';
import StaffHeader from '../../../components/StaffHeader';
import styles from './profile.module.scss';

const MyProfile = () => {
  const { staff, refreshStaffData } = useStaffAuth();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);

  const [profile, setProfile] = useState({
    gender: 'Male',
    documents: [
      { name: 'Employment Letter.pdf', url: '#' },
      { name: 'ID Card.png', url: '#' },
    ],
  });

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

    try {
      setLoading(true);
      const res = await updateStaffProfile(formData);

      if (res?.success) {
        toast.success('Profile updated successfully');
        setProfile((prev) => ({ ...prev, ...formData }));
        setEditing(false);

        // Optional: refresh global context data
        if (refreshStaffData) refreshStaffData();
      } else {
        toast.error(res?.message || 'Failed to update profile');
      }
    } catch (error) {
      console.error('Error updating profile:', error);
      toast.error('Request failed. Please try again.');
    } finally {
      setLoading(false);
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
                value={profile.portfolio || 'Frontend Developer'}
                disabled
              />
            </div>
            <div className={styles.formGroup}>
              <label>Department</label>
              <input
                type="text"
                value={profile.department || 'Product'}
                disabled
              />
            </div>
          </div>

          <div className={styles.formGrid}>
            <div className={styles.formGroup}>
              <label>Salary</label>
              <input type="text" value={profile.salary || '₦0'} disabled />
            </div>
            <div className={styles.formGroup}>
              <label>Gender</label>
              <input type="text" value={profile.gender || 'Male'} disabled />
            </div>
          </div>

          <div className={styles.documents}>
            <h3>Documents</h3>
            <ul>
              {profile.documents?.map((doc, i) => (
                <li key={i}>
                  <a href={doc.url} target="_blank" rel="noopener noreferrer">
                    {doc.name}
                  </a>
                </li>
              ))}
            </ul>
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
