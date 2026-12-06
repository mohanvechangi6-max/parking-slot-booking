import axios from 'axios';

const apiBaseUrl = import.meta.env.VITE_API_URL;
const defaultApiUrl = import.meta.env.DEV
  ? 'http://127.0.0.1:5000/api'
  : 'https://parking-slot-backend-pnvw.onrender.com/api';

const api = axios.create({
  baseURL: apiBaseUrl || defaultApiUrl,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
    }

    return Promise.reject(error);
  },
);

export default api;
