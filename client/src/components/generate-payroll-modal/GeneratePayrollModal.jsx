import styles from './generatePayrollModal.module.scss';

const GeneratePayrollModal = ({
  generating,
  handleGeneratePayroll,
  newPayroll,
  setNewPayroll,
  staffList,
  setShowModal,
}) => {
  return (
    <div className={styles.modalOverlay} onClick={() => setShowModal(false)}>
      <div className={styles.payrollModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3>Generate Payroll</h3>
          <p>
            Select an employee and the specific month to calculate and generate
            their salary record.
          </p>
        </div>

        <form onSubmit={handleGeneratePayroll} className={styles.modalForm}>
          <div className={styles.formGroup}>
            <label htmlFor="staffSelect">Target Employee</label>
            <select
              id="staffSelect"
              value={newPayroll.staffId}
              onChange={(e) =>
                setNewPayroll({ ...newPayroll, staffId: e.target.value })
              }
              required
            >
              <option value="">Choose an employee...</option>
              {staffList?.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} — {s.department?.name}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="monthInput">Payroll Period (Month)</label>
            <input
              id="monthInput"
              type="month"
              value={newPayroll.month}
              onChange={(e) =>
                setNewPayroll({ ...newPayroll, month: e.target.value })
              }
              required
            />
          </div>

          <div className={styles.modalActions}>
            <button type="submit" className={styles.submitBtn}>
              {generating ? 'Generating...' : 'Create Payroll Record'}
            </button>
            <button
              type="button"
              className={styles.cancelLink}
              onClick={() => setShowModal(false)}
            >
              Go Back
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default GeneratePayrollModal;
