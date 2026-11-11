import styles from './attendanceFilter.module.scss';

const AttendanceFilter = ({
  staffList,
  filters,
  handleChange,
  fetchAttendance,
}) => {
  return (
    <div className={styles.filterBar}>
      <select name="staffId" value={filters.staffId} onChange={handleChange}>
        <option value="">All Staff</option>
        {staffList?.map((staff) => (
          <option key={staff._id} value={staff._id}>
            {staff.name}
          </option>
        ))}
      </select>

      <input
        type="date"
        name="date"
        value={filters.date}
        onChange={handleChange}
      />

      <select name="month" value={filters.month} onChange={handleChange}>
        <option value="">Month</option>
        {[...Array(12)].map((_, i) => (
          <option key={i + 1} value={i + 1}>
            {new Date(0, i).toLocaleString('default', { month: 'long' })}
          </option>
        ))}
      </select>

      <select name="year" value={filters.year} onChange={handleChange}>
        <option value="">Year</option>
        {[2024, 2025, 2026].map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>

      <select name="status" value={filters.status} onChange={handleChange}>
        <option value="">All Status</option>
        <option value="present">Present</option>
        <option value="late">Late</option>
        <option value="absent">Absent</option>
        <option value="leave">On Leave</option>
        <option value="pending">Pending</option>
      </select>

      <button onClick={fetchAttendance}>Filter</button>
    </div>
  );
};

export default AttendanceFilter;
