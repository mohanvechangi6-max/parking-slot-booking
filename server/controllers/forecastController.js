const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');

const FORECAST_WEEKS = 8;
const MAX_FORECAST_DAYS = 30;

const parseLocalDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

const getForecastDate = (value) => {
  const date = parseLocalDate(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const latestDate = new Date(today);
  latestDate.setDate(latestDate.getDate() + MAX_FORECAST_DAYS);

  if (!date || date < today || date > latestDate) return null;
  return date;
};

const getHistoryRangeStart = (date) => {
  const start = new Date(date);
  start.setDate(start.getDate() - FORECAST_WEEKS * 7);
  return start;
};

const getBookingInterval = (booking, now) => {
  const start = booking.entryTime || booking.startTime;
  const end = booking.exitTime
    || (booking.entryTime && !booking.exitTime ? now : booking.endTime);
  return { start: new Date(start), end: new Date(end) };
};

const overlaps = (firstStart, firstEnd, secondStart, secondEnd) => (
  firstStart < secondEnd && firstEnd > secondStart
);

const getConfidence = (observedWeeks) => {
  if (observedWeeks >= 6) return 'high';
  if (observedWeeks >= 3) return 'medium';
  return 'low';
};

const forecastForSlots = (slots, date, historyBookings, futureBookings, now) => {
  const slotCount = slots.length;
  const slotIds = new Set(slots.map((slot) => slot._id.toString()));
  const locationHistory = historyBookings.filter((booking) => slotIds.has(booking.slot.toString()));
  const locationFutureBookings = futureBookings.filter((booking) => slotIds.has(booking.slot.toString()));
  const hourlyForecast = [];

  for (let hour = 0; hour < 24; hour += 1) {
    const bucketStart = new Date(date);
    bucketStart.setHours(hour, 0, 0, 0);
    const bucketEnd = new Date(bucketStart);
    bucketEnd.setHours(bucketEnd.getHours() + 1);
    const knownReservations = new Set();
    const hourlyHistoryWeeks = new Set();
    const historicalOccupancy = [];

    locationFutureBookings.forEach((booking) => {
      if (overlaps(booking.startTime, booking.endTime, bucketStart, bucketEnd)) {
        knownReservations.add(booking.slot.toString());
      }
    });

    for (let week = 1; week <= FORECAST_WEEKS; week += 1) {
      const sampleStart = new Date(bucketStart);
      sampleStart.setDate(sampleStart.getDate() - week * 7);
      const sampleEnd = new Date(sampleStart);
      sampleEnd.setHours(sampleEnd.getHours() + 1);
      if (sampleStart >= now) continue;

      const occupiedSlots = new Set();
      locationHistory.forEach((booking) => {
        const interval = getBookingInterval(booking, now);
        if (overlaps(interval.start, interval.end, sampleStart, sampleEnd)) {
          occupiedSlots.add(booking.slot.toString());
          hourlyHistoryWeeks.add(week);
        }
      });
      historicalOccupancy.push(slotCount === 0 ? 0 : occupiedSlots.size / slotCount);
    }

    const averageHistoricalOccupancy = historicalOccupancy.length
      ? historicalOccupancy.reduce((total, occupancy) => total + occupancy, 0) / historicalOccupancy.length
      : null;
    const historicallyPredicted = averageHistoricalOccupancy === null
      ? 0
      : Math.round(averageHistoricalOccupancy * slotCount);
    const predictedOccupiedSlots = Math.min(
      slotCount,
      Math.max(historicallyPredicted, knownReservations.size),
    );
    const predictedAvailableSlots = slotCount - predictedOccupiedSlots;
    const occupancyRate = slotCount === 0 ? 0 : predictedOccupiedSlots / slotCount;
    const demandLevel = hourlyHistoryWeeks.size < 3 && knownReservations.size === 0
      ? 'unknown'
      : occupancyRate >= 0.75
        ? 'high'
        : occupancyRate >= 0.45
          ? 'moderate'
          : 'low';

    hourlyForecast.push({
      hour,
      predictedAvailableSlots,
      predictedOccupiedSlots,
      knownReservations: knownReservations.size,
      occupancyRate: Number((occupancyRate * 100).toFixed(1)),
      demandLevel,
      confidence: getConfidence(hourlyHistoryWeeks.size),
      isPast: bucketEnd <= now,
    });
  }

  const bestTime = hourlyForecast
    .filter((hour) => !hour.isPast && hour.confidence !== 'low')
    .sort((first, second) => (
      second.predictedAvailableSlots - first.predictedAvailableSlots
      || first.hour - second.hour
    ))[0];

  return {
    hourlyForecast,
    bestTime: bestTime
      ? { hour: bestTime.hour, predictedAvailableSlots: bestTime.predictedAvailableSlots }
      : null,
  };
};

const loadBookings = async (slotIds, date) => {
  const now = new Date();
  const historyStart = getHistoryRangeStart(date);
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + 1);

  const [historyBookings, futureBookings] = await Promise.all([
    Booking.find({
      slot: { $in: slotIds },
      status: { $in: ['confirmed', 'completed'] },
      startTime: { $lt: now },
      endTime: { $gt: historyStart },
    })
      .select('slot startTime endTime entryTime exitTime')
      .lean(),
    Booking.find({
      slot: { $in: slotIds },
      status: 'confirmed',
      startTime: { $lt: nextDate },
      endTime: { $gt: date },
    })
      .select('slot startTime endTime')
      .lean(),
  ]);

  return { historyBookings, futureBookings, now };
};

