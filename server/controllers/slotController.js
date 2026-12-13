const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const { emitAvailabilityUpdate } = require('../utils/parkingEvents');
const { calculateParkingFee, parseTime } = require('../utils/pricing');

const isMissing = (value) => value === undefined || value === null || value === '';
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const validatePeakPeriods = (periods) => {
  if (!Array.isArray(periods) || periods.length > 8) {
    return 'Peak pricing must contain between zero and eight daily periods.';
  }
  const sortedPeriods = periods
    .map((period) => ({
      ...period,
      startMinute: parseTime(period.startTime),
      endMinute: parseTime(period.endTime),
      multiplier: Number(period.multiplier),
    }))
    .sort((first, second) => first.startMinute - second.startMinute);

  for (let index = 0; index < sortedPeriods.length; index += 1) {
    const period = sortedPeriods[index];
    if (
      period.startMinute === null
      || period.endMinute === null
      || period.endMinute <= period.startMinute
      || !Number.isFinite(period.multiplier)
      || period.multiplier < 1
      || period.multiplier > 10
    ) {
      return 'Enter valid daily peak hours and a multiplier between 1× and 10×.';
    }
    if (index > 0 && sortedPeriods[index - 1].endMinute > period.startMinute) {
      return 'Peak pricing periods cannot overlap.';
    }
  }

  return null;
};

const handleSlotError = (error, res) => {
  if (error.name === 'ValidationError' || error.code === 11000) {
    const message = error.code === 11000
      ? 'A slot with that slot number already exists.'
      : error.message;
    return res.status(400).json({ success: false, message });
  }

  return res.status(500).json({ success: false, message: 'Server error.' });
};

