import handleResponse from './handleResponse';
import api from './axios';
import { getCurrentWeekDates } from '../components/getcurrentWeekDates';

// ===================== LOGIN =====================
export const adminLogin = (credentials) => {
  return handleResponse(api.post('/admin/login', credentials));
};

// ===================== STAFF =====================
export const registerStaff = (credentials) => {
  return handleResponse(api.post('/admin/create-staff', credentials));
};

export const getAllStaff = () => {
  return handleResponse(api.get('/admin/get-all-staff'));
};

export const getSingleStaff = (id) => {
  return handleResponse(api.get(`/admin/get-staff/${id}`));
};
export const updateStaff = (id, staffData) => {
  return handleResponse(api.put(`/admin/update-staff/${id}`, staffData));
};
export const deleteStaff = (id) => {
  return handleResponse(api.delete(`/admin/delete-staff/${id}`));
};

// ===================== TASKS =====================
export const assignTask = (data) => {
  return handleResponse(api.post('/tasks/assign', data));
};
export const getTasks = () => {
  return handleResponse(api.get('/tasks/all'));
};
export const updateTask = (id, data) => {
  return handleResponse(api.put(`/tasks/${id}`, data));
};
export const deleteTask = (id) => {
  return handleResponse(api.delete(`/tasks/${id}`));
};

// ===================== REVIEWS =====================
export const postReview = (data) => {
  return handleResponse(api.post('/review/add', data));
};

export const fetchAllReviews = (filters = {}) => {
  const params = new URLSearchParams(filters).toString();
  return handleResponse(api.get(`/review/all?${params}`));
};

// ===================== ATTENDANCE =====================
export const getAllAttendances = (filters = {}) => {
  const params = new URLSearchParams(filters).toString();
  return handleResponse(api.get(`/attendance/attendances?${params}`));
};

export const getPendingAttendance = () => {
  return handleResponse(api.get('/attendance/pending'));
};
export const changeAttendanceStatus = (id, status) => {
  return handleResponse(api.put(`/attendance/${id}/confirm`, { status }));
};
export const bulkAttendanceStatus = (attendanceIds, status) => {
  return handleResponse(
    api.put('/attendance/bulk-confirm', { attendanceIds, status }),
  );
};

export const exportAttendance = (staffId) => {
  return api.get(`/attendance/export/${staffId}`, {
    responseType: 'blob',
  });
};
export const exportAllAttendance = (filters) => {
  return api.get(`/attendance/export`, {
    responseType: 'blob',
    params: filters,
  });
};

export const getAttendanceForWeek = () => {
  const { monday, friday } = getCurrentWeekDates();
  const params = new URLSearchParams({
    dateFrom: monday.toISOString(),
    dateTo: friday.toISOString(),
  }).toString();
  return handleResponse(api.get(`/attendance/attendances?${params}`));
};

// ===================== PAYROLL =====================
export const generatePayroll = (staffId, month) => {
  return handleResponse(api.post(`/payroll/generate`, { staffId, month }));
};

export const markSalaryPaid = (id) => {
  return handleResponse(api.put(`/payroll/${id}/pay`));
};
export const getAllPayrolls = () => {
  return handleResponse(api.get('/payroll/all'));
};

// ===================== SALARY HISTORY =====================
export const getSalaryHistory = () => {
  return handleResponse(api.get(`/payroll/salary-history`));
};

// ===================== LEAVES =====================
export const getAllLeaves = () => {
  return handleResponse(api.get('/leave/all'));
};
export const updateLeaveStatus = (id, status) => {
  return handleResponse(api.put(`/leave/${id}/status`, status));
};

// ===================== NOTIFICATIONS =====================
export const sendNotification = (notificationData) => {
  return handleResponse(
    api.post('/notifications/send-notification', notificationData),
  );
};

export const getNotificationReport = () => {
  return handleResponse(api.get('/notifications/report'));
};

export const deleteNotificationApi = (id) => {
  return handleResponse(api.delete(`/notifications/delete-notification/${id}`));
};

export const getDepartmentNotificationAnalytics = () => {
  return handleResponse(api.get('/notifications/analytics/departments'));
};

// ===================== TICKETS =====================
export const getAllTickets = () => {
  return handleResponse(api.get('/tickets/all'));
};

export const replyTicketAsAdmin = (ticketId, data) => {
  return handleResponse(api.put(`/tickets/reply/${ticketId}`, data));
};

// ===================== REPORTS =====================
export const getAllReports = () => {
  return handleResponse(api.get('/reports/all'));
};

// ===================== DEPARTMENTS =====================

// Create department
export const createDepartment = (data) => {
  return handleResponse(api.post('/departments', data));
};

// Get all departments
export const getDepartments = () => {
  return handleResponse(api.get('/departments/get-all'));
};

// Update team lead
export const makeDepartmentTeamLead = (departmentId, data) => {
  return handleResponse(
    api.patch(`/departments/${departmentId}/make-team-lead`, data),
  );
};

// Update department members
export const updateDepartmentMembers = (departmentId, data) => {
  return handleResponse(api.patch(`/departments/${departmentId}/update`, data));
};

// recommendations
export const fetchRecommendations = () =>
  handleResponse(api.get('admin/recommendations'));
