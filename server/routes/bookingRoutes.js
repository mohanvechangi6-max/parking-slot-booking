const express = require('express');
const controller = require('../controllers/bookingController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { booking, idParams } = require('../validators/schemas');

const router = express.Router();

router.use(protect);
router.post('/', authorize('customer'), validate({ body: booking.create }), controller.createBooking);
router.get('/mine', validate({ query: booking.mine }), controller.listMyBookings);
router.get('/:id', validate({ params: idParams }), controller.getBooking);
router.get('/:id/checkout', authorize('customer'), validate({ params: idParams }), controller.getCheckout);
router.post('/:id/cancel', validate({ params: idParams, body: booking.cancel }), controller.cancelBooking);

module.exports = router;
