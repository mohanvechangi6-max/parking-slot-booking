const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const AppError = require('../utils/AppError');
const bookingService = require('../services/bookingService');

const serialize = (booking, viewer) => {
  const data = booking.toObject ? booking.toObject() : booking;
  const isCustomer = String(data.user?._id || data.user) === String(viewer._id);
  // The QR token is the entry ticket: only the customer (and admins) can see it.
  if (!isCustomer && viewer.role !== 'admin') delete data.qrToken;
  data.qrValue = data.qrToken && ['confirmed', 'active'].includes(data.status) ? `PARKBAY:${data.qrToken}` : null;
  delete data.qrToken;
  return data;
};

const createBooking = async (req, res) => {
  const { booking, payment } = await bookingService.createCheckout(req.user, req.body);
  const offline = booking.paymentMethod === 'offline';
  res.status(201).json({
    success: true,
    booking: serialize(booking, req.user),
    // Pay-at-parking bookings have no online checkout.
    checkout: offline ? null : bookingService.getCheckoutDetails(booking, payment, req.user),
    message: offline ? `Slot ${booking.slotNumber} reserved. Pay at the parking counter.` : undefined,
  });
};

// Lets the customer reopen Razorpay checkout while the slot hold is still valid.
const getCheckout = async (req, res) => {
  const booking = await Booking.findOne({ _id: req.params.id, user: req.user._id });
  if (!booking) throw new AppError(404, 'Booking not found.');
  if (booking.paymentMethod === 'offline') throw new AppError(400, 'This booking is paid at the parking counter.', 'PAY_AT_PARKING');
  if (booking.status !== 'pending' || booking.paymentStatus === 'paid') {
    throw new AppError(400, 'This booking is not awaiting payment.');
  }
  if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date()) {
    throw new AppError(410, 'The slot hold for this booking has expired. Please book again.', 'HOLD_EXPIRED');
  }
  const payment = await Payment.findOne({ booking: booking._id });
  res.json({ success: true, checkout: bookingService.getCheckoutDetails(booking, payment, req.user) });
};

const listMyBookings = async (req, res) => {
  const { scope, page, limit } = req.validatedQuery;
  const now = new Date();
  const filter = { user: req.user._id };
  let sort = { startTime: -1 };
  if (scope === 'upcoming') {
    filter.status = { $in: ['pending', 'confirmed', 'active'] };
    filter.$or = [{ status: 'active' }, { endTime: { $gt: now } }];
    sort = { startTime: 1 };
  } else if (scope === 'history') {
    filter.$or = [{ status: { $in: ['completed', 'cancelled', 'expired'] } }];
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate('parking', 'name address photos location')
      .populate('payment', 'status amount provider method receiptNumber refund paidAt')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    Booking.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), bookings: bookings.map((b) => serialize(b, req.user)) });
};

const getBooking = async (req, res) => {
  const booking = await bookingService.findBookingFull(req.params.id);
  if (!booking) throw new AppError(404, 'Booking not found.');
  const isCustomer = String(booking.user?._id) === String(req.user._id);
  if (!isCustomer && !bookingService.canManage(booking, req.user)) throw new AppError(404, 'Booking not found.');
  res.json({ success: true, booking: serialize(booking, req.user) });
};

const cancelBooking = async (req, res) => {
  const booking = await bookingService.cancelBooking(req.params.id, req.user, req.body.reason);
  res.json({ success: true, booking: serialize(booking, req.user), message: 'Booking cancelled.' });
};

module.exports = { serialize, createBooking, getCheckout, listMyBookings, getBooking, cancelBooking };
