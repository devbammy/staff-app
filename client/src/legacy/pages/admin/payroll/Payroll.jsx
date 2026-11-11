import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AdminHeader from "../../../components/AdminHeader";
import { toast } from "sonner";
import {
  getAllPayrolls,
  generatePayroll,
  markSalaryPaid,
  getAllStaff,
} from "../../../api/admin";
import { formatDate } from "../../../components/formatHelper";

import styles from "./payroll.module.scss";
import Loader from "../../../components/Loader";
import GeneratePayrollModal from "../../../components/generate-payroll-modal/GeneratePayrollModal";
import ViewPayrollModal from "../../../components/view-payroll/ViewPayrollModal";

const Payroll = () => {
  const nav = useNavigate();
  const [payrolls, setPayrolls] = useState([]);
  const [payrollsCount, setPayrollsCount] = useState(0);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [selectedPayroll, setSelectedPayroll] = useState(null);
  const [newPayroll, setNewPayroll] = useState({ staffId: "", month: "" });

  const fetchPayrolls = async () => {
    // handleResponse never throws; branch on success [UI-01]
    const res = await getAllPayrolls();
    if (res.success) {
      setPayrolls(res?.data?.payrolls ?? []);
      setPayrollsCount(res?.data?.count ?? 0);
    } else {
      toast.error(res.message || "Error fetching payrolls");
    }
    setLoading(false);
  };

  const fetchStaff = async () => {
    const res = await getAllStaff();
    if (res.success) setStaffList(res.data.staff);
    else toast.error(res.message || "Failed to load staff list");
  };

  useEffect(() => {
    fetchPayrolls();
    fetchStaff();
  }, []);

  const handleGeneratePayroll = async (e) => {
    e.preventDefault();
    if (!newPayroll.staffId || !newPayroll.month)
      return toast.error("Required fields missing");
    setGenerating(true);
    const res = await generatePayroll(newPayroll.staffId, newPayroll.month);
    setGenerating(false);

    // e.g. "Payroll already exists for this month" used to fail silently
    if (!res.success) {
      toast.error(res.message || "Error generating payroll");
      return;
    }
    toast.success(res.message || "Payroll generated");
    await fetchPayrolls();
    setShowModal(false);
    setNewPayroll({ staffId: "", month: "" });
  };

  const handleMarkPaid = async (id) => {
    if (typeof window !== "undefined") {
      if (!window.confirm("Mark this salary as paid?")) return;
    }

    const res = await markSalaryPaid(id);
    if (!res.success) {
      toast.error(res.message || "Failed to update payment status");
      return;
    }
    toast.success("Salary updated to Paid");
    fetchPayrolls();
  };

  const pendingPayments =
    payrolls?.filter((p) => p.status !== "paid").length ?? 0;

  if (loading) return <Loader text="Synchronizing financial records..." />;

  return (
    <div className={styles.payrollPage}>
      <AdminHeader />

      <div className={styles.content}>
        <div className={styles.pageHeader}>
          <div className={styles.titleInfo}>
            <span className={styles.badge}>Finance & Payroll</span>
            <h2>Payroll Management ({payrollsCount})</h2>
            <p>
              You have <strong>{pendingPayments}</strong> payments awaiting
              processing.
            </p>
          </div>
          <div className={styles.headerActions}>
            <button
              className={styles.historyBtn}
              onClick={() => nav("/admin/salary-history")}
            >
              History
            </button>
            <button
              className={styles.generateBtn}
              onClick={() => setShowModal(true)}
            >
              + Generate Payroll
            </button>
          </div>
        </div>

        {payrolls?.length === 0 ? (
          <div className={styles.emptyCard}>
            <p>No payroll records found for the current period.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.modernTable}>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Period</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Payment Date</th>
                  <th className={styles.alignRight}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {payrolls.map((pay) => (
                  <tr key={pay._id ?? `${pay.staff?._id}-${pay.month}`}>
                    <td>
                      <div className={styles.staffCell}>
                        <div className={styles.avatar}>
                          {pay.staff?.name?.charAt(0)}
                        </div>
                        <div>
                          <p className={styles.name}>
                            {pay.staff?.name || "—"}
                          </p>
                          <p className={styles.dept}>
                            {pay.staff?.department?.name || "—"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={styles.monthText}>{pay.month}</span>
                    </td>
                    <td className={styles.amountText}>
                      ₦{pay.netSalary?.toLocaleString()}
                    </td>
                    <td>
                      <span
                        className={`${styles.statusBadge} ${
                          styles[pay.status?.toLowerCase()]
                        }`}
                      >
                        {pay.status}
                      </span>
                    </td>
                    <td>
                      <span className={styles.dateText}>
                        {pay.paidAt ? formatDate(pay.paidAt) : "Pending"}
                      </span>
                    </td>
                    <td className={styles.alignRight}>
                      <div className={styles.actionGroup}>
                        <button
                          className={styles.viewBtn}
                          onClick={() => setSelectedPayroll(pay)}
                        >
                          View
                        </button>
                        {pay.status !== "paid" && (
                          <button
                            className={styles.payBtn}
                            onClick={() => handleMarkPaid(pay._id)}
                          >
                            Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <GeneratePayrollModal
          generating={generating}
          handleGeneratePayroll={handleGeneratePayroll}
          newPayroll={newPayroll}
          setNewPayroll={setNewPayroll}
          staffList={staffList ?? []}
          setShowModal={setShowModal}
        />
      )}

      {selectedPayroll && (
        <ViewPayrollModal
          selectedPayroll={selectedPayroll}
          handleMarkPaid={handleMarkPaid}
          setSelectedPayroll={setSelectedPayroll}
        />
      )}
    </div>
  );
};

export default Payroll;
