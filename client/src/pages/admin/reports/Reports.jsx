import { useEffect, useState } from 'react';
import { getAllReports } from '../../../api/admin';
import { toast } from 'sonner';
import Loader from '../../../components/Loader';
import AdminHeader from '../../../components/AdminHeader';
import styles from './reports.module.scss';

const Reports = () => {
  const [reports, setReports] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    staff: '',
    department: '',
    date: '',
  });

  const fetchReports = async () => {
    try {
      setLoading(true);
      const { success, data, message } = await getAllReports();
      if (success) {
        setReports(data.reports);
        setFiltered(data.reports);
      } else toast.error(message || 'Failed to fetch reports');
    } catch (err) {
      toast.error('Error fetching reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, []);

  useEffect(() => {
    let filteredData = [...reports];
    if (filters.staff) {
      filteredData = filteredData.filter((r) =>
        r.createdBy?.name?.toLowerCase().includes(filters.staff.toLowerCase())
      );
    }
    if (filters.department) {
      filteredData = filteredData.filter((r) =>
        r.department?.toLowerCase().includes(filters.department.toLowerCase())
      );
    }
    if (filters.date) {
      filteredData = filteredData.filter(
        (r) =>
          new Date(r.createdAt).toDateString() ===
          new Date(filters.date).toDateString()
      );
    }
    setFiltered(filteredData);
  }, [filters, reports]);

  const handleDownload = (url, title) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.download = title || 'report';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) return <Loader text="Securing report database..." />;

  return (
    <div className={styles.reportsPage}>
      <AdminHeader />

      <div className={styles.container}>
        <div className={styles.header}>
          <div className={styles.titleArea}>
            <h2>Staff Reports</h2>
            <p>Archive of all employee submissions and departmental files.</p>
          </div>
          <div className={styles.statsCount}>
            <span>{filtered.length}</span> Reports Found
          </div>
        </div>

        {/* Modern Filter Section */}
        <div className={styles.filterSection}>
          <div className={styles.inputBox}>
            <label>Staff Name</label>
            <input
              type="text"
              placeholder="e.g. John Doe"
              value={filters.staff}
              onChange={(e) =>
                setFilters({ ...filters, staff: e.target.value })
              }
            />
          </div>

          <div className={styles.inputBox}>
            <label>Department</label>
            <input
              type="text"
              placeholder="e.g. Marketing"
              value={filters.department}
              onChange={(e) =>
                setFilters({ ...filters, department: e.target.value })
              }
            />
          </div>

          <div className={styles.inputBox}>
            <label>Submission Date</label>
            <input
              type="date"
              value={filters.date}
              onChange={(e) => setFilters({ ...filters, date: e.target.value })}
            />
          </div>

          <button
            className={styles.clearBtn}
            onClick={() => setFilters({ staff: '', department: '', date: '' })}
          >
            Reset Filters
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className={styles.emptyCard}>
            <p>No reports match your current search criteria.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.modernTable}>
              <thead>
                <tr>
                  <th>Report Title</th>
                  <th>Department</th>
                  <th>Submitted By</th>
                  <th>Date</th>
                  <th className={styles.alignRight}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r._id}>
                    <td>
                      <div className={styles.titleCell}>
                        <div className={styles.fileIcon}>📄</div>
                        <span className={styles.reportTitle}>{r.title}</span>
                      </div>
                    </td>
                    <td>
                      <span className={styles.deptBadge}>{r.department}</span>
                    </td>
                    <td>
                      <div className={styles.staffName}>
                        {r.createdBy?.name}
                      </div>
                    </td>
                    <td>
                      {new Date(r.createdAt).toLocaleDateString(undefined, {
                        dateStyle: 'medium',
                      })}
                    </td>
                    <td className={styles.alignRight}>
                      {r.fileUrl ? (
                        <button
                          className={styles.downloadBtn}
                          onClick={() => handleDownload(r.fileUrl, r.title)}
                        >
                          Download
                        </button>
                      ) : (
                        <span className={styles.noFile}>N/A</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default Reports;
