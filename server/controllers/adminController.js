const Admin = require('../models/Admin');
const Booking = require('../models/Booking');
const Complaint = require('../models/Complaint');
const Parking = require('../models/Parking');
const Payment = require('../models/Payment');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { escapeRegex, formatDateTime } = require('../utils/format');
const bookingService = require('../services/bookingService');
const { buildAnalytics } = require('../services/analyticsService');
const { broadcastAvailability } = require('../services/availabilityService');
const { notify } = require('../services/notificationService');
const { toPublicParking } = require('./parkingController');
const { serialize } = require('./bookingController');

const countBy = async (model, field, match = {}) => Object.fromEntries(
  (await model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, count: { $sum: 1 } } }])).map((row) => [row._id, row.count]),
);

const stats = async (req, res) => {
  const [usersByRole, parkingsByStatus, bookingsByStatus, analytics, openComplaints, unverifiedOwners] = await Promise.all([
    countBy(User, 'role'),
    countBy(Parking, 'status'),
    countBy(Booking, 'status', { paymentStatus: { $ne: 'unpaid' } }),
    buildAnalytics({ days: 30 }),
    Complaint.countDocuments({ status: { $in: ['open', 'in_progress'] } }),
    User.countDocuments({ role: 'owner', isOwnerVerified: false }),
  ]);
  const sum = (object) => Object.values(object).reduce((total, value) => total + value, 0);
  res.json({
    success: true,
    stats: {
      totalUsers: sum(usersByRole),
      customers: usersByRole.customer || 0,
      owners: usersByRole.owner || 0,
      admins: usersByRole.admin || 0,
      totalParkings: sum(parkingsByStatus) - (parkingsByStatus.archived || 0),
      parkingsByStatus,
      totalBookings: sum(bookingsByStatus),
      bookingsByStatus,
      revenue: analytics.revenue,
      occupancy: analytics.occupancy,
      earnings: analytics.earnings,
      openComplaints,
      unverifiedOwners,
    },
  });
};

const analytics = async (req, res) => {
  res.json({ success: true, analytics: await buildAnalytics({ days: req.validatedQuery.days }) });
};

const listUsers = async (req, res) => {
  const { q, role, status, verified, page, limit } = req.validatedQuery;
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (verified !== undefined) Object.assign(filter, { role: 'owner', isOwnerVerified: verified });
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), users: users.map((u) => u.toSafeJSON()) });
};

const setUserStatus = async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) throw new AppError(400, 'You cannot change your own account status.');
  const user = await User.findById(req.params.id).select('+tokenVersion');
  if (!user) throw new AppError(404, 'User not found.');
  if (user.role === 'admin') throw new AppError(400, 'Admin accounts cannot be suspended from the dashboard.');
  user.status = req.body.status;
  if (req.body.status === 'suspended') user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  await Admin.log(req.user._id, `user_${req.body.status}`, 'User', user._id, user.email);
  res.json({ success: true, user: user.toSafeJSON() });
};

const listParkings = async (req, res) => {
  const { status, q, page, limit } = req.validatedQuery;
  const filter = status ? { status } : { status: { $ne: 'archived' } };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { 'address.city': rx }, { 'address.line1': rx }];
  }
  const [parkings, total] = await Promise.all([
    Parking.find(filter).populate('owner', 'name email phone isOwnerVerified').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Parking.countDocuments(filter),
  ]);
  res.json({
    success: true,
    total,
    page,
    pages: Math.ceil(total / limit),
    parkings: parkings.map((p) => toPublicParking(p, { owner: p.owner && { _id: p.owner._id, name: p.owner.name, email: p.owner.email, phone: p.owner.phone, isVerified: Boolean(p.owner.isOwnerVerified) } })),
  });
};

const setOwnerVerification = async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError(404, 'User not found.');
  if (user.role !== 'owner') throw new AppError(400, 'Only parking owner accounts can be verified.');
  const { verified, note } = req.body;
  user.isOwnerVerified = verified;
  user.ownerVerifiedAt = verified ? new Date() : null;
  await user.save();
  await Admin.log(req.user._id, verified ? 'owner_verified' : 'owner_unverified', 'User', user._id, note || user.email);
  notify(user._id, {
    type: 'account',
    title: verified ? 'Owner account verified' : 'Owner verification removed',
    message: verified
      ? 'Your parking owner account is verified. Customers now see a verified badge on your locations.'
      : `Your owner verification was removed${note ? `: ${note}` : '.'} Contact ParkBay support for details.`,
    link: '/owner',
  }, { subject: verified ? 'Your ParkBay owner account is verified' : 'ParkBay owner verification update' });
  res.json({ success: true, user: user.toSafeJSON() });
};

