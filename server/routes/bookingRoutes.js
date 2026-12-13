const express = require('express');
const {
  checkoutBooking,
  checkInBooking,
  confirmPayment,
  createBooking,
  deleteBooking,
  getBookingById,
  getBookings,
  getBookingStats,
  getMyBookings,
  markRefunded,
  updateBooking,
} = require('../controllers/bookingController');
const { adminOnly, protect } = require('../middleware/auth');

const router = express.Router();

router.get('/mine', protect, getMyBookings);
router.get('/stats', protect, adminOnly, getBookingStats);
router.get('/', protect, adminOnly, getBookings);
router.post('/', protect, createBooking);
router.patch('/:id/checkout', protect, checkoutBooking);
router.patch('/:id/check-in', protect, adminOnly, checkInBooking);
router.patch('/:id/payment', protect, adminOnly, confirmPayment);
router.patch('/:id/refund', protect, adminOnly, markRefunded);
router.route('/:id')
  .get(protect, getBookingById)
  .put(protect, updateBooking)
  .delete(protect, deleteBooking);

module.exports = router;
