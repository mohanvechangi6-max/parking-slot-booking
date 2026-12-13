const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const { publishParkingChanges } = require('../utils/parkingEvents');
const { calculateParkingFee } = require('../utils/pricing');

const activeStatuses = ['pending', 'confirmed'];
const paymentExpiryMilliseconds = 15 * 60 * 1000;

const isValidDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());

const getDateRange = (startTime, endTime) => {
  const start = new Date(startTime);
  const end = new Date(endTime);

  if (!isValidDate(start) || !isValidDate(end) || end <= start) {
    return null;
  }

  return { start, end };
};

const handleBookingError = (error, res) => {
  if (error.name === 'ValidationError' || error.name === 'CastError' || error.code === 11000) {
    return res.status(400).json({ success: false, message: error.message });
  }

  return res.status(500).json({ success: false, message: 'Server error.' });
};

const hasOverlap = async (slotId, startTime, endTime, excludeBookingId) => {
  const filter = {
    slot: slotId,
    status: { $in: activeStatuses },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };

  if (excludeBookingId) {
    filter._id = { $ne: excludeBookingId };
  }

  return Boolean(await Booking.exists(filter));
};

const isOwnerOrAdmin = (booking, user) => {
  if (user.role === 'admin') {
    return true;
  }

  const bookingUserId = booking.user && (booking.user._id || booking.user);
  return bookingUserId && bookingUserId.toString() === user._id.toString();
};

