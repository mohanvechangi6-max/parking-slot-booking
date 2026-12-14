const express = require('express');
const controller = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const complaintController = require('../controllers/complaintController');
const { admin, booking, complaint, idParams } = require('../validators/schemas');

const router = express.Router();

router.use(protect, authorize('admin'));
router.get('/stats', controller.stats);
router.get('/analytics', validate({ query: admin.analytics }), controller.analytics);
router.get('/users', validate({ query: admin.users }), controller.listUsers);
router.patch('/users/:id/status', validate({ params: idParams, body: admin.userStatus }), controller.setUserStatus);
router.patch('/users/:id/verification', validate({ params: idParams, body: admin.ownerVerification }), controller.setOwnerVerification);
router.get('/parkings', validate({ query: admin.parkings }), controller.listParkings);
router.patch('/parkings/:id/status', validate({ params: idParams, body: admin.parkingStatus }), controller.setParkingStatus);
router.get('/bookings', validate({ query: admin.bookings }), controller.listBookings);
router.post('/bookings/:id/cancel', validate({ params: idParams, body: booking.cancel }), controller.cancelBooking);
router.get('/payments', validate({ query: admin.payments }), controller.listPayments);
router.post('/payments/:id/retry-refund', validate({ params: idParams }), controller.retryRefund);
router.get('/complaints', validate({ query: complaint.adminList }), complaintController.adminList);
router.patch('/complaints/:id/status', validate({ params: idParams, body: complaint.status }), complaintController.adminSetStatus);
router.get('/reports/bookings.csv', validate({ query: admin.report }), controller.bookingsReport);

module.exports = router;
