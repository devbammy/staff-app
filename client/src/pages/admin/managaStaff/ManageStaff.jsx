import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import { getAllStaff, deleteStaff, updateStaff } from '../../../api/admin';
import { toast } from 'sonner';
import styles from './manageStaff.module.scss';
import Loader from '../../../components/Loader';
import EditStaffModal from '../../../components/edit-staff-modal/EditStaffModal';

const ManageStaff = () => {
  const [staffList, setStaffList] = useState([]);
  const [staffCount, setStaffCount] = useState(0);
  const [filteredStaff, setFilteredStaff] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editData, setEditData] = useState({ name: '', role: '', email: '' });
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');

  // pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // === FETCH STAFF ===
  const fetchStaff = async () => {
    setLoading(true);
    try {
      const res = await getAllStaff();
      const data = res?.data.staff || [];

      setStaffList(data);
      setFilteredStaff(data);
      setStaffCount(res?.data?.count);
    } catch (err) {
      console.error(err);
      toast.error('Failed to fetch staff');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  // === COMBINED FILTER + SEARCH ===
  useEffect(() => {
    let filtered = staffList;

    // filter by staff type
    if (filterType !== 'all') {
      filtered = filtered.filter(
        (staff) => staff.role?.toLowerCase() === filterType.toLowerCase(),
      );
    }

    // apply search
    if (searchTerm.trim()) {
      const value = searchTerm.toLowerCase();
      filtered = filtered.filter(
        (staff) =>
          staff.name?.toLowerCase().includes(value) ||
          staff.email?.toLowerCase().includes(value) ||
          staff.role?.toLowerCase().includes(value),
      );
    }

    setFilteredStaff(filtered);
    setCurrentPage(1); // reset pagination when filtering/searching
  }, [searchTerm, filterType, staffList]);

  // === PAGINATION LOGIC ===
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredStaff.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(filteredStaff.length / itemsPerPage);

  const goToPage = (pageNum) => setCurrentPage(pageNum);

  // === DELETE STAFF ===
  const handleDelete = async (id) => {
    if (typeof window !== 'undefined') {
      if (!window.confirm('Are you sure...')) return;
    }

    try {
      await deleteStaff(id);
      toast.success('Staff deleted successfully');
      fetchStaff();
    } catch (err) {
      console.error(err);
      toast.error('Failed to delete staff');
    }
  };

  // === OPEN EDIT FORM ===
  const handleEdit = (staff) => {
    setEditingId(staff._id);
    setEditData({
      name: staff.name ?? '',
      email: staff.email ?? '',
      role: staff.role ?? '',
    });
  };

  // === HANDLE INPUTS ===
  const handleChange = (e) => {
    setEditData({ ...editData, [e.target.name]: e.target.value });
  };

  // === SUBMIT EDIT ===
  const handleUpdate = async (e) => {
    e.preventDefault();
    try {
      setUpdating(true);
      await updateStaff(editingId, editData);
      toast.success('Staff updated successfully');
      setEditingId(null);
      fetchStaff();
    } catch (err) {
      console.error(err);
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
          <h3>Staff ({staffCount})</h3>
          <select
            name="filterStaff"
            id="filterStaff"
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
            placeholder="Search staff..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* === STAFF TABLE === */}
      <div className={styles.staffTable}>
        {loading ? (
          <Loader text="Loading staff records..." />
        ) : filteredStaff.length === 0 ? (
          <p>No staff records found.</p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>S/N</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Epx. Pay</th>
                  <th>Date Joined</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {currentItems &&
                  currentItems?.map((staff, index) => (
                    <tr key={staff._id ?? staff.email}>
                      <td>{indexOfFirstItem + index + 1}</td>
                      <td>{staff.name}</td>
                      <td>{staff.email}</td>
                      <td>{staff.role}</td>
                      <td>
                        {(Number(staff.salary) || 0) -
                          (Number(staff.deductions) || 0)}
                      </td>

                      <td>
                        {staff.createdAt
                          ? new Date(staff.createdAt).toLocaleDateString(
                              'en-GB',
                            )
                          : '—'}
                      </td>

                      <td>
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
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>

            {/* === PAGINATION === */}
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

      {/* === EDIT MODAL === */}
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