const createBooking = async (req, res) => {
  try {
    const { slot: slotId, startTime, endTime, vehicleType, vehicleNumber, paymentMethod } = req.body;
    const dateRange = getDateRange(startTime, endTime);

    if (!slotId || !dateRange) {
      return res.status(400).json({
        success: false,
        message: 'A valid slot, start time, and end time are required.',
      });
    }
    if (dateRange.start <= new Date()) {
      return res.status(400).json({ success: false, message: 'A booking must start in the future.' });
    }

    if (!mongoose.isValidObjectId(slotId)) {
      return res.status(400).json({ success: false, message: 'Invalid parking slot ID.' });
    }

    const slot = await ParkingSlot.findById(slotId);

    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    if (!slot.isActive) {
      return res.status(400).json({ success: false, message: 'Parking slot is not active.' });
    }

    if (await hasOverlap(slot._id, dateRange.start, dateRange.end)) {
      return res.status(400).json({
        success: false,
        message: 'Parking slot is already booked for that time window.',
      });
    }

    const totalFee = calculateParkingFee(
      dateRange.start,
      dateRange.end,
      slot.pricePerHour,
      slot.peakPeriods,
    );
    const booking = await Booking.create({
      user: req.user._id,
      slot: slot._id,
      startTime: dateRange.start,
      endTime: dateRange.end,
      status: 'pending',
      totalFee,
      basePricePerHour: slot.pricePerHour,
      peakPeriods: slot.peakPeriods,
      paymentExpiresAt: new Date(Date.now() + paymentExpiryMilliseconds),
      vehicleType,
      vehicleNumber,
      paymentMethod,
      paymentStatus: 'pending',
    });

    const reservation = await ParkingSlot.findOneAndUpdate(
      {
        _id: slot._id,
        isActive: true,
        reservations: {
          $not: {
            $elemMatch: {
              startTime: { $lt: dateRange.end },
              endTime: { $gt: dateRange.start },
            },
          },
        },
      },
      {
        $push: {
          reservations: {
            booking: booking._id,
            startTime: dateRange.start,
            endTime: dateRange.end,
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (!reservation) {
      await booking.deleteOne();
      return res.status(400).json({
        success: false,
        message: 'Parking slot is already booked for that time window.',
      });
    }

    const bookingWithSlot = await Booking.findById(booking._id)
      .populate('slot', 'slotNumber location pricePerHour');
    publishParkingChanges(req, bookingWithSlot, slot.location);

    return res.status(201).json({ success: true, booking: bookingWithSlot });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const getBookings = async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 100);
    const filter = {};

    const [bookings, total] = await Promise.all([
      Booking.find(filter)
        .populate('user', 'name email role')
        .populate('slot', 'slotNumber location pricePerHour')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Booking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: bookings.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      bookings,
    });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const getMyBookings = async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 100);
    const filter = { user: req.user._id };

    const [bookings, total] = await Promise.all([
      Booking.find(filter)
        .populate('slot', 'slotNumber location pricePerHour')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Booking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: bookings.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      bookings,
    });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const getBookingById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const booking = await Booking.findById(req.params.id)
      .populate('user', 'name email role')
      .populate('slot', 'slotNumber location pricePerHour');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (!isOwnerOrAdmin(booking, req.user)) {
      return res.status(403).json({ success: false, message: 'You cannot access this booking.' });
    }

    return res.status(200).json({ success: true, booking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const updateBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const booking = await Booking.findById(req.params.id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (!isOwnerOrAdmin(booking, req.user)) {
      return res.status(403).json({ success: false, message: 'You cannot update this booking.' });
    }

    const timesChanged = req.body.startTime !== undefined || req.body.endTime !== undefined;
    if (req.body.status !== undefined && req.body.status !== 'cancelled') {
      return res.status(400).json({ success: false, message: 'Use the payment, check-in, and checkout actions to change booking status.' });
    }
    if (req.body.status === 'cancelled' && timesChanged) {
      return res.status(400).json({ success: false, message: 'Cancel the booking separately from changing its time.' });
    }
    if (
      (timesChanged || req.body.status === 'cancelled')
      && ['completed', 'cancelled', 'expired'].includes(booking.status)
    ) {
      return res.status(400).json({ success: false, message: 'This booking can no longer be changed.' });
    }
    if (timesChanged && booking.entryTime) {
      return res.status(400).json({ success: false, message: 'A booking cannot be rescheduled after vehicle entry.' });
    }
    if (req.body.status === 'cancelled' && booking.entryTime) {
      return res.status(400).json({ success: false, message: 'A vehicle that has entered must check out instead of cancelling.' });
    }

    if (req.body.status === 'cancelled') {
      const cancelledBooking = await Booking.findOneAndUpdate(
        {
          _id: booking._id,
          status: { $in: ['pending', 'confirmed'] },
          entryTime: null,
        },
        { $set: { status: 'cancelled', paymentExpiresAt: null } },
        { returnDocument: 'after' },
      );
      if (!cancelledBooking) {
        return res.status(400).json({ success: false, message: 'This booking can no longer be cancelled.' });
      }
      if (cancelledBooking.paymentStatus === 'paid') {
        await Booking.updateOne(
          { _id: cancelledBooking._id, status: 'cancelled', paymentStatus: 'paid' },
          { $set: { refundStatus: 'pending' } },
        );
      }
      await ParkingSlot.updateOne(
        { _id: cancelledBooking.slot },
        { $pull: { reservations: { booking: cancelledBooking._id } } },
      );
      const updatedBooking = await Booking.findById(cancelledBooking._id)
        .populate('slot', 'slotNumber location pricePerHour');
      publishParkingChanges(req, updatedBooking, updatedBooking.slot.location);
      return res.status(200).json({ success: true, booking: updatedBooking });
    }

    if (timesChanged) {
      const dateRange = getDateRange(
        req.body.startTime === undefined ? booking.startTime : req.body.startTime,
        req.body.endTime === undefined ? booking.endTime : req.body.endTime,
      );

      if (!dateRange) {
        return res.status(400).json({
          success: false,
          message: 'A valid start time and end time are required.',
        });
      }
      if (dateRange.start <= new Date()) {
        return res.status(400).json({ success: false, message: 'A rescheduled booking must start in the future.' });
      }

      if (await hasOverlap(booking.slot, dateRange.start, dateRange.end, booking._id)) {
        return res.status(400).json({
          success: false,
          message: 'Parking slot is already booked for that time window.',
        });
      }

      booking.startTime = dateRange.start;
      booking.endTime = dateRange.end;
      const slot = await ParkingSlot.findById(booking.slot);
      if (!slot) {
        return res.status(404).json({ success: false, message: 'Parking slot not found.' });
      }
      booking.totalFee = calculateParkingFee(
        dateRange.start,
        dateRange.end,
        slot.pricePerHour,
        slot.peakPeriods,
      );
      booking.basePricePerHour = slot.pricePerHour;
      booking.peakPeriods = slot.peakPeriods;
    }

    await booking.save();
    const updatedBooking = await Booking.findById(booking._id)
      .populate('slot', 'slotNumber location pricePerHour');
    publishParkingChanges(req, updatedBooking, updatedBooking.slot.location);
    return res.status(200).json({ success: true, booking: updatedBooking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const deleteBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const booking = await Booking.findById(req.params.id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (!isOwnerOrAdmin(booking, req.user)) {
      return res.status(403).json({ success: false, message: 'You cannot delete this booking.' });
    }
    if (
      booking.entryTime
      || booking.paymentStatus !== 'pending'
      || ['completed', 'cancelled', 'expired'].includes(booking.status)
    ) {
      return res.status(400).json({ success: false, message: 'Paid or completed bookings must remain in the booking history.' });
    }

    await booking.deleteOne();
    await ParkingSlot.updateOne(
      { _id: booking.slot },
      { $pull: { reservations: { booking: booking._id } } },
    );
    publishParkingChanges(req, booking, booking.slot?.location);
    return res.status(200).json({ success: true, message: 'Booking deleted.' });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const checkoutBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const booking = await Booking.findById(req.params.id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (!isOwnerOrAdmin(booking, req.user)) {
      return res.status(403).json({ success: false, message: 'You cannot check out this booking.' });
    }

    if (booking.status === 'completed' || booking.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'This booking cannot be checked out.' });
    }
    if (booking.status === 'expired' || booking.paymentStatus !== 'paid') {
      return res.status(400).json({ success: false, message: 'Payment must be confirmed before checkout.' });
    }

    if (!booking.entryTime) {
      return res.status(400).json({ success: false, message: 'Vehicle entry must be recorded before checkout.' });
    }

    const checkoutTime = new Date();
    const parkingStart = booking.entryTime;
    if (checkoutTime <= parkingStart) {
      return res.status(400).json({ success: false, message: 'Checkout must happen after vehicle entry.' });
    }

    const slot = await ParkingSlot.findById(booking.slot);
    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    const totalFee = calculateParkingFee(
      parkingStart,
      checkoutTime,
      booking.basePricePerHour ?? slot.pricePerHour,
      booking.peakPeriods,
    );
    const completedBooking = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        status: 'confirmed',
        paymentStatus: 'paid',
        entryTime: parkingStart,
        exitTime: null,
      },
      {
        $set: {
          totalFee,
          status: 'completed',
          exitTime: checkoutTime,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate('slot', 'slotNumber location pricePerHour');
    if (!completedBooking) {
      return res.status(400).json({ success: false, message: 'This booking has already been checked out or changed.' });
    }
    await ParkingSlot.updateOne(
      { _id: booking.slot },
      { $pull: { reservations: { booking: booking._id } } },
    );
    publishParkingChanges(req, completedBooking, completedBooking.slot.location);

    return res.status(200).json({ success: true, booking: completedBooking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const checkInBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }
    if (!isOwnerOrAdmin(booking, req.user)) {
      return res.status(403).json({ success: false, message: 'You cannot update this booking.' });
    }
    if (['completed', 'cancelled'].includes(booking.status)) {
      return res.status(400).json({ success: false, message: 'This booking cannot be checked in.' });
    }
    if (booking.status === 'expired' || booking.paymentStatus !== 'paid') {
      return res.status(400).json({ success: false, message: 'Payment must be confirmed before vehicle entry.' });
    }

    if (booking.entryTime) {
      return res.status(400).json({ success: false, message: 'Vehicle entry has already been recorded.' });
    }
    const now = new Date();
    if (now < booking.startTime) {
      return res.status(400).json({ success: false, message: 'Vehicle entry cannot be recorded before the booking starts.' });
    }
    const enteredBooking = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        status: 'confirmed',
        paymentStatus: 'paid',
        entryTime: null,
        startTime: { $lte: now },
      },
      { $set: { entryTime: now } },
      { returnDocument: 'after', runValidators: true },
    ).populate('slot', 'slotNumber location pricePerHour');
    if (!enteredBooking) {
      return res.status(400).json({ success: false, message: 'Entry was already recorded or this booking changed.' });
    }
    await ParkingSlot.updateOne(
      { _id: booking.slot, 'reservations.booking': booking._id },
      { $set: { 'reservations.$.endTime': new Date('9999-12-31T23:59:59.999Z') } },
    );
    publishParkingChanges(req, enteredBooking, enteredBooking.slot.location);
    return res.status(200).json({ success: true, booking: enteredBooking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const confirmPayment = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }
    const now = new Date();
    const booking = await Booking.findOneAndUpdate(
      {
        _id: req.params.id,
        status: 'pending',
        paymentStatus: 'pending',
        paymentExpiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'confirmed',
          paymentStatus: 'paid',
          paidAt: now,
          paymentExpiresAt: null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate('slot', 'slotNumber location pricePerHour');

    if (!booking) {
      return res.status(400).json({ success: false, message: 'Booking is no longer awaiting payment.' });
    }
    publishParkingChanges(req, booking, booking.slot.location);
    return res.status(200).json({ success: true, booking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const markRefunded = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }
    const booking = await Booking.findOneAndUpdate(
      {
        _id: req.params.id,
        status: 'cancelled',
        paymentStatus: 'paid',
        refundStatus: 'pending',
      },
      {
        $set: {
          paymentStatus: 'refunded',
          refundStatus: 'refunded',
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).populate('slot', 'slotNumber location pricePerHour');

    if (!booking) {
      return res.status(400).json({ success: false, message: 'This booking has no pending refund.' });
    }
    publishParkingChanges(req, booking, booking.slot.location);
    return res.status(200).json({ success: true, booking });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

const getBookingStats = async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(now);
    startOfWeek.setDate(startOfWeek.getDate() - 6);
    startOfWeek.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const bookings = await Booking.find({
      status: { $nin: ['cancelled', 'expired'] },
      paymentStatus: 'paid',
      paidAt: { $ne: null },
    }).select('totalFee paidAt status');
    const sumForPeriod = (startTime) => bookings.reduce((sum, booking) => (
      new Date(booking.paidAt) >= startTime ? sum + Number(booking.totalFee || 0) : sum
    ), 0);

    const [liveBookings, cancellations, occupiedSlots] = await Promise.all([
      Booking.countDocuments({ status: { $in: ['pending', 'confirmed'] } }),
      Booking.countDocuments({ status: 'cancelled' }),
      Booking.distinct('slot', {
        status: { $in: ['pending', 'confirmed'] },
        startTime: { $lte: now },
        endTime: { $gt: now },
      }),
    ]);

    return res.status(200).json({
      success: true,
      earnings: {
        daily: sumForPeriod(startOfToday),
        weekly: sumForPeriod(startOfWeek),
        monthly: sumForPeriod(startOfMonth),
      },
      liveBookings,
      cancellations,
      occupiedSlots: occupiedSlots.length,
    });
  } catch (error) {
    return handleBookingError(error, res);
  }
};

module.exports = {
  hasOverlap,
  createBooking,
  getBookings,
  getMyBookings,
  getBookingById,
  updateBooking,
  deleteBooking,
  checkoutBooking,
  checkInBooking,
  confirmPayment,
  markRefunded,
  getBookingStats,
};