const createSlot = async (req, res) => {
  try {
    const { slotNumber, location, pricePerHour, isActive, latitude, longitude } = req.body;

    if (isMissing(slotNumber) || isMissing(location) || isMissing(pricePerHour)) {
      return res.status(400).json({
        success: false,
        message: 'Slot number, location, and price per hour are required.',
      });
    }

    const normalizedLocation = typeof location === 'string' ? location.trim() : location;
    const locationDefaults = await ParkingSlot.findOne({ location: normalizedLocation })
      .select('peakPeriods')
      .lean();
    const slot = await ParkingSlot.create({
      slotNumber: typeof slotNumber === 'string' ? slotNumber.trim() : slotNumber,
      location: normalizedLocation,
      pricePerHour,
      peakPeriods: locationDefaults?.peakPeriods || [],
      ...(!isMissing(latitude) || !isMissing(longitude) ? { latitude, longitude } : {}),
      isActive,
      createdBy: req.user._id,
    });

    emitAvailabilityUpdate(req.app.get('io'), slot.location).catch((error) => {
      console.error('Unable to broadcast parking availability:', error.message);
    });
    return res.status(201).json({ success: true, slot });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const getSlots = async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 100);
    const filter = {};

    if (req.query.location) {
      filter.location = { $regex: escapeRegex(req.query.location.trim()), $options: 'i' };
    }

    if (req.query.isActive === 'true' || req.query.isActive === 'false') {
      filter.isActive = req.query.isActive === 'true';
    }

    const [slots, total] = await Promise.all([
      ParkingSlot.find(filter)
        .sort({ slotNumber: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ParkingSlot.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: slots.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      slots,
    });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const getSlotById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    const slot = await ParkingSlot.findById(req.params.id);

    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    return res.status(200).json({ success: true, slot });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const updateSlot = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    const slot = await ParkingSlot.findById(req.params.id);

    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    const previousLocation = slot.location;
    const allowedFields = [
      'slotNumber',
      'location',
      'pricePerHour',
      'latitude',
      'longitude',
      'isActive',
      'sensorOccupied',
      'sensorUpdatedAt',
      'sensorDeviceId',
    ];
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        slot[field] = typeof req.body[field] === 'string'
          ? req.body[field].trim()
          : req.body[field];
      }
    });

    if (slot.location !== previousLocation) {
      const locationDefaults = await ParkingSlot.findOne({
        location: slot.location,
        _id: { $ne: slot._id },
      }).select('peakPeriods').lean();
      slot.peakPeriods = locationDefaults?.peakPeriods || [];
    }

    await slot.save();
    emitAvailabilityUpdate(req.app.get('io'), slot.location).catch((error) => {
      console.error('Unable to broadcast parking availability:', error.message);
    });
    if (previousLocation !== slot.location) {
      emitAvailabilityUpdate(req.app.get('io'), previousLocation).catch((error) => {
        console.error('Unable to broadcast parking availability:', error.message);
      });
    }
    return res.status(200).json({ success: true, slot });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const deleteSlot = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    const slot = await ParkingSlot.findByIdAndDelete(req.params.id);

    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    emitAvailabilityUpdate(req.app.get('io'), slot.location).catch((error) => {
      console.error('Unable to broadcast parking availability:', error.message);
    });
    return res.status(200).json({ success: true, message: 'Parking slot deleted.' });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const getAvailableSlots = async (req, res) => {
  try {
    const startTime = new Date(req.query.from);
    const endTime = new Date(req.query.to);

    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
      return res.status(400).json({
        success: false,
        message: 'Valid from and to times are required, and to must be after from.',
      });
    }

    const [occupiedSlotIds, activeVehicleSlotIds] = await Promise.all([
      Booking.distinct('slot', {
        status: { $in: ['pending', 'confirmed'] },
        startTime: { $lt: endTime },
        endTime: { $gt: startTime },
      }),
      Booking.distinct('slot', {
        status: 'confirmed',
        entryTime: { $ne: null },
        exitTime: null,
      }),
    ]);

    const filter = {
      isActive: true,
      _id: { $nin: [...new Set([...occupiedSlotIds, ...activeVehicleSlotIds].map((id) => id.toString()))] },
      sensorOccupied: { $ne: true },
    };
    if (typeof req.query.location === 'string' && req.query.location.trim()) {
      filter.location = { $regex: escapeRegex(req.query.location.trim()), $options: 'i' };
    }
    const slots = await ParkingSlot.find(filter).sort({ slotNumber: 1 });

    return res.status(200).json({ success: true, count: slots.length, slots });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const getSlotQuote = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }
    const startTime = new Date(req.query.from);
    const endTime = new Date(req.query.to);
    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
      return res.status(400).json({ success: false, message: 'Valid from and to times are required.' });
    }
    const slot = await ParkingSlot.findById(req.params.id).select('pricePerHour peakPeriods');
    if (!slot) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }
    const totalFee = calculateParkingFee(startTime, endTime, slot.pricePerHour, slot.peakPeriods);
    return res.status(200).json({
      success: true,
      quote: {
        startTime,
        endTime,
        pricePerHour: slot.pricePerHour,
        peakPeriods: slot.peakPeriods,
        totalFee,
      },
    });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const updateLocationPricing = async (req, res) => {
  try {
    const { location, peakPeriods } = req.body;
    if (typeof location !== 'string' || !location.trim()) {
      return res.status(400).json({ success: false, message: 'A parking location is required.' });
    }
    const validationError = validatePeakPeriods(peakPeriods);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const normalizedPeriods = peakPeriods
      .map(({ startTime, endTime, multiplier }) => ({
        startTime,
        endTime,
        multiplier: Number(multiplier),
      }))
      .sort((first, second) => parseTime(first.startTime) - parseTime(second.startTime));
    const result = await ParkingSlot.updateMany(
      { location: location.trim() },
      { $set: { peakPeriods: normalizedPeriods } },
      { runValidators: true },
    );
    if (result.matchedCount === 0) {
      return res.status(404).json({ success: false, message: 'No parking slots were found for this location.' });
    }
    emitAvailabilityUpdate(req.app.get('io'), location.trim()).catch((error) => {
      console.error('Unable to broadcast parking availability:', error.message);
    });
    return res.status(200).json({
      success: true,
      location: location.trim(),
      peakPeriods: normalizedPeriods,
      updatedSlots: result.modifiedCount,
    });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

const getSlotStats = async (req, res) => {
  try {
    const now = new Date();
    const [
      totalSlots,
      activeSlots,
      occupiedSlotIds,
      activeVehicleSlotIds,
      reservedSlotIds,
      topBookedSlots,
      allSlotRecords,
    ] = await Promise.all([
      ParkingSlot.countDocuments(),
      ParkingSlot.countDocuments({ isActive: true }),
      Booking.distinct('slot', {
        status: { $in: ['pending', 'confirmed'] },
        startTime: { $lte: now },
        endTime: { $gt: now },
      }),
      Booking.distinct('slot', {
        status: 'confirmed',
        entryTime: { $ne: null },
        exitTime: null,
      }),
      Booking.distinct('slot', {
        status: { $in: ['pending', 'confirmed'] },
        endTime: { $gt: now },
      }),
      Booking.aggregate([
        { $match: { status: { $in: ['pending', 'confirmed', 'completed'] } } },
        { $group: { _id: '$slot', bookingCount: { $sum: 1 } } },
        { $sort: { bookingCount: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: 'parkingslots',
            localField: '_id',
            foreignField: '_id',
            as: 'slot',
          },
        },
        { $unwind: { path: '$slot', preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 0,
            bookingCount: 1,
            slot: 1,
          },
        },
      ]),
      ParkingSlot.find().select('slotNumber location isActive peakPeriods sensorOccupied sensorUpdatedAt sensorDeviceId').lean(),
    ]);

    const occupied = new Set([...occupiedSlotIds, ...activeVehicleSlotIds].map((id) => id.toString()));
    const reserved = new Set(reservedSlotIds.map((id) => id.toString()));
    const activeSlotRecords = allSlotRecords.filter((slot) => slot.isActive);
    const getStatus = (slot) => {
      if (!slot.isActive) return 'maintenance';
      if (slot.sensorOccupied === true || (slot.sensorOccupied !== false && occupied.has(slot._id.toString()))) {
        return 'occupied';
      }
      if (reserved.has(slot._id.toString())) return 'reserved';
      return 'available';
    };
    const currentlyOccupied = activeSlotRecords.filter((slot) => getStatus(slot) === 'occupied').length;
    const currentlyReserved = activeSlotRecords.filter((slot) => getStatus(slot) === 'reserved').length;
    const locationStats = [...new Set(allSlotRecords.map((slot) => slot.location))].map((location) => {
      const locationSlots = allSlotRecords.filter((slot) => slot.location === location);
      const slots = locationSlots.map((slot) => {
        const status = getStatus(slot);
        return {
          id: slot._id,
          slotNumber: slot.slotNumber,
          status,
          sensorOccupied: slot.sensorOccupied,
          sensorUpdatedAt: slot.sensorUpdatedAt,
          sensorDeviceId: slot.sensorDeviceId,
        };
      });
      return {
        location,
        peakPeriods: locationSlots[0]?.peakPeriods || [],
        totalSlots: locationSlots.length,
        availableSlots: slots.filter((slot) => slot.status === 'available').length,
        occupiedSlots: slots.filter((slot) => slot.status === 'occupied').length,
        reservedSlots: slots.filter((slot) => slot.status === 'reserved').length,
        maintenanceSlots: slots.filter((slot) => slot.status === 'maintenance').length,
        slots,
      };
    });
    const occupancyRate = activeSlots === 0
      ? 0
      : Number(((currentlyOccupied / activeSlots) * 100).toFixed(2));

    return res.status(200).json({
      success: true,
      totalSlots,
      activeSlots,
      currentlyOccupied,
      reservedSlots: currentlyReserved,
      availableSlots: activeSlotRecords.filter((slot) => getStatus(slot) === 'available').length,
      locationStats,
      occupancyRate,
      topBookedSlots,
    });
  } catch (error) {
    return handleSlotError(error, res);
  }
};

module.exports = {
  createSlot,
  getSlots,
  getSlotById,
  updateSlot,
  deleteSlot,
  getAvailableSlots,
  getSlotQuote,
  updateLocationPricing,
  getSlotStats,
};
