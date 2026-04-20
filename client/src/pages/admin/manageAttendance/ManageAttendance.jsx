import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import {
  exportAllAttendance,
  getAllAttendances,
  getAllStaff,
} from '../../../api/admin';
import { toast } from 'sonner';
import { formatTime } from '../../../components/formatHelper';
import Loader from '../../../components/Loader';
import styles from './manageAttendance.module.scss';
import AttendanceFilter from '../../../components/attendance-filter/AttendanceFilter';

const ManageAttendance = () => {
  const [staffList, setStaffList] = useState([]);
  const [attendanceList, setAttendanceList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [filters, setFilters] = useState({
    staffId: '',
    month: '',
    year: '',
    status: '',
    date: '',
  });

  // pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const recordsPerPage = 10;

  const totalPages = Math.ceil(attendanceList.length / recordsPerPage);
  const startIndex = (currentPage - 1) * recordsPerPage;
  const paginatedRecords = attendanceList.slice(
    startIndex,
    startIndex + recordsPerPage,
  );

  // === HANDLE FILTER INPUT ===
  const handleChange = (e) => {
    setFilters({ ...filters, [e.target.name]: e.target.value });
  };

  // === FETCH STAFF ===
  const fetchStaff = async () => {
    try {
      const res = await getAllStaff();
      setStaffList(res?.data.staff || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to fetch staff');
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  // === FETCH ATTENDANCE ===
  const fetchAttendance = async () => {
    try {
      setLoading(true);
      const { data, success, message } = await getAllAttendances(filters);
      if (success) {
        setAttendanceList(data?.attendances || []);
        setHasSearched(true);
        setCurrentPage(1); // reset to first page after each search
      } else {
        toast.error(message || 'Failed to fetch records');
      }
    } catch (error) {
      console.error('Failed to fetch attendance:', error);
      toast.error('Error fetching attendance');
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = async () => {
    try {
      setExporting(true);
      const response = await exportAllAttendance(filters);

      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `attendance-export.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      toast.success('Attendance exported successfully');
    } catch (error) {
      console.error('Export failed:', error);
      toast.error('Failed to export attendance');
    } finally {
      setExporting(false);
    }
  };

  // === PAGINATION BUTTONS ===
  // === PAGINATION LOGIC ===
  const renderPagination = () => {
    if (totalPages <= 1) return null;

    const getPageNumbers = () => {
      const pageNumbers = [];
      const threshold = 2; // How many pages to show around the current page

      for (let i = 1; i <= totalPages; i++) {
        // Always show first and last pages
        // Show pages within the 'threshold' range of the current page
        if (
          i === 1 ||
          i === totalPages ||
          (i >= currentPage - threshold && i <= currentPage + threshold)
        ) {
          pageNumbers.push(i);
        } else if (
          i === currentPage - threshold - 1 ||
          i === currentPage + threshold + 1
        ) {
          // Add ellipsis placeholder
          pageNumbers.push('...');
        }
      }
      // Remove duplicate ellipses if any
      return [...new Set(pageNumbers)];
    };

    const pages = getPageNumbers();

    return (
      <div className={styles.pagination}>
        <button
          onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
          disabled={currentPage === 1}
        >
          Prev
        </button>

        {pages.map((page, index) => (
          <button
            key={index}
            onClick={() => typeof page === 'number' && setCurrentPage(page)}
            className={currentPage === page ? styles.activePage : ''}
            style={{ cursor: page === '...' ? 'default' : 'pointer' }}
            disabled={page === '...'}
          >
            {page}
          </button>
        ))}

        <button
          onClick={() =>
            setCurrentPage((prev) => Math.min(prev + 1, totalPages))
          }
          disabled={currentPage === totalPages}
        >
          Next
        </button>
      </div>
    );
  };

  return (
    <div className={styles.attendance}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.intro}>
          <div className={styles.top}>
            <h2>Attendance Records</h2>

            <div className={styles.exportSection}>
              <button
                className="btn"
                onClick={exportCsv}
                disabled={exporting || attendanceList.length === 0}
              >
                {exporting ? 'Exporting...' : 'Export All Filtered Records'}
              </button>
            </div>
          </div>

          {staffList && (
            <AttendanceFilter
              staffList={staffList}
              filters={filters}
              handleChange={handleChange}
              fetchAttendance={fetchAttendance}
            />
          )}
        </div>

        {hasSearched && (
          <>
            {loading ? (
              <Loader text="Loading attendance records..." />
            ) : paginatedRecords.length === 0 ? (
              <p>No attendance found for this filter.</p>
            ) : (
              <>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Staff</th>
                      <th>Date</th>
                      <th>Time In</th>
                      <th>Time Out</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedRecords?.map((a, index) => (
                      <tr key={a._id}>
                        <td>{startIndex + index + 1}</td>
                        <td>{a.staff?.name || 'N/A'}</td>
                        <td>
                          {a.date ? new Date(a.date).toLocaleDateString() : '—'}
                        </td>
                        <td>{formatTime(a.clockInTime) || '—'}</td>
                        <td>{formatTime(a.clockOutTime) || '—'}</td>
                        <td>
                          <span
                            className={`${styles.status} ${styles[a.status]}`}
                          >
                            {a.status}
                          </span>
                        </td>
                        <td className={styles.actions}>
                          <button
                            className="btn"
                            onClick={() => exportCsv(a.staff._id)}
                            disabled={exporting}
                          >
                            {exporting ? 'Exporting...' : 'Export CSV'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {renderPagination()}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ManageAttendance;
