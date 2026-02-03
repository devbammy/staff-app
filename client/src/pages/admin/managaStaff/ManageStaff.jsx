import { useEffect, useState, useMemo, useCallback } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import { getAllStaff, deleteStaff, updateStaff } from '../../../api/admin';
import { toast } from 'sonner';
import styles from './manageStaff.module.scss';
import Loader from '../../../components/Loader';
import EditStaffModal from '../../../components/edit-staff-modal/EditStaffModal';

const ManageStaff = () => {
  // === STATE ===
  const [staffList, setStaffList] = useState([]);
  const [staffCount, setStaffCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editData, setEditData] = useState({ name: '', role: '', email: '' });
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // === FETCH STAFF ===
  const fetchStaff = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getAllStaff();
      // Defensive check for production API structure
      const data = res?.data?.staff || res?.staff || [];
      const count = res?.data?.count ?? data.length;

      setStaffList(data);
      setStaffCount(count);
    } catch (err) {
      console.error('Fetch Error:', err);
      toast.error('Failed to fetch staff records');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  // === DERIVED STATE (The Production Fix) ===
  // useMemo ensures that filtering happens immediately when staffList updates
  const filteredStaff = useMemo(() => {
    let result = staffList;

    // Apply Filter
    if (filterType !== 'all') {
      result = result.filter(
        (s) => s.role?.toLowerCase() === filterType.toLowerCase(),
      );
    }

    // Apply Search
    if (searchTerm.trim()) {
      const value = searchTerm.toLowerCase();
      result = result.filter(
        (s) =>
          s.name?.toLowerCase().includes(value) ||
          s.email?.toLowerCase().includes(value) ||
          s.role?.toLowerCase().includes(value),
      );
    }

    return result;
  }, [staffList, filterType, searchTerm]);

  // Reset page to 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterType]);

  // === PAGINATION LOGIC ===
  const totalPages = Math.ceil(filteredStaff.length / itemsPerPage);
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredStaff.slice(indexOfFirstItem, indexOfLastItem);

  const goToPage = (pageNum) => setCurrentPage(pageNum);

  // === ACTIONS ===
  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this staff member?'))
      return;

    try {
      await deleteStaff(id);
      toast.success('Staff deleted successfully');
      fetchStaff();
    } catch (err) {
      toast.error('Failed to delete staff');
    }
  };

  const handleEdit = (staff) => {
    setEditingId(staff._id);
    setEditData({
      name: staff.name ?? '',
      email: staff.email ?? '',
      role: staff.role ?? '',
    });
  };

  const handleChange = (e) => {
    setEditData({ ...editData, [e.target.name]: e.target.value });
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    try {
      setUpdating(true);
      await updateStaff(editingId, editData);
      toast.success('Staff updated successfully');
      setEditingId(null);
      fetchStaff();
    } catch (err) {
      toast.error('Failed to update staff');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className={styles.manageStaff}>
      <AdminHeader />

      <div className={styles.topBar}>
        <div className={styles.left}>
          <h3>Staff ({filteredStaff.length})</h3>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
          >
            <option value="all">All Staff</option>
            <option value="staff">Staff</option>
            <option value="siwes">SIWES</option>
          </select>
        </div>

        <div className={styles.search}>
          <input
            type="text"
            placeholder="Search by name, email, or role..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className={styles.staffTable}>
        {loading ? (
          <Loader text="Syncing staff database..." />
        ) : filteredStaff.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No staff records found matching your criteria.</p>
          </div>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>S/N</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Exp. Pay</th>
                  <th>Date Joined</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {currentItems.map((staff, index) => (
                  <tr key={staff._id || index}>
                    <td>{indexOfFirstItem + index + 1}</td>
                    <td>{staff.name}</td>
                    <td>{staff.email}</td>
                    <td>
                      <span
                        className={`${styles.roleBadge} ${styles[staff.role?.toLowerCase()]}`}
                      >
                        {staff.role}
                      </span>
                    </td>
                    <td>
                      {(
                        (Number(staff.salary) || 0) -
                        (Number(staff.deductions) || 0)
                      ).toLocaleString()}
                    </td>
                    <td>
                      {staff.createdAt
                        ? new Date(staff.createdAt).toLocaleDateString('en-GB')
                        : '—'}
                    </td>
                    <td>
                      <div className={styles.actionBtns}>
                        <button
                          className={styles.editBtn}
                          onClick={() => handleEdit(staff)}
                        >
                          Edit
                        </button>
                        <button
                          className={styles.deleteBtn}
                          onClick={() => handleDelete(staff._id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {totalPages > 1 && (
              <div className={styles.pagination}>
                <button
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage === 1}
                >
                  Prev
                </button>
                {Array.from({ length: totalPages }, (_, i) => (
                  <button
                    key={i + 1}
                    onClick={() => goToPage(i + 1)}
                    className={currentPage === i + 1 ? styles.active : ''}
                  >
                    {i + 1}
                  </button>
                ))}
                <button
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage === totalPages}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {editingId && (
        <EditStaffModal
          updating={updating}
          editData={editData}
          handleChange={handleChange}
          setEditingId={setEditingId}
          handleUpdate={handleUpdate}
        />
      )}
    </div>
  );
};

export default ManageStaff;
