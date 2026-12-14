const mongoose = require('mongoose');
const env = require('../config/env');
const Booking = require('../models/Booking');
const Parking = require('../models/Parking');
const Payment = require('../models/Payment');
const { getAvailabilitySummary } = require('./availabilityService');
const { dateKey, getZonedParts, zonedTimeToUtc } = require('../utils/time');

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const settled = ['paid', 'refund_pending', 'refunded'];

// Start of today, of the last 7 days (today included) and of this calendar month, in APP_TIMEZONE.
const periodStarts = (now = new Date()) => {
  const p = getZonedParts(now);
  const today = zonedTimeToUtc(p.year, p.month, p.day, 0, 0);
  return {
    today,
    week: new Date(today.getTime() - 6 * 24 * 3600 * 1000),
    month: zonedTimeToUtc(p.year, p.month, 1, 0, 0),
  };
};

// Net earnings (refunded payments excluded) and paid-booking counts per period.
const buildEarnings = async (scope) => {
  const starts = periodStarts();
  const earliest = new Date(Math.min(starts.week.getTime(), starts.month.getTime()));
  const sumSince = (start, field) => ({ $sum: { $cond: [{ $gte: ['$paidAt', start] }, field, 0] } });
  const [row] = await Payment.aggregate([
    { $match: { ...scope, status: 'paid', paidAt: { $gte: earliest } } },
    {
      $group: {
        _id: null,
        today: sumSince(starts.today, '$amount'),
        week: sumSince(starts.week, '$amount'),
        month: sumSince(starts.month, '$amount'),
        todayBookings: sumSince(starts.today, 1),
        weekBookings: sumSince(starts.week, 1),
        monthBookings: sumSince(starts.month, 1),
      },
    },
  ]);
  const value = (key) => round2(row?.[key] || 0);
  return {
    today: { amount: value('today'), bookings: row?.todayBookings || 0, since: starts.today },
    week: { amount: value('week'), bookings: row?.weekBookings || 0, since: starts.week },
    month: { amount: value('month'), bookings: row?.monthBookings || 0, since: starts.month },
  };
};

/**
 * Earnings and booking analytics. Pass ownerId to scope to one owner's
 * parkings, or omit it for platform-wide (admin) figures.
 * Net revenue counts only payments that were not refunded.
 */
const buildAnalytics = async ({ ownerId = null, days = 30 }) => {
  const since = new Date(Date.now() - (days - 1) * 24 * 3600 * 1000);
  since.setUTCHours(0, 0, 0, 0);
  const scope = ownerId ? { owner: new mongoose.Types.ObjectId(String(ownerId)) } : {};

  const [revenueTotals, revenueByDay, bookingsByDay, bookingsByStatus, perParking, parkings, earnings] = await Promise.all([
    Payment.aggregate([
      { $match: { ...scope, status: { $in: settled } } },
      {
        $group: {
          _id: null,
          gross: { $sum: '$amount' },
          net: { $sum: { $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0] } },
          refunded: { $sum: { $cond: [{ $in: ['$status', ['refunded', 'refund_pending']] }, '$refund.amount', 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { ...scope, status: { $in: settled }, paidAt: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: env.timezone } },
          gross: { $sum: '$amount' },
          net: { $sum: { $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0] } },
        },
      },
    ]),
    Booking.aggregate([
      { $match: { ...scope, createdAt: { $gte: since }, paymentStatus: { $ne: 'unpaid' } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: env.timezone } }, count: { $sum: 1 } } },
    ]),
    Booking.aggregate([{ $match: scope }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Payment.aggregate([
      { $match: { ...scope, status: 'paid' } },
      { $group: { _id: '$parking', revenue: { $sum: '$amount' }, bookings: { $sum: 1 } } },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'parkings', localField: '_id', foreignField: '_id', as: 'parking' } },
      { $project: { revenue: 1, bookings: 1, name: { $arrayElemAt: ['$parking.name', 0] }, city: { $arrayElemAt: ['$parking.address.city', 0] } } },
    ]),
    Parking.find({ ...scope, status: { $ne: 'archived' } }).select('_id').lean(),
    buildEarnings(scope),
  ]);

  // Fill missing days so charts have a continuous axis.
  const revenueMap = new Map(revenueByDay.map((row) => [row._id, row]));
  const bookingMap = new Map(bookingsByDay.map((row) => [row._id, row.count]));
  const series = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(since.getTime() + index * 24 * 3600 * 1000 + 12 * 3600 * 1000);
    const key = dateKey(day);
    if (series.some((entry) => entry.date === key)) continue;
    series.push({
      date: key,
      gross: round2(revenueMap.get(key)?.gross || 0),
      net: round2(revenueMap.get(key)?.net || 0),
      bookings: bookingMap.get(key) || 0,
    });
  }

  const summary = await getAvailabilitySummary(parkings.map((p) => p._id));
  const occupancy = [...summary.values()].reduce((acc, entry) => ({
    totalSlots: acc.totalSlots + entry.totalSlots,
    activeSlots: acc.activeSlots + entry.activeSlots,
    availableNow: acc.availableNow + entry.availableNow,
    occupiedNow: acc.occupiedNow + entry.occupiedNow,
    reservedNow: acc.reservedNow + entry.reservedNow,
    maintenanceSlots: acc.maintenanceSlots + entry.maintenanceSlots,
  }), { totalSlots: 0, activeSlots: 0, availableNow: 0, occupiedNow: 0, reservedNow: 0, maintenanceSlots: 0 });

  const totals = revenueTotals[0] || { gross: 0, net: 0, refunded: 0, count: 0 };
  return {
    days,
    revenue: { gross: round2(totals.gross), net: round2(totals.net), refunded: round2(totals.refunded), payments: totals.count },
    series,
    earnings,
    bookingsByStatus: Object.fromEntries(bookingsByStatus.map((row) => [row._id, row.count])),
    perParking: perParking.map((row) => ({ parkingId: row._id, name: row.name, city: row.city, revenue: round2(row.revenue), bookings: row.bookings })),
    occupancy: {
      ...occupancy,
      occupied: occupancy.activeSlots - occupancy.availableNow,
      rate: occupancy.activeSlots ? Math.round(((occupancy.activeSlots - occupancy.availableNow) / occupancy.activeSlots) * 100) : 0,
    },
  };
};

module.exports = { buildAnalytics };
