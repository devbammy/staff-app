import axios from 'axios';

if (!import.meta.env.VITE_BACKEND_URL) {
  console.warn('⚠️ VITE_BACKEND_URL is missing! API calls will likely fail.');
}

const api = axios.create({
  baseURL: import.meta.env.VITE_BACKEND_URL,
  withCredentials: true,
});

export default api;
