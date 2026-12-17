import api from './api';

const data = (promise) => promise.then((response) => response.data);

export const configService = {
  get: () => data(api.get('/config')),
};

export const parkingService = {
  search: (params) => data(api.get('/parkings', { params })),
  filterOptions: () => data(api.get('/parkings/filters')),
  get: (id) => data(api.get(`/parkings/${id}`)),
  quote: (id, start, end, vehicleType) => data(api.get(`/parkings/${id}/quote`, { params: { start, end, vehicleType } })),
  timeslots: (id, date, vehicleType) => data(api.get(`/parkings/${id}/timeslots`, { params: { date, vehicleType } })),
  reviews: (id) => data(api.get(`/parkings/${id}/reviews`)),
  addReview: (id, payload) => data(api.post(`/parkings/${id}/reviews`, payload)),
  // owner
  mine: () => data(api.get('/parkings/mine')),
  create: (payload) => data(api.post('/parkings', payload)),
  update: (id, payload) => data(api.put(`/parkings/${id}`, payload)),
  remove: (id) => data(api.delete(`/parkings/${id}`)),
  uploadPhotos: (id, files) => {
    const form = new FormData();
    [...files].forEach((file) => form.append('photos', file));
    return data(api.post(`/parkings/${id}/photos`, form, { timeout: 60000 }));
  },
  deletePhoto: (id, photoId) => data(api.delete(`/parkings/${id}/photos/${photoId}`)),
  slots: (id) => data(api.get(`/parkings/${id}/slots`)),
  addSlots: (id, payload) => data(api.post(`/parkings/${id}/slots`, payload)),
  updateSlot: (slotId, payload) => data(api.patch(`/slots/${slotId}`, payload)),
  deleteSlot: (slotId) => data(api.delete(`/slots/${slotId}`)),
};

export const userService = {
  favoriteParkingIds: () => data(api.get('/users/me/favorites')),
  addFavoriteParking: (id) => data(api.put(`/users/me/favorites/${id}`)),
  removeFavoriteParking: (id) => data(api.delete(`/users/me/favorites/${id}`)),
};

export const bookingService = {
  create: (payload) => data(api.post('/bookings', payload)),
  checkout: (id) => data(api.get(`/bookings/${id}/checkout`)),
  mine: (params) => data(api.get('/bookings/mine', { params })),
  get: (id) => data(api.get(`/bookings/${id}`)),
  cancel: (id, reason) => data(api.post(`/bookings/${id}/cancel`, { reason })),
};

export const paymentService = {
  verify: (payload) => data(api.post('/payments/verify', payload)),
  failure: (payload) => data(api.post('/payments/failure', payload)),
  mine: (params) => data(api.get('/payments/mine', { params })),
  // Receipts are HTML documents behind authentication, so fetch then open.
  openReceipt: async (paymentId) => {
    const popup = window.open('', '_blank');
    try {
      const response = await api.get(`/payments/${paymentId}/receipt`, { responseType: 'text' });
      if (popup && !popup.closed) {
        popup.document.open();
        popup.document.write(response.data);
        popup.document.close();
        popup.focus();
        return;
      }
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/html' }));
      window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      popup?.close();
      throw error;
    }
  },
};

export const ownerService = {
  bookings: (params) => data(api.get('/owner/bookings', { params })),
  approve: (id) => data(api.post(`/owner/bookings/${id}/approve`)),
  reject: (id, reason) => data(api.post(`/owner/bookings/${id}/reject`, { reason })),
  removeTerminal: (id) => data(api.delete(`/owner/bookings/${id}`)),
  checkIn: (id) => data(api.post(`/owner/bookings/${id}/check-in`)),
  checkOut: (id) => data(api.post(`/owner/bookings/${id}/check-out`)),
  due: (id) => data(api.get(`/owner/bookings/${id}/due`)),
  collectPayment: (id, method) => data(api.post(`/owner/bookings/${id}/collect-payment`, { method })),
  scan: (code) => data(api.post('/owner/scan', { code })),
  analytics: (days) => data(api.get('/owner/analytics', { params: { days } })),
};

export const adminService = {
  stats: () => data(api.get('/admin/stats')),
  analytics: (days) => data(api.get('/admin/analytics', { params: { days } })),
  users: (params) => data(api.get('/admin/users', { params })),
  setUserStatus: (id, status) => data(api.patch(`/admin/users/${id}/status`, { status })),
  setOwnerVerification: (id, verified, note) => data(api.patch(`/admin/users/${id}/verification`, { verified, note })),
  complaints: (params) => data(api.get('/admin/complaints', { params })),
  setComplaintStatus: (id, status, note) => data(api.patch(`/admin/complaints/${id}/status`, { status, note })),
  parkings: (params) => data(api.get('/admin/parkings', { params })),
  setParkingStatus: (id, status, reason) => data(api.patch(`/admin/parkings/${id}/status`, { status, reason })),
  bookings: (params) => data(api.get('/admin/bookings', { params })),
  cancelBooking: (id, reason) => data(api.post(`/admin/bookings/${id}/cancel`, { reason })),
  payments: (params) => data(api.get('/admin/payments', { params })),
  retryRefund: (id) => data(api.post(`/admin/payments/${id}/retry-refund`)),
  downloadReport: async (params) => {
    const response = await api.get('/admin/reports/bookings.csv', { params, responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkbay-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export const complaintService = {
  create: (payload) => data(api.post('/complaints', payload)),
  mine: (params) => data(api.get('/complaints/mine', { params })),
  get: (id) => data(api.get(`/complaints/${id}`)),
  reply: (id, message) => data(api.post(`/complaints/${id}/messages`, { message })),
};

export const notificationService = {
  list: (params) => data(api.get('/notifications', { params })),
  markRead: (id) => data(api.patch(`/notifications/${id}/read`)),
  markAllRead: () => data(api.patch('/notifications/read-all')),
};
