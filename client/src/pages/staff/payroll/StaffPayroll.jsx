import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import { getMyPayRoll } from '../../../api/staff';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { formatCurrency, formatDate } from '../../../components/formatHelper';
import StaffHeader from '../../../components/StaffHeader';
import Loader from '../../../components/Loader';
import styles from './payroll.module.scss';

const Payroll = () => {
  const { staff } = useStaffAuth();
  const [payrolls, setPayrolls] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchPayrolls = async () => {
      try {
        const res = await getMyPayRoll(staff._id);
        if (res.success) {
          setPayrolls(res.data.payrolls || []);
        }
      } catch (error) {
        toast.error('Failed to sync financial records');
      } finally {
        setLoading(false);
      }
    };
    fetchPayrolls();
  }, [staff._id]);

  // Calculate high-level financial summary
  const netSalary = useMemo(() => staff.salary - staff.deductions, [staff]);

  if (loading) return <Loader text="Securing financial data..." />;

  return (
    <div className={styles.payrollPage}>
      <StaffHeader title="Payroll & Earnings" />

      <div className={styles.container}>
        <header className={styles.pageHeader}>
          <div className={styles.titleArea}>
            <h1>Payroll History</h1>
            <p>View and track your monthly earnings and disbursements.</p>
          </div>

          <div className={styles.highlightCard}>
            <div className={styles.mainStat}>
              <span>Estimated Net Pay</span>
              <h2>{formatCurrency(netSalary)}</h2>
            </div>
            <div className={styles.subStats}>
              <div className={styles.miniStat}>
                <label>Base Salary</label>
                <span>{formatCurrency(staff.salary)}</span>
              </div>
              <div className={styles.miniStat}>
                <label>Deductions</label>
                <span className={styles.negative}>
                  -{formatCurrency(staff.deductions)}
                </span>
              </div>
            </div>
          </div>
        </header>

        <div className={styles.tableCard}>
          <div className={styles.cardHeader}>
            <h3>Disbursement Logs</h3>
          </div>

          <div className={styles.tableWrapper}>
            <table className={styles.customTable}>
              <thead>
                <tr>
                  <th>Pay Period</th>
                  <th>Amount Paid</th>
                  <th>Status</th>
                  <th>Payment Date</th>
                </tr>
              </thead>
              <tbody>
                {payrolls.length > 0 ? (
                  payrolls.map((p) => (
                    <tr key={p._id}>
                      <td className={styles.monthCell}>{p.month}</td>
                      <td className={styles.amountCell}>
                        {formatCurrency(p.salary || 0)}
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            styles[p.status.toLowerCase()]
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className={styles.dateCell}>
                        {p.paidAt ? formatDate(p.paidAt) : '---'}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="4" className={styles.noData}>
                      No payment records found for your account.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Payroll;