const setParkingStatus = async (req, res) => {
  const parking = await Parking.findById(req.params.id);
  if (!parking || parking.status === 'archived') throw new AppError(404, 'Parking location not found.');
  const { status, reason } = req.body;
  if (['rejected', 'suspended'].includes(status) && !reason) {
    throw new AppError(400, 'Give the owner a reason when rejecting or suspending a parking.', 'VALIDATION_ERROR', { field: 'reason' });
  }
  parking.status = status;
  parking.statusReason = status === 'approved' ? '' : reason;
  await parking.save();
  await Admin.log(req.user._id, `parking_${status}`, 'Parking', parking._id, reason);
  const titles = { approved: 'Parking approved', rejected: 'Parking needs changes', suspended: 'Parking suspended' };
  notify(parking.owner, {
    type: 'parking_status',
    title: titles[status],
    message: status === 'approved'
      ? `"${parking.name}" is now live on ParkBay and visible to customers.`
      : `"${parking.name}" was ${status}: ${reason}`,
    link: '/owner/parkings',
    data: { parkingId: parking._id },
  }, { subject: `${titles[status]}: ${parking.name}` });
  broadcastAvailability(parking._id);
  res.json({ success: true, parking: toPublicParking(parking) });
};

const listBookings = async (req, res) => {
  const { status, q, page, limit } = req.validatedQuery;
  const filter = status ? { status } : {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ bookingCode: rx }, { vehicleNumber: rx }];
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate('parking', 'name address')
      .populate('user', 'name email phone')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Booking.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), bookings: bookings.map((b) => serialize(b, req.user)) });
};

const cancelBooking = async (req, res) => {
  const booking = await bookingService.cancelBooking(req.params.id, req.user, req.body.reason || 'Cancelled by ParkBay support');
  await Admin.log(req.user._id, 'booking_cancelled', 'Booking', booking._id, req.body.reason);
  res.json({ success: true, booking: serialize(booking, req.user), message: 'Booking cancelled.' });
};

const listPayments = async (req, res) => {
  const { status, page, limit } = req.validatedQuery;
  const filter = status ? { status } : {};
  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate('booking', 'bookingCode status')
      .populate('user', 'name email')
      .populate('parking', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), payments });
};

const retryRefund = async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw new AppError(404, 'Payment not found.');
  if (payment.status !== 'refund_pending' || payment.refund.status !== 'failed') {
    throw new AppError(400, 'Only failed refunds can be retried.');
  }
  const updated = await bookingService.attemptRefund(payment._id);
  await Admin.log(req.user._id, 'refund_retry', 'Payment', payment._id, updated.refund.status);
  if (updated.refund.status === 'failed') throw new AppError(502, `Refund failed again: ${updated.refund.error}`);
  res.json({ success: true, payment: updated, message: 'Refund submitted to Razorpay.' });
};

const csvCell = (value) => {
  let text = String(value ?? '');
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const bookingsReport = async (req, res) => {
  const { from, to } = req.validatedQuery;
  const filter = { paymentStatus: { $ne: 'unpaid' } };
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  const bookings = await Booking.find(filter)
    .populate('parking', 'name address')
    .populate('user', 'name email')
    .sort({ createdAt: -1 })
    .limit(10000)
    .lean();
  const header = ['Booking ID', 'Created', 'Customer', 'Email', 'Parking', 'City', 'Slot', 'Vehicle', 'Arrival', 'Departure', 'Status', 'Payment status', 'Amount (INR)', 'Refund (INR)'];
  const lines = bookings.map((b) => [
    b.bookingCode, formatDateTime(b.createdAt), b.user?.name, b.user?.email, b.parking?.name, b.parking?.address?.city,
    b.slotNumber, b.vehicleNumber, formatDateTime(b.startTime), formatDateTime(b.endTime), b.status, b.paymentStatus, b.amount, b.refundAmount,
  ].map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="parkbay-bookings-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send([header.map(csvCell).join(','), ...lines].join('\n'));
};

module.exports = {
  stats,
  analytics,
  listUsers,
  setUserStatus,
  setOwnerVerification,
  listParkings,
  setParkingStatus,
  listBookings,
  cancelBooking,
  listPayments,
  retryRefund,
  bookingsReport,
};
