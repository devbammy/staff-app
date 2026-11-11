import handleResponse from './handleResponse';
import api from './axios';

// staff
export const staffLogin = (credentials) => {
  return handleResponse(api.post('/staff/login', credentials));
};

export const getCurrentUser = () => {
  return handleResponse(api.get('/staff/profile'));
};

export const updateStaffProfile = (data) => {
  return handleResponse(api.put(`/staff/update-profile`, data));
};

export const logOut = () => {
  return handleResponse(api.post('/staff/logout'));
};

// tasks
export const getMyTasks = () => {
  return handleResponse(api.get('/tasks/my-tasks'));
};
export const updateMyTask = (id, data) => {
  return handleResponse(api.put(`/tasks/${id}/update`, data));
};

// reviews
export const getMyReviews = () => {
  return handleResponse(api.get('/review/my-reviews'));
};

// payroll
export const getMyPayRoll = () => {
  return handleResponse(api.get(`/payroll/me`));
};

// month: optional 'YYYY-MM' (defaults to the current month on the server)
export const getMyDeductions = (month) => {
  return handleResponse(
    api.get(`/payroll/me/deductions`, { params: month ? { month } : {} }),
  );
};

// leaves
export const applyForLeave = (data) => {
  return handleResponse(api.post(`/leave/apply`, data));
};
export const getMyLeaves = () => {
  return handleResponse(api.get(`/leave/my-leaves`));
};

// attendance
// coords: { lat, lng, accuracy } — required by the server geofence check
export const clockIn = (coords) => {
  return handleResponse(api.post(`/attendance/clock-in`, coords));
};
export const clockOut = () => {
  return handleResponse(api.post(`/attendance/clock-out`));
};
export const getTodayAttendance = () => {
  return handleResponse(api.get(`/attendance/today`));
};
export const getMyAttendance = () => {
  return handleResponse(api.get(`/attendance/my-attendance`));
};

// Notification
export const getNotification = () => {
  return handleResponse(api.get('/notifications/get-notification'));
};
export const markNotificationAsRead = (id) => {
  return handleResponse(api.patch(`/notifications/read-notification/${id}`));
};

// Tickets
export const createTicket = (data) => {
  return handleResponse(api.post('/tickets/create', data));
};

export const getMyTickets = () => {
  return handleResponse(api.get('/tickets/my-tickets'));
};

export const replyTicket = (ticketId, data) => {
  return handleResponse(api.put(`/tickets/reply/${ticketId}`, data));
};

export const closeTicket = (ticketId) => {
  return handleResponse(api.put(`/tickets/close/${ticketId}`));
};

export const resolveTicket = (ticketId) => {
  return handleResponse(api.put(`/tickets/resolve/${ticketId}`));
};

// report
export const createReport = (data) => {
  return handleResponse(
    api.post('/reports/create', data, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
  );
};

export const getMyReports = () => {
  return handleResponse(api.get('/reports/my-reports'));
};