const getAvailabilityForecast = async (req, res) => {
  try {
    const date = getForecastDate(req.query.date);
    if (!date) {
      return res.status(400).json({
        success: false,
        message: `Choose a valid date from today through ${MAX_FORECAST_DAYS} days ahead.`,
      });
    }
    if (typeof req.query.location !== 'string' || !req.query.location.trim()) {
      return res.status(400).json({ success: false, message: 'A parking location is required.' });
    }

    const slots = await ParkingSlot.find({
      isActive: true,
      location: { $regex: req.query.location.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
    })
      .select('_id location')
      .lean();
    if (slots.length === 0) {
      return res.status(404).json({ success: false, message: 'No active parking slots were found for this location.' });
    }

    const { historyBookings, futureBookings, now } = await loadBookings(
      slots.map((slot) => slot._id),
      date,
    );
    const forecast = forecastForSlots(slots, date, historyBookings, futureBookings, now);
    return res.status(200).json({
      success: true,
      location: slots[0].location,
      date,
      totalSlots: slots.length,
      historyWeeks: FORECAST_WEEKS,
      historicalBookings: historyBookings.length,
      forecastMethod: 'historical-booking-patterns',
      ...forecast,
    });
  } catch (error) {
    console.error('Unable to build parking availability forecast:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load the parking forecast.' });
  }
};

const getDemandHeatmap = async (req, res) => {
  try {
    const date = getForecastDate(req.query.date);
    const hour = Number(req.query.hour);
    if (!date) {
      return res.status(400).json({
        success: false,
        message: `Choose a valid date from today through ${MAX_FORECAST_DAYS} days ahead.`,
      });
    }
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      return res.status(400).json({ success: false, message: 'Choose a valid hour from 0 to 23.' });
    }

    const slots = await ParkingSlot.find({
      isActive: true,
      latitude: { $exists: true, $ne: null },
      longitude: { $exists: true, $ne: null },
    })
      .select('_id location latitude longitude')
      .lean();
    if (slots.length === 0) {
      return res.status(200).json({ success: true, date, hour, locations: [] });
    }

    const { historyBookings, futureBookings, now } = await loadBookings(
      slots.map((slot) => slot._id),
      date,
    );
    const locations = [...new Set(slots.map((slot) => slot.location))].map((location) => {
      const locationSlots = slots.filter((slot) => slot.location === location);
      const forecast = forecastForSlots(
        locationSlots,
        date,
        historyBookings,
        futureBookings,
        now,
      ).hourlyForecast[hour];
      return {
        location,
        latitude: locationSlots.reduce((total, slot) => total + Number(slot.latitude), 0) / locationSlots.length,
        longitude: locationSlots.reduce((total, slot) => total + Number(slot.longitude), 0) / locationSlots.length,
        totalSlots: locationSlots.length,
        ...forecast,
      };
    });

    return res.status(200).json({ success: true, date, hour, locations });
  } catch (error) {
    console.error('Unable to build parking demand heatmap:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load the parking demand heatmap.' });
  }
};

module.exports = { getAvailabilityForecast, getDemandHeatmap };
