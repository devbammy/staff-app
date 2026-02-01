import handleResponse from './handleResponse';
import api from './axios';

// ===================== TASKS =====================
export const teamLeadAssignTask = (data) => {
  return handleResponse(api.post('/manager/assign-task', data));
};

export const teamLeadGetTasks = () => {
  return handleResponse(api.get('/manager/all-tasks'));
};

export const updateTaskByTeamLead = (id, data) => {
  return handleResponse(api.put(`/manager/update-task/${id}`, data));
};

// ===================== NOTIFICATIONS =====================
export const sendDepartmentNotification = (data) => {
  return handleResponse(api.post('/manager/post-notification', data));
};

export const fetchTeamNotifications = () =>
  handleResponse(api.get('/manager/get-notifications'));

export const deleteNotification = (notificationId) => {
  return handleResponse(
    api.delete(`/manager/delete-notification/${notificationId}`),
  );
};

// ===================== DASHBOARD =====================

export const fetchTeamLeadDashboard = () => {
  return handleResponse(api.get('/manager/dashboard'));
};

export const getMyDepartmentMembers = () => {
  return handleResponse(api.get('/manager/my-team-members'));
};
