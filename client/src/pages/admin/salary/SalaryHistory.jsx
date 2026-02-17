import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getAllStaff, getSalaryHistory } from "../../../api/admin";
import styles from "./salaryhistory.module.scss";
import AdminHeader from "../../../components/AdminHeader";
import Loader from "../../../components/Loader";

const SalaryHistory = () => {
  const [staffList, setStaffList] = useState([]);
  const [records, setRecords] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    staff: "",
    reason: "",
    startDate: "",
    endDate: "",
  });

  const fetchStaff = async () => {
    try {
      const res = await getAllStaff();
      const data = res?.data.staff || [];
      setStaffList(data);
    } catch (err) {
      console.error(err);
      toast.error("Failed to fetch staff");
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const res = await getSalaryHistory(); // fetch all records

        setRecords(res?.data?.records || []);
        setFiltered(res?.data?.records || []);
      } catch (err) {
        toast.error("Error loading salary records");
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const handleFilter = () => {
    const { staff, reason, startDate, endDate } = filters;

    const filterStart = startDate ? new Date(startDate) : null;
    const filterEnd = endDate ? new Date(endDate) : null;

    const data = records.filter((r) => {
      if (staff && !r.staff?.name?.toLowerCase().includes(staff.toLowerCase()))
        return false;
      if (reason && r.reason !== reason) return false;

      const recordDate = new Date(r.date);
      recordDate.setHours(0, 0, 0, 0);

      if (filterStart && recordDate < filterStart) return false;
      if (filterEnd && recordDate > filterEnd) return false;

      return true;
    });

    setFiltered(data);
  };

  return (
    <div className={styles.salaryHistory}>
      <AdminHeader />

      <div className={styles.filters}>
        <select
          value={filters.staff}
          onChange={(e) => setFilters({ ...filters, staff: e.target.value })}
        >
          <option value="">All Staff</option>
          {staffList.map((s) => (
            <option key={s._id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={filters.reason}
          onChange={(e) => setFilters({ ...filters, reason: e.target.value })}
        >
          <option value="">All Reasons</option>
          <option value="Absent">Absent</option>
          <option value="Late">Late</option>
          <option value="Manual Adjustment">Manual Adjustment</option>
        </select>

        <input
          type="date"
          value={filters.startDate}
          onChange={(e) =>
            setFilters({ ...filters, startDate: e.target.value })
          }
        />
        <input
          type="date"
          value={filters.endDate}
          onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
        />

        <button onClick={handleFilter}>Apply Filters</button>
      </div>

      {loading ? (
        <Loader />
      ) : filtered.length === 0 ? (
        <p className={styles.empty}>No salary records found</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Staff</th>
              <th>Reason</th>
              <th>Amount (₦)</th>
              <th>Description</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((rec) => (
              <tr key={rec._id}>
                <td>{rec.staff?.name}</td>
                <td>{rec.reason}</td>
                <td>{rec.amount}</td>
                <td>{rec.description}</td>
                <td>{new Date(rec.date).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default SalaryHistory;
