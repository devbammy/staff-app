import axios from 'axios';

if (!import.meta.env.VITE_BACKEND_URL) {
  console.warn('⚠️ VITE_BACKEND_URL is missing! API calls will likely fail.');
}

const api = axios.create({
  baseURL: import.meta.env.VITE_BACKEND_URL,
  withCredentials: true,
});

/**
 * Expired or revoked session → clear the stale local session and go to the
 * matching login page, instead of leaving the user on pages whose requests
 * all fail silently. [UI-05]
 * Login/logout calls are excluded (a wrong password is also a 401).
 */
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const isAuthCall = /\/(login|logout)$/.test(url);

    if (status === 401 && !isAuthCall) {
      const path = window.location.pathname;
      if (path.startsWith('/admin') && path !== '/admin/login') {
        localStorage.removeItem('adminToken');
        window.location.assign('/admin/login?expired=1');
      } else if (path.startsWith('/staff') && path !== '/staff/login') {
        localStorage.removeItem('staffToken');
        localStorage.removeItem('staff');
        window.location.assign('/staff/login?expired=1');
      }
    }

    return Promise.reject(error);
  },
);

export default api;
