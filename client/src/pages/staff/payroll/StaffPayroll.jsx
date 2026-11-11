import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import { getMyDeductions, getMyPayRoll } from '../../../api/staff';
import { useStaffAuth } from '../../../context/StaffAuthContext';
import { formatCurrency, formatDate } from '../../../components/formatHelper';
import StaffHeader from '../../../components/StaffHeader';
import Loader from '../../../components/Loader';
import { Eye, EyeSlash } from 'iconsax-reactjs';
import styles from './payroll.module.scss';

const Payroll = () => {
  const { staff } = useStaffAuth();
  const [payrolls, setPayrolls] = useState([]);
  const [monthDeductions, setMonthDeductions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isVisible, setIsVisible] = useState(false);

  const toggleVisibility = () => setIsVisible(!isVisible);
  const maskValue = (value) => (isVisible ? formatCurrency(value) : '••••••');

  useEffect(() => {
    const fetchPayrolls = async () => {
      // handleResponse never throws; branch on success (UI-01)
      const [payRes, dedRes] = await Promise.all([
        getMyPayRoll(),
        getMyDeductions(),
      ]);

      if (payRes.success) setPayrolls(payRes.data.payrolls || []);
      else toast.error(payRes.message || 'Failed to sync financial records');

      // This month's penalties so far, from SalaryHistory [BUG-05]
      if (dedRes.success) setMonthDeductions(dedRes.data.total || 0);

      setLoading(false);
    };
    fetchPayrolls();
  }, [staff?._id]);

  // Estimate for the current month: base salary minus penalties so far
  const netSalary = useMemo(
    () => Math.max(0, (staff?.salary || 0) - monthDeductions),
    [staff?.salary, monthDeductions],
  );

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
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <span>Estimated Net Pay</span>
                <button
                  onClick={toggleVisibility}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                  aria-label={isVisible ? 'Hide salary' : 'Show salary'}
                >
                  {isVisible ? (
                    <EyeSlash size={16} color="#ffffff" />
                  ) : (
                    <Eye size="16" color="#ffffff" />
                  )}
                </button>
              </div>
              <h2>{maskValue(netSalary)}</h2>
            </div>

            <div className={styles.subStats}>
              <div className={styles.miniStat}>
                <label>Base Salary</label>
                <span>{maskValue(staff?.salary || 0)}</span>
              </div>
              <div className={styles.miniStat}>
                <label>Deductions this month</label>
                <span className={styles.negative}>
                  {isVisible
                    ? `-${formatCurrency(monthDeductions)}`
                    : '••••••'}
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
                        {formatCurrency(p.netSalary || 0)}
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
