import { formatDate } from '../formatHelper';
import styles from './viewPayroll.module.scss';

const ViewPayrollModal = ({
  selectedPayroll,
  handleMarkPaid,
  setSelectedPayroll,
}) => {
  return (
    <div
      className={styles.modalOverlay}
      onClick={() => setSelectedPayroll(null)}
    >
      <div className={styles.payslipModal} onClick={(e) => e.stopPropagation()}>
        {/* Top Section: Branding & Status */}
        <div className={styles.payslipHeader}>
          <div>
            <span className={styles.receiptLabel}>Payroll Receipt</span>
            <h3>{selectedPayroll.month}</h3>
          </div>
          <span
            className={`${styles.statusBadge} ${
              styles[selectedPayroll.status?.toLowerCase()]
            }`}
          >
            {selectedPayroll.status}
          </span>
        </div>

        {/* Employee Info Card */}
        <div className={styles.employeeBrief}>
          <div className={styles.avatar}>
            {selectedPayroll.staff?.name?.charAt(0)}
          </div>
          <div className={styles.details}>
            <h4>{selectedPayroll.staff?.name}</h4>
            <p>
              {selectedPayroll.staff?.email} •{' '}
              {selectedPayroll.staff?.department?.name}
            </p>
          </div>
        </div>

        {/* Financial Breakdown Section */}
        <div className={styles.financialSection}>
          <div className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <label>Base Salary</label>
              <p>₦{(selectedPayroll.baseSalary || 0).toLocaleString()}</p>
            </div>
            <div className={styles.metaItem}>
              <label>Deductions</label>
              <p>-₦{(selectedPayroll.totalDeductions || 0).toLocaleString()}</p>
            </div>
          </div>
          {selectedPayroll.deductionBreakdown?.length > 0 && (
            <ul className={styles.breakdown}>
              {selectedPayroll.deductionBreakdown.map((d, i) => (
                <li key={i}>
                  {new Date(d.date).toISOString().slice(0, 10)} · {d.reason} · -₦
                  {(d.amount || 0).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
          <div className={styles.divider}></div>
          <div className={styles.amountRow}>
            <span>Net Salary Payable</span>
            <span className={styles.amount}>
              ₦{selectedPayroll.netSalary?.toLocaleString()}
            </span>
          </div>
          <div className={styles.divider}></div>
          <div className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <label>Pay Period</label>
              <p>{selectedPayroll.month}</p>
            </div>
            <div className={styles.metaItem}>
              <label>Payment Date</label>
              <p>
                {selectedPayroll.paidAt
                  ? formatDate(selectedPayroll.paidAt)
                  : 'Awaiting Payment'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div className={styles.modalFooter}>
          {selectedPayroll.status !== 'paid' && (
            <button
              className={styles.payNowBtn}
              onClick={() => handleMarkPaid(selectedPayroll._id)}
            >
              Confirm & Mark as Paid
            </button>
          )}
          <button
            className={styles.closeFullBtn}
            onClick={() => setSelectedPayroll(null)}
          >
            {selectedPayroll.status === 'paid' ? 'Close Record' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ViewPayrollModal;
