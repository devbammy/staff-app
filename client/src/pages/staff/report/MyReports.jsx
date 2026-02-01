import { useEffect, useState } from 'react';
import { getMyReports } from '../../../api/staff';
import { toast } from 'sonner';
import Loader from '../../../components/Loader';
import StaffHeader from '../../../components/StaffHeader';
import Create from './Create';
import styles from './report.module.scss';

const MyReports = () => {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateReport, setShowCreateReport] = useState(false);

  const fetchReports = async () => {
    try {
      setLoading(true);
      const { success, data, message } = await getMyReports();
      if (success) setReports(data.reports);
      else toast.error(message || 'Failed to fetch reports');
    } catch (err) {
      toast.error('Error fetching reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, []);

  const handleDownload = (url, title) => {
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', title);
    link.setAttribute('target', '_blank');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className={styles.reportsPage}>
      <StaffHeader title="Reporting Portal" />

      <div className={styles.container}>
        <div className={styles.pageHeader}>
          <div className={styles.titleInfo}>
            <h1>My Submissions</h1>
            <p>Track and manage your submitted departmental reports.</p>
          </div>
          <button
            onClick={() => setShowCreateReport(true)}
            className={styles.primaryBtn}
          >
            <span>+</span> Submit New Report
          </button>
        </div>

        {loading ? (
          <Loader text="Retrieving your documents..." />
        ) : reports.length === 0 ? (
          <div className={styles.emptyCard}>
            <div className={styles.icon}>📁</div>
            <p>
              No reports found. Submitting regular reports helps track your
              progress.
            </p>
            <button onClick={() => setShowCreateReport(true)}>
              Start First Report
            </button>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.customTable}>
              <thead>
                <tr>
                  <th>Document Title</th>
                  <th>Dept.</th>
                  <th>Submission Date</th>
                  <th>Summary</th>
                  <th className={styles.textRight}>Action</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r._id}>
                    <td>
                      <div className={styles.fileName}>
                        <span className={styles.fileIcon}>📄</span>
                        {r.title}
                      </div>
                    </td>
                    <td>
                      <span className={styles.deptTag}>{r.department}</span>
                    </td>
                    <td>
                      {new Date(r.createdAt).toLocaleDateString('en-US', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className={styles.messageCell}>{r.message}</td>
                    <td className={styles.textRight}>
                      <button
                        className={styles.downloadBtn}
                        onClick={() => handleDownload(r.fileUrl, r.title)}
                        title="Download Document"
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreateReport && (
        <Create
          onClose={() => {
            setShowCreateReport(false);
            fetchReports(); // Refresh list after closing
          }}
        />
      )}
    </div>
  );
};

export default MyReports;
