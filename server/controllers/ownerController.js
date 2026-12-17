const Booking = require('../models/Booking');
const AppError = require('../utils/AppError');
const { escapeRegex } = require('../utils/format');
const bookingService = require('../services/bookingService');
const { buildAnalytics } = require('../services/analyticsService');
const { serialize } = require('./bookingController');

const listBookings = async (req, res) => {
  const { status, parkingId, q, page, limit } = req.validatedQuery;
  const filter = req.user.role === 'admin' ? {} : { owner: req.user._id };
  if (parkingId) filter.parking = parkingId;
  if (status === 'live') {
    filter.$or = [
      { status: { $in: ['confirmed', 'active'] } },
      { status: 'pending', paymentStatus: 'paid' },
      { status: 'pending', paymentMethod: 'offline' },
    ];
  } else if (status === 'awaiting') {
    filter.approvalStatus = 'awaiting';
    filter.status = 'pending';
  } else if (status) {
    filter.status = status;
  } else {
    // Hide abandoned checkouts that never got paid from the owner's view.
    filter.$nor = [{ status: { $in: ['pending', 'expired'] }, paymentStatus: { $in: ['unpaid', 'failed'] }, paymentMethod: { $ne: 'offline' } }];
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$and = [{ $or: [{ bookingCode: rx }, { vehicleNumber: rx }, { slotNumber: rx }] }];
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate('parking', 'name address')
      .populate('user', 'name phone email')
      .sort({ startTime: status === 'live' ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Booking.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), bookings: bookings.map((b) => serialize(b, req.user)) });
};

const loadManagedBooking = async (id, user) => {
  const booking = await Booking.findById(id);
  if (!booking || !bookingService.canManage(booking, user)) throw new AppError(404, 'Booking not found.');
  return booking;
};

const approve = async (req, res) => {
  await loadManagedBooking(req.params.id, req.user);
  const booking = await bookingService.approveBooking(req.params.id, req.user);
  res.json({ success: true, booking: serialize(booking, req.user), message: 'Booking approved.' });
};

const reject = async (req, res) => {
  await loadManagedBooking(req.params.id, req.user);
  const booking = await bookingService.cancelBooking(req.params.id, req.user, req.body.reason || 'Declined by the parking owner');
  res.json({ success: true, booking: serialize(booking, req.user), message: 'Booking cancelled and refund initiated.' });
};

const removeTerminalBooking = async (req, res) => {
  const booking = await loadManagedBooking(req.params.id, req.user);
  if (!['completed', 'cancelled', 'expired'].includes(booking.status)) {
    throw new AppError(400, 'Only completed, cancelled, or expired bookings can be deleted.');
  }
  await Booking.deleteOne({ _id: booking._id });
  res.json({ success: true, message: 'Booking deleted.' });
};

const checkIn = async (req, res) => {
  const booking = await loadManagedBooking(req.params.id, req.user);
  const updated = await bookingService.checkIn(booking, req.user);
  res.json({ success: true, booking: serialize(updated, req.user), message: 'Vehicle checked in.' });
};

const checkOut = async (req, res) => {
  const booking = await loadManagedBooking(req.params.id, req.user);
  const updated = await bookingService.checkOut(booking, req.user);
  res.json({ success: true, booking: serialize(updated, req.user), message: 'Vehicle checked out.' });
};

// What the customer owes right now (booking + overstay) for a pay-at-parking booking.
const due = async (req, res) => {
  const booking = await loadManagedBooking(req.params.id, req.user);
  res.json({ success: true, paymentMethod: booking.paymentMethod, paymentStatus: booking.paymentStatus, due: await bookingService.amountDue(booking) });
};

const collectPayment = async (req, res) => {
  const { booking, due: charged } = await bookingService.collectOfflinePayment(req.params.id, req.user, req.body.method);
  res.json({ success: true, booking: serialize(booking, req.user), due: charged, message: `Payment collected. Receipt ${booking.payment?.receiptNumber || ''} issued.`.trim() });
};

const scan = async (req, res) => {
  const { action, booking } = await bookingService.scanTicket(req.body.code, req.user);
  res.json({
    success: true,
    action,
    booking: serialize(booking, req.user),
    message: action === 'checked_in' ? `Checked in ${booking.vehicleNumber} at slot ${booking.slotNumber}.` : `Checked out ${booking.vehicleNumber}.`,
  });
};

const analytics = async (req, res) => {
  res.json({ success: true, analytics: await buildAnalytics({ ownerId: req.user._id, days: req.validatedQuery.days }) });
};

module.exports = { listBookings, approve, reject, removeTerminalBooking, checkIn, checkOut, due, collectPayment, scan, analytics };
