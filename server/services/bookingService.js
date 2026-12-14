const QRCode = require('qrcode');
const env = require('../config/env');
const Booking = require('../models/Booking');
const Parking = require('../models/Parking');
const ParkingSlot = require('../models/ParkingSlot');
const Payment = require('../models/Payment');
const AppError = require('../utils/AppError');
const { calculateParkingCost, toPaise } = require('../utils/pricing');
const { dateKey, minutesOfDay, parseHHMM } = require('../utils/time');
const { generateBookingCode, randomToken } = require('../utils/tokens');
const { escapeHtml, formatDateTime, formatMoney } = require('../utils/format');
const razorpay = require('./razorpayService');
const { notify } = require('./notificationService');
const { broadcastAvailability } = require('./availabilityService');
const { emitTo, rooms } = require('../sockets');

const MINUTE = 60_000;
const ADMIN_ROLES = ['admin'];

// ---------------------------------------------------------------------------
// Validation & quoting
// ---------------------------------------------------------------------------

const assertBookingWindow = (parking, start, end) => {
  const now = Date.now();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppError(400, 'Choose a valid arrival and departure time.');
  }
  if (end <= start) throw new AppError(400, 'Departure must be after arrival.');
  if (start.getTime() < now - 5 * MINUTE) throw new AppError(400, 'Arrival time must be in the future.');
  if (end - start < 30 * MINUTE) throw new AppError(400, 'The minimum booking duration is 30 minutes.');
  if (start.getTime() > now + env.booking.maxAdvanceDays * 24 * 60 * MINUTE) {
    throw new AppError(400, `Bookings can be made up to ${env.booking.maxAdvanceDays} days in advance.`);
  }
  if (end - start > env.booking.maxDurationDays * 24 * 60 * MINUTE) {
    throw new AppError(400, `A single booking can last at most ${env.booking.maxDurationDays} days.`);
  }
  if (!parking.isOpen24Hours) {
    const open = parseHHMM(parking.openingTime);
    const close = parseHHMM(parking.closingTime);
    const hours = `${parking.openingTime}–${parking.closingTime}`;
    if (dateKey(start) !== dateKey(end)) {
      throw new AppError(400, `This parking is open ${hours}. Arrival and departure must be on the same day.`);
    }
    if (minutesOfDay(start) < open || minutesOfDay(end) > close) {
      throw new AppError(400, `This parking is open ${hours}. Choose a time within opening hours.`);
    }
  }
};

const quote = (parking, start, end) => {
  assertBookingWindow(parking, start, end);
  return calculateParkingCost(start, end, parking.hourlyPrice, parking.dailyPrice);
};

// ---------------------------------------------------------------------------
// Slot reservation (atomic conditional updates)
// ---------------------------------------------------------------------------

const overlapFilter = (start, end, now) => ({
  startTime: { $lt: end },
  endTime: { $gt: start },
  $or: [{ holdExpiresAt: null }, { holdExpiresAt: { $gt: now } }],
});

/**
 * Tries each candidate slot in turn. Each attempt is a single atomic
 * findOneAndUpdate that only matches when the slot has no live overlapping
 * reservation, so two concurrent requests can never both reserve the same slot.
 */
const lockSlot = async ({ parkingId, slotId, vehicleType, start, end, bookingId, holdExpiresAt }) => {
  const filter = { parking: parkingId, isActive: true, vehicleType: { $in: ['Any', vehicleType] } };
  if (slotId) filter._id = slotId;
  const candidates = await ParkingSlot.find(filter).select('_id').sort({ slotNumber: 1 }).lean();
  const now = new Date();
  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const locked = await ParkingSlot.findOneAndUpdate(
      {
        _id: candidate._id,
        isActive: true,
        reservations: { $not: { $elemMatch: overlapFilter(start, end, now) } },
      },
      { $push: { reservations: { booking: bookingId, startTime: start, endTime: end, holdExpiresAt } } },
      { returnDocument: 'after', projection: { slotNumber: 1 } },
    );
    if (locked) return locked;
  }
  return null;
};

