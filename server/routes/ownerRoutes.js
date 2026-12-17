const express = require('express');
const controller = require('../controllers/ownerController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { booking, admin, idParams } = require('../validators/schemas');

const router = express.Router();

router.use(protect, authorize('owner', 'admin'));
router.get('/bookings', validate({ query: booking.ownerList }), controller.listBookings);
router.post('/bookings/:id/approve', validate({ params: idParams }), controller.approve);
router.post('/bookings/:id/reject', validate({ params: idParams, body: booking.cancel }), controller.reject);
router.delete('/bookings/:id', validate({ params: idParams }), controller.removeTerminalBooking);
router.post('/bookings/:id/check-in', validate({ params: idParams }), controller.checkIn);
router.post('/bookings/:id/check-out', validate({ params: idParams }), controller.checkOut);
router.get('/bookings/:id/due', validate({ params: idParams }), controller.due);
router.post('/bookings/:id/collect-payment', validate({ params: idParams, body: booking.collect }), controller.collectPayment);
router.post('/scan', validate({ body: booking.scan }), controller.scan);
router.get('/analytics', validate({ query: admin.analytics }), controller.analytics);

module.exports = router;
