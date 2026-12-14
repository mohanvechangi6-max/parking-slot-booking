import api from './api';

const data = (promise) => promise.then((response) => response.data);

const authService = {
  register: (payload) => data(api.post('/auth/register', payload)),
  verifyOtp: (payload) => data(api.post('/auth/verify-otp', payload)),
  resendOtp: (email) => data(api.post('/auth/resend-otp', { email })),
  login: (payload) => data(api.post('/auth/login', payload)),
  logout: () => data(api.post('/auth/logout')),
  getMe: () => data(api.get('/auth/me')),
  forgotPassword: (email) => data(api.post('/auth/forgot-password', { email })),
  resetPassword: (payload) => data(api.post('/auth/reset-password', payload)),
  updateProfile: (payload) => data(api.patch('/users/me', payload)),
  uploadProfilePhoto: (file) => {
    const form = new FormData();
    form.append('photo', file);
    return data(api.post('/users/me/photo', form, { timeout: 60000 }));
  },
  removeProfilePhoto: () => data(api.delete('/users/me/photo')),
  changePassword: (payload) => data(api.patch('/users/me/password', payload)),
};

export default authService;