const releaseReservation = (booking) => ParkingSlot.updateOne(
  { _id: booking.slot },
  { $pull: { reservations: { booking: booking._id } } },
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const populateBooking = (query) => query
  .populate('parking', 'name address location photos hourlyPrice dailyPrice openingTime closingTime isOpen24Hours')
  .populate('user', 'name email phone')
  .populate('payment', 'status amount currency provider razorpayOrderId razorpayPaymentId method paidAt refund receiptNumber');

const findBookingFull = (id) => populateBooking(Booking.findById(id));

const publishBookingChange = (booking) => {
  const payload = {
    bookingId: String(booking._id),
    bookingCode: booking.bookingCode,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    approvalStatus: booking.approvalStatus,
    parkingId: String(booking.parking?._id || booking.parking),
    updatedAt: new Date(),
  };
  emitTo(rooms.user(booking.user?._id || booking.user), 'booking:updated', payload);
  emitTo(rooms.owner(booking.owner), 'booking:updated', payload);
  emitTo(rooms.admins, 'booking:updated', payload);
  broadcastAvailability(booking.parking?._id || booking.parking);
};

const qrPayload = (booking) => `PARKBAY:${booking.qrToken}`;

const bookingSummaryHtml = (booking, parkingName) => `
<table style="width:100%;border-collapse:collapse;font-size:14px">
${[
    ['Booking ID', booking.bookingCode],
    ['Parking', parkingName],
    ['Slot', booking.slotNumber],
    ['Arrival', formatDateTime(booking.startTime)],
    ['Departure', formatDateTime(booking.endTime)],
    ['Vehicle', `${booking.vehicleNumber} (${booking.vehicleType})`],
    ['Amount', formatMoney(booking.amount)],
  ].map(([label, value]) => `<tr><td style="padding:6px 0;color:#69756c">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:700">${escapeHtml(value)}</td></tr>`).join('')}
</table>`;

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

const createCheckout = async (user, input) => {
  const parking = await Parking.findById(input.parkingId);
  if (!parking || parking.status !== 'approved') throw new AppError(404, 'This parking location is not available.');
  if (!parking.isAcceptingBookings) throw new AppError(409, 'This parking location is not accepting bookings right now.');
  if (!parking.vehicleTypes.includes(input.vehicleType)) {
    throw new AppError(400, `This parking accepts: ${parking.vehicleTypes.join(', ')}.`);
  }

  const start = new Date(input.startTime);
  const end = new Date(input.endTime);
  const cost = quote(parking, start, end);
  if (cost.amount < 1) throw new AppError(400, 'The booking amount is below the minimum payable amount.');

  const offline = input.paymentMethod === 'offline';
  if (offline && parking.acceptsOfflinePayment === false) {
    throw new AppError(400, 'This parking accepts online payment only.', 'OFFLINE_NOT_ACCEPTED');
  }
  // Fail fast if the gateway is not configured, before reserving anything.
  if (!offline) razorpay.assertReady();

  const now = new Date();
  if (offline) {
    // Unpaid reservations cost the customer nothing, so cap how many they can hold.
    const unpaid = await Booking.countDocuments({
      user: user._id, paymentMethod: 'offline', paymentStatus: 'unpaid', status: { $in: ['pending', 'confirmed'] },
    });
    if (unpaid >= env.booking.maxUnpaidOfflineBookings) {
      throw new AppError(409, `You already have ${unpaid} pay-at-parking bookings awaiting payment. Pay or cancel one, or pay online.`, 'OFFLINE_LIMIT');
    }
  }
  const vehicleClash = await Booking.exists({
    vehicleNumber: input.vehicleNumber,
    startTime: { $lt: end },
    endTime: { $gt: start },
    $or: [
      { status: { $in: ['confirmed', 'active'] } },
      { status: 'pending', paymentStatus: 'paid' },
      { status: 'pending', holdExpiresAt: { $gt: now } },
      { status: 'pending', paymentMethod: 'offline' },
    ],
  });
  if (vehicleClash) {
    throw new AppError(409, 'This vehicle already has a booking that overlaps the selected time.', 'VEHICLE_OVERLAP');
  }

  // Online: a short checkout hold. Offline: a firm reservation (released by the
  // no-show job if the vehicle does not arrive within the check-in grace period).
  const holdExpiresAt = offline ? null : new Date(now.getTime() + env.booking.holdMinutes * MINUTE);
  const needsApproval = offline && !parking.autoApproveBookings;
  const booking = new Booking({
    bookingCode: generateBookingCode(now),
    user: user._id,
    parking: parking._id,
    owner: parking.owner,
    startTime: start,
    endTime: end,
    vehicleType: input.vehicleType,
    vehicleNumber: input.vehicleNumber,
    pricing: {
      hourlyPrice: cost.hourlyPrice,
      dailyPrice: cost.dailyPrice,
      days: cost.days,
      extraHours: cost.extraHours,
      billedHours: cost.billedHours,
    },
    amount: cost.amount,
    currency: env.currency,
    status: offline && !needsApproval ? 'confirmed' : 'pending',
    approvalStatus: needsApproval ? 'awaiting' : 'not_required',
    paymentStatus: 'unpaid',
    paymentMethod: offline ? 'offline' : 'online',
    qrToken: offline ? randomToken(24) : null,
    holdExpiresAt,
  });
  await booking.validate();

  const slot = await lockSlot({
    parkingId: parking._id,
    slotId: input.slotId,
    vehicleType: input.vehicleType,
    start,
    end,
    bookingId: booking._id,
    holdExpiresAt,
  });
  if (!slot) {
    throw new AppError(409, input.slotId
      ? 'That slot was just taken for this time. Please choose another slot.'
      : 'No slots are available for the selected time. Try a different time.', 'NO_AVAILABILITY');
  }
  booking.slot = slot._id;
  booking.slotNumber = slot.slotNumber;

  let payment = null;
  if (offline) {
    try {
      await booking.save();
      payment = await Payment.create({
        booking: booking._id,
        user: user._id,
        owner: parking.owner,
        parking: parking._id,
        receiptNumber: `RCPT-${booking.bookingCode.slice(3)}`,
        amount: cost.amount,
        currency: env.currency,
        provider: 'offline',
        method: 'pay_at_parking',
      });
      booking.payment = payment._id;
      await booking.save();
    } catch (error) {
      await releaseReservation(booking);
      await Booking.deleteOne({ _id: booking._id });
      if (payment) await Payment.deleteOne({ _id: payment._id });
      throw error;
    }
    await announceOfflineBooking(booking, parking);
    publishBookingChange(booking);
    return { booking: await findBookingFull(booking._id), payment };
  }

  try {
    await booking.save();
    const order = await razorpay.createOrder({
      amountPaise: toPaise(cost.amount),
      receipt: booking.bookingCode,
      notes: { bookingId: String(booking._id), bookingCode: booking.bookingCode },
    });
    payment = await Payment.create({
      booking: booking._id,
      user: user._id,
      owner: parking.owner,
      parking: parking._id,
      receiptNumber: `RCPT-${booking.bookingCode.slice(3)}`,
      amount: cost.amount,
      currency: env.currency,
      razorpayOrderId: order.id,
    });
    booking.payment = payment._id;
    await booking.save();
  } catch (error) {
    await releaseReservation(booking);
    await Booking.deleteOne({ _id: booking._id });
    if (payment) await Payment.deleteOne({ _id: payment._id });
    throw error;
  }

  broadcastAvailability(parking._id);
  return { booking: await findBookingFull(booking._id), payment };
};

const getCheckoutDetails = (booking, payment, user) => ({
  keyId: env.razorpay.keyId,
  orderId: payment.razorpayOrderId,
  amount: toPaise(payment.amount),
  currency: payment.currency,
  name: 'ParkBay',
  description: `Parking booking ${booking.bookingCode}`,
  holdExpiresAt: booking.holdExpiresAt,
  prefill: { name: user.name, email: user.email, contact: user.phone },
});

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

const attemptRefund = async (paymentId) => {
  const payment = await Payment.findById(paymentId).populate('booking', 'bookingCode user');
  if (!payment || payment.status !== 'refund_pending' || payment.refund.status === 'processed') return payment;
  try {
    const refund = await razorpay.refundPayment(payment.razorpayPaymentId, toPaise(payment.refund.amount), {
      bookingCode: payment.booking?.bookingCode || '',
      reason: payment.refund.reason.slice(0, 200),
    });
    const processed = refund.status === 'processed';
    await Payment.updateOne({ _id: payment._id }, {
      $set: {
        'refund.id': refund.id,
        'refund.status': processed ? 'processed' : 'pending',
        'refund.error': '',
        ...(processed ? { status: 'refunded', 'refund.processedAt': new Date() } : {}),
      },
    });
    if (processed) await Booking.updateOne({ _id: payment.booking._id }, { $set: { paymentStatus: 'refunded' } });
  } catch (error) {
    await Payment.updateOne({ _id: payment._id }, { $set: { 'refund.status': 'failed', 'refund.error': error.message } });
  }
  return Payment.findById(payment._id);
};

/**
 * Starts a full refund for a paid booking. Safe to call more than once.
 */
const refundBooking = async (booking, reason) => {
  const now = new Date();
  const payment = await Payment.findOneAndUpdate(
    { booking: booking._id, status: 'paid' },
    {
      $set: {
        status: 'refund_pending',
        'refund.status': 'pending',
        'refund.amount': booking.amount,
        'refund.reason': reason,
        'refund.requestedAt': now,
      },
    },
    { returnDocument: 'after' },
  );
  if (!payment) return null;
  await Booking.updateOne({ _id: booking._id }, { $set: { paymentStatus: 'refund_pending', refundAmount: booking.amount } });
  const result = await attemptRefund(payment._id);
  notify(booking.user?._id || booking.user, {
    type: 'refund',
    title: 'Refund initiated',
    message: `A full refund of ${formatMoney(booking.amount)} for booking ${booking.bookingCode} has been initiated. It usually reaches your account within 5–7 working days.`,
    link: `/bookings/${booking._id}`,
    data: { bookingId: booking._id },
  }, { subject: `Refund initiated for ${booking.bookingCode}` });
  return result;
};

// ---------------------------------------------------------------------------
// Payment finalisation (shared by checkout callback and webhook)
// ---------------------------------------------------------------------------

const finalizePayment = async ({ orderId, paymentId, signature = null }) => {
  const payment = await Payment.findOne({ razorpayOrderId: orderId });
  if (!payment) throw new AppError(404, 'Payment order not found.');

  if (['paid', 'refund_pending', 'refunded'].includes(payment.status)) {
    return { booking: await findBookingFull(payment.booking), outcome: 'already_processed' };
  }

  // Never trust the browser: confirm the payment with Razorpay itself.
  const gatewayPayment = await razorpay.fetchPayment(paymentId);
  if (gatewayPayment.order_id !== orderId) throw new AppError(400, 'This payment does not belong to the booking order.');
  if (Number(gatewayPayment.amount) !== toPaise(payment.amount) || gatewayPayment.currency !== payment.currency) {
    throw new AppError(400, 'The paid amount does not match the booking amount.');
  }
  if (gatewayPayment.status === 'authorized') {
    await razorpay.capturePayment(paymentId, toPaise(payment.amount));
  } else if (gatewayPayment.status !== 'captured') {
    throw new AppError(400, `Payment is not complete (status: ${gatewayPayment.status}).`);
  }

  const paid = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['created', 'failed', 'cancelled'] } },
    {
      $set: {
        status: 'paid',
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
        method: gatewayPayment.method || '',
        paidAt: new Date(),
        failureReason: '',
      },
    },
    { returnDocument: 'after' },
  );
  if (!paid) {
    // Processed concurrently (e.g. webhook and browser callback at the same time).
    return { booking: await findBookingFull(payment.booking), outcome: 'already_processed' };
  }

  const pendingBooking = await Booking.findById(payment.booking);
  const parking = await Parking.findById(pendingBooking.parking).select('name autoApproveBookings owner');

  // Convert the checkout hold into a permanent reservation, but only while the
  // hold is still valid. If it lapsed, another customer may own the slot now.
  const now = new Date();
  const secured = await ParkingSlot.updateOne(
    { _id: pendingBooking.slot, reservations: { $elemMatch: { booking: pendingBooking._id, holdExpiresAt: { $gt: now } } } },
    { $set: { 'reservations.$[r].holdExpiresAt': null } },
    { arrayFilters: [{ 'r.booking': pendingBooking._id }] },
  );

  let booking = null;
  if (secured.modifiedCount === 1) {
    const needsApproval = parking && !parking.autoApproveBookings;
    booking = await Booking.findOneAndUpdate(
      { _id: pendingBooking._id, status: 'pending', paymentStatus: { $in: ['unpaid', 'failed'] } },
      {
        $set: {
          status: needsApproval ? 'pending' : 'confirmed',
          approvalStatus: needsApproval ? 'awaiting' : 'not_required',
          paymentStatus: 'paid',
          holdExpiresAt: null,
          qrToken: randomToken(24),
        },
      },
      { returnDocument: 'after' },
    );
  }

  if (!booking) {
    // Payment arrived after the hold expired or the booking was cancelled.
    await Booking.updateOne(
      { _id: pendingBooking._id, status: 'pending', paymentStatus: { $in: ['unpaid', 'failed'] } },
      { $set: { status: 'expired', holdExpiresAt: null } },
    );
    await Booking.updateOne({ _id: pendingBooking._id }, { $set: { paymentStatus: 'paid' } });
    await releaseReservation(pendingBooking);
    const lapsed = await Booking.findById(pendingBooking._id);
    await refundBooking(lapsed, 'Slot hold expired before the payment completed.');
    publishBookingChange(lapsed);
    throw new AppError(
      409,
      'Your slot hold expired before the payment completed. A full refund has been initiated automatically.',
      'HOLD_EXPIRED',
    );
  }

  await Booking.updateOne({ _id: booking._id }, { $set: { payment: paid._id } });
  const fullBooking = await findBookingFull(booking._id);
  const parkingName = parking?.name || 'your parking';

  if (booking.approvalStatus === 'awaiting') {
    notify(booking.user, {
      type: 'booking_pending_approval',
      title: 'Payment received — awaiting approval',
      message: `We received ${formatMoney(booking.amount)} for ${booking.bookingCode} at ${parkingName}. The parking owner will confirm it shortly; you'll get a full refund if it is declined.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    }, { subject: `Payment received for ${booking.bookingCode}` });
  } else {
    const qrPng = await QRCode.toBuffer(qrPayload(booking), { width: 320, margin: 1 });
    notify(booking.user, {
      type: 'booking_confirmed',
      title: 'Booking confirmed',
      message: `Your booking ${booking.bookingCode} at ${parkingName} (slot ${booking.slotNumber}) is confirmed. Payment of ${formatMoney(booking.amount)} received.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    }, {
      subject: `Booking confirmed: ${booking.bookingCode}`,
      extraHtml: `${bookingSummaryHtml(booking, parkingName)}<p style="margin-top:18px">Show this QR code at the entrance:</p><img src="cid:booking-qr" alt="Booking QR code" width="200" height="200"/>`,
      attachments: [{ filename: `${booking.bookingCode}.png`, content: qrPng, cid: 'booking-qr' }],
    });
  }
  notify(booking.user, {
    type: 'payment_success',
    title: 'Payment successful',
    message: `Payment of ${formatMoney(booking.amount)} for ${booking.bookingCode} was verified.`,
    link: '/dashboard/payments',
    data: { bookingId: booking._id, paymentId: paid._id },
  });
  notify(booking.owner, {
    type: 'owner_new_booking',
    title: booking.approvalStatus === 'awaiting' ? 'New booking needs approval' : 'New booking',
    message: `${fullBooking.user?.name || 'A customer'} booked slot ${booking.slotNumber} at ${parkingName} for ${formatDateTime(booking.startTime)}.`,
    link: '/owner/bookings',
    data: { bookingId: booking._id },
  });
  publishBookingChange(booking);
  return { booking: fullBooking, outcome: 'paid' };
};

const recordPaymentFailure = async ({ orderId, paymentId, reason }) => {
  const payment = await Payment.findOneAndUpdate(
    { razorpayOrderId: orderId, status: 'created' },
    { $set: { status: 'failed', failureReason: String(reason || 'Payment failed.').slice(0, 300), ...(paymentId ? { razorpayPaymentId: paymentId } : {}) } },
    { returnDocument: 'after' },
  );
  if (payment) {
    await Booking.updateOne({ _id: payment.booking, paymentStatus: 'unpaid' }, { $set: { paymentStatus: 'failed' } });
    notify(payment.user, {
      type: 'payment_failed',
      title: 'Payment failed',
      message: `Your payment could not be completed: ${payment.failureReason} Your slot stays on hold for a few minutes so you can retry.`,
      link: `/bookings/${payment.booking}`,
      data: { bookingId: payment.booking },
    });
  }
  return payment;
};

// ---------------------------------------------------------------------------
// Lifecycle actions
// ---------------------------------------------------------------------------

const canManage = (booking, user) => ADMIN_ROLES.includes(user.role)
  || String(booking.owner) === String(user._id);

const cancelBooking = async (bookingId, user, reason = '') => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new AppError(404, 'Booking not found.');

  const isCustomer = String(booking.user) === String(user._id);
  const actor = user.role === 'admin' ? 'admin' : isCustomer ? 'customer' : 'owner';
  if (!isCustomer && !canManage(booking, user)) throw new AppError(403, 'You cannot cancel this booking.');
  if (!['pending', 'confirmed'].includes(booking.status)) {
    throw new AppError(400, `A ${booking.status} booking cannot be cancelled.`);
  }
  if (actor === 'customer' && booking.status === 'confirmed' && booking.paymentStatus === 'paid') {
    const cutoff = env.booking.cancellationCutoffMinutes;
    if (booking.startTime.getTime() - Date.now() < cutoff * MINUTE) {
      throw new AppError(400, `Bookings can be cancelled up to ${cutoff} minutes before arrival.`, 'CANCELLATION_WINDOW_CLOSED');
    }
  }

  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: booking.status, paymentStatus: booking.paymentStatus },
    {
      $set: {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: actor,
        cancellationReason: String(reason || '').slice(0, 300),
        holdExpiresAt: null,
        ...(actor === 'owner' && booking.approvalStatus === 'awaiting' ? { approvalStatus: 'rejected' } : {}),
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'This booking was just updated. Refresh and try again.');

  await releaseReservation(updated);
  if (updated.paymentStatus === 'paid') {
    await refundBooking(updated, `Cancelled by ${actor}${reason ? `: ${reason}` : ''}`);
  } else {
    await Payment.updateOne({ booking: updated._id, status: { $in: ['created', 'failed'] } }, { $set: { status: 'cancelled' } });
  }

  const parking = await Parking.findById(updated.parking).select('name');
  if (updated.paymentStatus === 'paid' || booking.status === 'confirmed' || actor !== 'customer') {
    notify(updated.user, {
      type: 'booking_cancelled',
      title: 'Booking cancelled',
      message: actor === 'customer'
        ? `You cancelled booking ${updated.bookingCode} at ${parking?.name}.`
        : `Booking ${updated.bookingCode} at ${parking?.name} was cancelled by the ${actor === 'admin' ? 'ParkBay team' : 'parking owner'}${reason ? ` (${reason})` : ''}.`,
      link: `/bookings/${updated._id}`,
      data: { bookingId: updated._id },
    }, { subject: `Booking cancelled: ${updated.bookingCode}` });
  }
  if (actor === 'customer' && booking.status === 'confirmed') {
    notify(updated.owner, {
      type: 'booking_cancelled',
      title: 'Booking cancelled by customer',
      message: `Booking ${updated.bookingCode} (slot ${updated.slotNumber}) at ${parking?.name} was cancelled. The slot is available again.`,
      link: '/owner/bookings',
      data: { bookingId: updated._id },
    });
  }
  publishBookingChange(updated);
  return findBookingFull(updated._id);
};

const approveBooking = async (bookingId, user) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new AppError(404, 'Booking not found.');
  if (!canManage(booking, user)) throw new AppError(403, 'You cannot manage this booking.');
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'pending', approvalStatus: 'awaiting', $or: [{ paymentStatus: 'paid' }, { paymentMethod: 'offline' }] },
    { $set: { status: 'confirmed', approvalStatus: 'approved' } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(400, 'Only paid or pay-at-parking bookings awaiting approval can be approved.');
  const parking = await Parking.findById(updated.parking).select('name');
  const qrPng = await QRCode.toBuffer(qrPayload(updated), { width: 320, margin: 1 });
  notify(updated.user, {
    type: 'booking_confirmed',
    title: 'Booking approved',
    message: `Your booking ${updated.bookingCode} at ${parking?.name} (slot ${updated.slotNumber}) has been approved by the owner.`,
    link: `/bookings/${updated._id}`,
    data: { bookingId: updated._id },
  }, {
    subject: `Booking confirmed: ${updated.bookingCode}`,
    extraHtml: `${bookingSummaryHtml(updated, parking?.name)}<p>Show this QR code at the entrance:</p><img src="cid:booking-qr" alt="Booking QR code" width="200" height="200"/>`,
    attachments: [{ filename: `${updated.bookingCode}.png`, content: qrPng, cid: 'booking-qr' }],
  });
  publishBookingChange(updated);
  return findBookingFull(updated._id);
};

// ---------------------------------------------------------------------------
// Pay at parking (offline payments) and overstay
// ---------------------------------------------------------------------------

const PAY_METHOD_LABEL = { cash: 'cash', upi: 'UPI', card: 'card' };

const announceOfflineBooking = async (booking, parking) => {
  const due = formatMoney(booking.amount);
  const grace = env.booking.checkInGraceMinutes;
  if (booking.approvalStatus === 'awaiting') {
    notify(booking.user, {
      type: 'booking_pending_approval',
      title: 'Reservation awaiting approval',
      message: `Your reservation ${booking.bookingCode} at ${parking.name} is waiting for the owner's approval. You will pay ${due} at the parking.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    }, { subject: `Reservation received: ${booking.bookingCode}` });
  } else {
    const qrPng = await QRCode.toBuffer(qrPayload(booking), { width: 320, margin: 1 });
    notify(booking.user, {
      type: 'booking_confirmed',
      title: 'Booking confirmed — pay at parking',
      message: `Slot ${booking.slotNumber} at ${parking.name} is reserved (${booking.bookingCode}). Pay ${due} at the counter by cash, UPI or card. Check in within ${grace} minutes of your arrival time or the slot is released.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    }, {
      subject: `Booking confirmed: ${booking.bookingCode} (pay at parking)`,
      extraHtml: `${bookingSummaryHtml(booking, parking.name)}<p style="margin-top:18px">Show this QR code at the entrance and pay ${escapeHtml(due)} at the counter:</p><img src="cid:booking-qr" alt="Booking QR code" width="200" height="200"/>`,
      attachments: [{ filename: `${booking.bookingCode}.png`, content: qrPng, cid: 'booking-qr' }],
    });
  }
  notify(booking.owner, {
    type: 'owner_new_booking',
    title: booking.approvalStatus === 'awaiting' ? 'New pay-at-parking booking needs approval' : 'New pay-at-parking booking',
    message: `Slot ${booking.slotNumber} at ${parking.name} for ${formatDateTime(booking.startTime)}. Collect ${due} at the counter (${booking.vehicleNumber}).`,
    link: '/owner/bookings',
    data: { bookingId: booking._id },
  });
};

// Minutes past the booked departure, charged per started hour once the grace period is over.
const overstayFor = async (booking, now = new Date()) => {
  const lateMs = now.getTime() - new Date(booking.endTime).getTime();
  if (lateMs <= env.booking.overstayGraceMinutes * MINUTE) return { minutes: 0, charge: 0 };
  const minutes = Math.ceil(lateMs / MINUTE);
  let hourly = booking.pricing?.hourlyPrice;
  if (!hourly) hourly = (await Parking.findById(booking.parking).select('hourlyPrice').lean())?.hourlyPrice || 0;
  return { minutes, charge: Math.ceil(minutes / 60) * hourly };
};

const amountDue = async (booking, now = new Date()) => {
  const overstay = await overstayFor(booking, now);
  return {
    amount: booking.amount,
    overstayMinutes: overstay.minutes,
    overstayCharge: overstay.charge,
    total: booking.amount + overstay.charge,
  };
};

// The owner records money received at the counter for a pay-at-parking booking.
const collectOfflinePayment = async (bookingId, user, method) => {
  const booking = await Booking.findById(bookingId);
  if (!booking || !canManage(booking, user)) throw new AppError(404, 'Booking not found.');
  if (booking.paymentMethod !== 'offline') throw new AppError(400, 'This booking was paid online.');
  if (booking.paymentStatus === 'paid') throw new AppError(400, 'Payment for this booking was already collected.', 'ALREADY_PAID');
  if (!['confirmed', 'active'].includes(booking.status)) {
    throw new AppError(400, `Payment can be collected only for confirmed or parked vehicles (this booking is ${booking.status}).`);
  }
  const now = new Date();
  const due = await amountDue(booking, now);
  const payment = await Payment.findOneAndUpdate(
    { booking: booking._id, provider: 'offline', status: 'created' },
    { $set: { status: 'paid', amount: due.total, method, paidAt: now, collectedBy: user._id } },
    { returnDocument: 'after' },
  );
  if (!payment) throw new AppError(409, 'This payment was just recorded. Refresh and try again.');
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, paymentStatus: 'unpaid' },
    { $set: { paymentStatus: 'paid', payment: payment._id, overstayMinutes: due.overstayMinutes, overstayCharge: due.overstayCharge } },
    { returnDocument: 'after' },
  );
  notify(booking.user, {
    type: 'payment_success',
    title: 'Payment received at parking',
    message: `${formatMoney(due.total)} paid by ${PAY_METHOD_LABEL[method]} for ${booking.bookingCode}${due.overstayCharge ? ` (includes ${formatMoney(due.overstayCharge)} overstay)` : ''}. Your receipt is in Payment history.`,
    link: '/dashboard/payments',
    data: { bookingId: booking._id, paymentId: payment._id },
  });
  publishBookingChange(updated);
  return { booking: await findBookingFull(booking._id), payment, due };
};

const checkIn = async (booking, user) => {
  if (!canManage(booking, user)) throw new AppError(403, 'You cannot manage this booking.');
  if (booking.status !== 'confirmed') throw new AppError(400, `Only confirmed bookings can check in (this one is ${booking.status}).`);
  const now = new Date();
  if (now.getTime() < booking.startTime.getTime() - env.booking.checkInGraceMinutes * MINUTE) {
    throw new AppError(400, `Too early: check-in opens ${env.booking.checkInGraceMinutes} minutes before ${formatDateTime(booking.startTime)}.`);
  }
  if (now >= booking.endTime) throw new AppError(400, 'This booking has already ended.');
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'confirmed' },
    { $set: { status: 'active', checkedInAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'This booking was just updated. Refresh and try again.');
  notify(updated.user, {
    type: 'slot_update',
    title: 'Checked in',
    message: `You're checked in at slot ${updated.slotNumber}. Booking ${updated.bookingCode} is now active.`,
    link: `/bookings/${updated._id}`,
    data: { bookingId: updated._id },
  });
  publishBookingChange(updated);
  return findBookingFull(updated._id);
};

const checkOut = async (booking, user) => {
  if (!canManage(booking, user)) throw new AppError(403, 'You cannot manage this booking.');
  if (booking.status !== 'active') throw new AppError(400, `Only active bookings can check out (this one is ${booking.status}).`);
  if (booking.paymentMethod === 'offline' && booking.paymentStatus !== 'paid') {
    const due = await amountDue(booking);
    throw new AppError(409, `Collect ${formatMoney(due.total)} at the counter before checking out.`, 'PAYMENT_DUE', {
      ...due, bookingId: String(booking._id), bookingCode: booking.bookingCode, vehicleNumber: booking.vehicleNumber, slotNumber: booking.slotNumber,
    });
  }
  const now = new Date();
  // Offline bookings already settled overstay when the payment was collected.
  const overstay = booking.paymentMethod === 'offline' ? null : await overstayFor(booking, now);
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'active' },
    { $set: { status: 'completed', checkedOutAt: now, ...(overstay ? { overstayMinutes: overstay.minutes, overstayCharge: overstay.charge } : {}) } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'This booking was just updated. Refresh and try again.');
  await releaseReservation(updated);
  notify(updated.user, {
    type: 'slot_update',
    title: 'Thanks for parking with ParkBay',
    message: `Booking ${updated.bookingCode} is complete. Tell others how it went by leaving a review.`,
    link: `/bookings/${updated._id}`,
    data: { bookingId: updated._id },
  });
  publishBookingChange(updated);
  return findBookingFull(updated._id);
};

const scanTicket = async (rawCode, user) => {
  const token = String(rawCode || '').trim().replace(/^PARKBAY:/, '');
  if (!/^[a-f0-9]{48}$/.test(token)) throw new AppError(400, 'This is not a valid ParkBay ticket.');
  const booking = await Booking.findOne({ qrToken: token });
  if (!booking) throw new AppError(404, 'No booking matches this ticket.');
  if (!canManage(booking, user)) throw new AppError(403, 'This ticket belongs to a different parking location.');
  if (booking.status === 'confirmed') return { action: 'checked_in', booking: await checkIn(booking, user) };
  if (booking.status === 'active') return { action: 'checked_out', booking: await checkOut(booking, user) };
  throw new AppError(400, `This ticket cannot be used: the booking is ${booking.status}.`);
};

// ---------------------------------------------------------------------------
// Scheduled jobs
// ---------------------------------------------------------------------------

const expireCheckoutHolds = async () => {
  const now = new Date();
  const candidates = await Booking.find({ status: 'pending', paymentStatus: { $in: ['unpaid', 'failed'] }, holdExpiresAt: { $lte: now } })
    .select('_id').limit(200).lean();
  for (const { _id } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const booking = await Booking.findOneAndUpdate(
      { _id, status: 'pending', paymentStatus: { $in: ['unpaid', 'failed'] }, holdExpiresAt: { $lte: now } },
      { $set: { status: 'expired', holdExpiresAt: null } },
      { returnDocument: 'after' },
    );
    if (!booking) continue;
    // eslint-disable-next-line no-await-in-loop
    await releaseReservation(booking);
    // eslint-disable-next-line no-await-in-loop
    await Payment.updateOne({ booking: booking._id, status: { $in: ['created', 'failed'] } }, { $set: { status: 'cancelled' } });
    notify(booking.user, {
      type: 'booking_expired',
      title: 'Slot hold released',
      message: `Booking ${booking.bookingCode} expired because payment was not completed in time. The slot has been released.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    });
    publishBookingChange(booking);
  }
  return candidates.length;
};

const expireNoShows = async () => {
  const now = new Date();
  const graceCutoff = new Date(now.getTime() - env.booking.checkInGraceMinutes * MINUTE);
  const due = {
    status: 'confirmed',
    $or: [
      { endTime: { $lte: now } },
      // Pay-at-parking bookings hold a slot for free, so release them soon after a no-show.
      { paymentMethod: 'offline', paymentStatus: 'unpaid', startTime: { $lte: graceCutoff } },
    ],
  };
  const candidates = await Booking.find(due).select('_id').limit(200).lean();
  for (const { _id } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const booking = await Booking.findOneAndUpdate(
      { _id, ...due },
      { $set: { status: 'expired' } },
      { returnDocument: 'after' },
    );
    if (!booking) continue;
    // eslint-disable-next-line no-await-in-loop
    await releaseReservation(booking);
    const releasedEarly = booking.paymentMethod === 'offline' && booking.paymentStatus === 'unpaid';
    // eslint-disable-next-line no-await-in-loop
    if (releasedEarly) await Payment.updateOne({ booking: booking._id, status: 'created' }, { $set: { status: 'cancelled' } });
    notify(booking.user, {
      type: 'booking_expired',
      title: 'Booking expired',
      message: releasedEarly
        ? `Booking ${booking.bookingCode} was released because the vehicle did not check in within ${env.booking.checkInGraceMinutes} minutes of the arrival time.`
        : `Booking ${booking.bookingCode} ended without a check-in and has been marked as expired.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    });
    publishBookingChange(booking);
  }
  return candidates.length;
};

const cancelUnapprovedBookings = async () => {
  const now = new Date();
  const candidates = await Booking.find({ status: 'pending', approvalStatus: 'awaiting', startTime: { $lte: now }, $or: [{ paymentStatus: 'paid' }, { paymentMethod: 'offline' }] })
    .select('_id').limit(100).lean();
  for (const { _id } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const booking = await Booking.findOneAndUpdate(
      { _id, status: 'pending', approvalStatus: 'awaiting' },
      { $set: { status: 'cancelled', approvalStatus: 'rejected', cancelledAt: now, cancelledBy: 'system', cancellationReason: 'Not approved before arrival time.' } },
      { returnDocument: 'after' },
    );
    if (!booking) continue;
    // eslint-disable-next-line no-await-in-loop
    await releaseReservation(booking);
    // eslint-disable-next-line no-await-in-loop
    await refundBooking(booking, 'Not approved by the parking owner before arrival time.');
    publishBookingChange(booking);
  }
  return candidates.length;
};

const sendReminders = async () => {
  const now = new Date();
  const horizon = new Date(now.getTime() + env.booking.reminderMinutes * MINUTE);
  const candidates = await Booking.find({
    status: 'confirmed',
    reminderSentAt: null,
    startTime: { $gt: now, $lte: horizon },
  }).select('_id').limit(200).lean();
  for (const { _id } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const booking = await Booking.findOneAndUpdate(
      { _id, reminderSentAt: null, status: 'confirmed' },
      { $set: { reminderSentAt: now } },
      { returnDocument: 'after' },
    ).populate('parking', 'name address');
    if (!booking) continue;
    const address = [booking.parking?.address?.line1, booking.parking?.address?.city].filter(Boolean).join(', ');
    notify(booking.user, {
      type: 'booking_reminder',
      title: 'Upcoming reservation',
      message: `Reminder: your parking at ${booking.parking?.name} (${address}), slot ${booking.slotNumber}, starts at ${formatDateTime(booking.startTime)}.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    }, { subject: `Reminder: parking at ${formatDateTime(booking.startTime)}` });
  }
  return candidates.length;
};

// "Your parking time ends soon" for vehicles that are currently parked.
const sendEndingSoonReminders = async () => {
  const now = new Date();
  const horizon = new Date(now.getTime() + env.booking.endingSoonMinutes * MINUTE);
  const candidates = await Booking.find({ status: 'active', endReminderSentAt: null, endTime: { $gt: now, $lte: horizon } })
    .select('_id').limit(200).lean();
  for (const { _id } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const booking = await Booking.findOneAndUpdate(
      { _id, status: 'active', endReminderSentAt: null },
      { $set: { endReminderSentAt: now } },
      { returnDocument: 'after' },
    ).populate('parking', 'name hourlyPrice');
    if (!booking) continue;
    notify(booking.user, {
      type: 'booking_reminder',
      title: 'Parking time ends soon',
      message: `Your parking at ${booking.parking?.name} (slot ${booking.slotNumber}) ends at ${formatDateTime(booking.endTime)}. After a ${env.booking.overstayGraceMinutes}-minute grace period, overstay is charged ${formatMoney(booking.parking?.hourlyPrice)} per started hour.`,
      link: `/bookings/${booking._id}`,
      data: { bookingId: booking._id },
    });
  }
  return candidates.length;
};

module.exports = {
  quote,
  assertBookingWindow,
  createCheckout,
  getCheckoutDetails,
  finalizePayment,
  recordPaymentFailure,
  refundBooking,
  attemptRefund,
  cancelBooking,
  approveBooking,
  checkIn,
  checkOut,
  scanTicket,
  releaseReservation,
  findBookingFull,
  publishBookingChange,
  qrPayload,
  canManage,
  expireCheckoutHolds,
  expireNoShows,
  cancelUnapprovedBookings,
  sendReminders,
  sendEndingSoonReminders,
  collectOfflinePayment,
  amountDue,
};
