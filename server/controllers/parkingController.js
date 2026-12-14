const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Parking = require('../models/Parking');
const ParkingSlot = require('../models/ParkingSlot');
const Review = require('../models/Review');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { escapeRegex } = require('../utils/format');
const { minutesOfDay, parseHHMM } = require('../utils/time');
const {
  getAvailabilitySummary,
  getSlotBoard,
  getFreeSlotsForWindow,
  getHourlyAvailability,
  broadcastAvailability,
  isReservationLive,
} = require('../services/availabilityService');
const { quote } = require('../services/bookingService');
const { savePhoto, deletePhoto } = require('../services/storageService');
const { notify } = require('../services/notificationService');

const MAX_PHOTOS = 10;

const isOpenNow = (parking, now = new Date()) => {
  if (parking.isOpen24Hours) return true;
  const minute = minutesOfDay(now);
  return minute >= parseHHMM(parking.openingTime) && minute < parseHHMM(parking.closingTime);
};

const toPublicParking = (parking, extra = {}) => {
  const doc = parking.toObject ? parking.toObject() : parking;
  return {
    _id: doc._id,
    name: doc.name,
    description: doc.description,
    address: doc.address,
    latitude: doc.location?.coordinates?.[1],
    longitude: doc.location?.coordinates?.[0],
    photos: doc.photos || [],
    parkingType: doc.parkingType,
    hourlyPrice: doc.hourlyPrice,
    dailyPrice: doc.dailyPrice,
    isOpen24Hours: doc.isOpen24Hours,
    openingTime: doc.openingTime,
    closingTime: doc.closingTime,
    totalSlots: doc.totalSlots,
    vehicleTypes: doc.vehicleTypes,
    amenities: doc.amenities,
    status: doc.status,
    statusReason: doc.statusReason,
    isAcceptingBookings: doc.isAcceptingBookings,
    autoApproveBookings: doc.autoApproveBookings,
    acceptsOfflinePayment: doc.acceptsOfflinePayment !== false,
    ratingAverage: doc.ratingAverage,
    ratingCount: doc.ratingCount,
    owner: doc.owner,
    createdAt: doc.createdAt,
    isOpenNow: isOpenNow(doc),
    ...extra,
  };
};

const canEditParking = (parking, user) => user && (user.role === 'admin' || String(parking.owner?._id || parking.owner) === String(user._id));

const loadEditableParking = async (id, user) => {
  const parking = await Parking.findById(id);
  if (!parking || parking.status === 'archived') throw new AppError(404, 'Parking location not found.');
  if (!canEditParking(parking, user)) throw new AppError(403, 'You can only manage your own parking locations.');
  return parking;
};

// ----------------------------------------------------------------- public

const searchParkings = async (req, res) => {
  const { q, lat, lng, radiusKm, start, end, vehicleType, parkingType, amenities, minPrice, maxPrice, favoritesOnly, sort, page, limit } = req.validatedQuery;
  const match = { status: 'approved' };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ name: rx }, { 'address.line1': rx }, { 'address.city': rx }, { 'address.state': rx }, { 'address.postalCode': rx }];
  }
  if (vehicleType) match.vehicleTypes = vehicleType;
  if (parkingType) match.parkingType = parkingType;
  if (amenities.length) match.amenities = { $all: amenities };
  if (minPrice != null || maxPrice != null) {
    match.hourlyPrice = {};
    if (minPrice != null) match.hourlyPrice.$gte = minPrice;
    if (maxPrice != null) match.hourlyPrice.$lte = maxPrice;
  }
  if (favoritesOnly) {
    if (!req.user) throw new AppError(401, 'Log in to view your saved parking locations.', 'NO_TOKEN');
    if (req.user.role !== 'customer') throw new AppError(403, 'Only customer accounts can view saved parking locations.', 'FORBIDDEN');
    const user = await User.findById(req.user._id).select('favoriteParkings').lean();
    const favoriteParkings = user?.favoriteParkings || [];
    if (!favoriteParkings.length) {
      return res.json({ success: true, total: 0, page, pages: 0, parkings: [] });
    }
    match._id = { $in: favoriteParkings };
  }

  const hasLocation = lat != null && lng != null;
  const pipeline = hasLocation
    ? [{ $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'distanceMeters', maxDistance: radiusKm * 1000, query: match, spherical: true } }]
    : [{ $match: match }, { $sort: { ratingAverage: -1, createdAt: -1 } }];
  pipeline.push({ $limit: 500 });
  const parkings = await Parking.aggregate(pipeline);

  let windowStart = null;
  let windowEnd = null;
  if (start && end) {
    windowStart = new Date(start);
    windowEnd = new Date(end);
    if (windowEnd <= windowStart) throw new AppError(400, 'Departure must be after arrival.');
  }

  const summary = await getAvailabilitySummary(parkings.map((p) => p._id), { start: windowStart, end: windowEnd, vehicleType });
  let results = parkings.map((parking) => toPublicParking(parking, {
    distanceKm: parking.distanceMeters != null ? Math.round(parking.distanceMeters / 100) / 10 : null,
    availability: summary.get(String(parking._id)),
  }));

  const availabilityOf = (item) => item.availability.availableForWindow ?? item.availability.availableNow;
  const sorters = {
    distance: (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity),
    price: (a, b) => a.hourlyPrice - b.hourlyPrice,
    rating: (a, b) => b.ratingAverage - a.ratingAverage,
    availability: (a, b) => availabilityOf(b) - availabilityOf(a),
    recommended: (a, b) => {
      const score = (item) => (availabilityOf(item) > 0 ? 0 : 1000)
        + (item.distanceKm ?? 0) * 2
        + item.hourlyPrice / 50
        - item.ratingAverage;
      return score(a) - score(b);
    },
  };
  results = results.sort(sorters[sort] || sorters.recommended);
  const total = results.length;
  res.json({
    success: true,
    total,
    page,
    pages: Math.ceil(total / limit),
    parkings: results.slice((page - 1) * limit, page * limit),
  });
};

const getSearchFilters = async (req, res) => {
  const filter = { status: 'approved' };
  const [parkingTypes, amenities] = await Promise.all([
    Parking.distinct('parkingType', filter),
    Parking.distinct('amenities', filter),
  ]);
  res.json({
    success: true,
    filters: {
      parkingTypes: parkingTypes.filter(Boolean).sort(),
      amenities: amenities.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    },
  });
};

const getParking = async (req, res) => {
  const parking = await Parking.findById(req.params.id).populate('owner', 'name isOwnerVerified');
  if (!parking || parking.status === 'archived') throw new AppError(404, 'Parking location not found.');
  if (parking.status !== 'approved' && !canEditParking(parking, req.user)) {
    throw new AppError(404, 'Parking location not found.');
  }
  const [summary, slots] = await Promise.all([getAvailabilitySummary([parking._id]), getSlotBoard(parking._id)]);
  res.json({
    success: true,
    parking: toPublicParking(parking, {
      owner: { _id: parking.owner?._id, name: parking.owner?.name, isVerified: Boolean(parking.owner?.isOwnerVerified) },
      availability: summary.get(String(parking._id)),
    }),
    slots,
  });
};

const getQuote = async (req, res) => {
  const parking = await Parking.findOne({ _id: req.params.id, status: 'approved' });
  if (!parking) throw new AppError(404, 'Parking location not found.');
  const start = new Date(req.validatedQuery.start);
  const end = new Date(req.validatedQuery.end);
  const { vehicleType } = req.validatedQuery;
  const cost = quote(parking, start, end);
  const freeSlots = await getFreeSlotsForWindow(parking._id, start, end, vehicleType);
  res.json({ success: true, quote: cost, availableSlots: freeSlots.length, freeSlots });
};

const getTimeSlots = async (req, res) => {
  const parking = await Parking.findOne({ _id: req.params.id, status: 'approved' });
  if (!parking) throw new AppError(404, 'Parking location not found.');
  const slots = await getHourlyAvailability(parking, req.validatedQuery.date, req.validatedQuery.vehicleType);
  res.json({ success: true, date: req.validatedQuery.date, timeslots: slots });
};

const getReviews = async (req, res) => {
  const reviews = await Review.find({ parking: req.params.id })
    .populate('user', 'name')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.json({ success: true, reviews });
};

const createReview = async (req, res) => {
  const { bookingId, rating, comment } = req.body;
  const booking = await Booking.findOne({ _id: bookingId, user: req.user._id, parking: req.params.id });
  if (!booking) throw new AppError(404, 'Booking not found for this parking.');
  if (booking.status !== 'completed') throw new AppError(400, 'You can review a parking after your booking is completed.');
  const review = await Review.create({ user: req.user._id, parking: booking.parking, booking: booking._id, rating, comment });
  await Booking.updateOne({ _id: booking._id }, { $set: { reviewed: true } });
  await Review.recalculate(booking.parking);
  res.status(201).json({ success: true, review });
};

// ----------------------------------------------------------------- owner

const nextSlotNumbers = async (parkingId, count, prefix = '') => {
  const existing = await ParkingSlot.find({ parking: parkingId }).select('slotNumber').lean();
  const taken = new Set(existing.map((slot) => slot.slotNumber));
  // A1, A2, ... (or B1, EV1 ...). A prefix ending in a digit gets a hyphen: P2-1.
  const label = prefix || 'A';
  const separator = /\d$/.test(label) ? '-' : '';
  const numbers = [];
  let index = 1;
  while (numbers.length < count) {
    const candidate = `${label}${separator}${index}`;
    if (!taken.has(candidate)) numbers.push(candidate);
    index += 1;
  }
  return numbers;
};

const syncTotalSlots = async (parkingId) => {
  const total = await ParkingSlot.countDocuments({ parking: parkingId });
  await Parking.updateOne({ _id: parkingId }, { $set: { totalSlots: total } });
  return total;
};

// Matches slots that have no live reservation ending in the future (used as an
// atomic guard when deleting or blocking slots).
const noUpcomingReservations = (now = new Date()) => ({
  reservations: { $not: { $elemMatch: { endTime: { $gt: now }, $or: [{ holdExpiresAt: null }, { holdExpiresAt: { $gt: now } }] } } },
});

const hasUpcomingReservations = (slot, now = new Date()) => slot.reservations
  .some((reservation) => isReservationLive(reservation, now) && new Date(reservation.endTime) > now);

const createParking = async (req, res) => {
  const { latitude, longitude, totalSlots, ...fields } = req.body;
  const parking = await Parking.create({
    ...fields,
    totalSlots,
    owner: req.user._id,
    location: { type: 'Point', coordinates: [longitude, latitude] },
    status: req.user.role === 'admin' ? 'approved' : 'pending',
  });
  const numbers = await nextSlotNumbers(parking._id, totalSlots);
  await ParkingSlot.insertMany(numbers.map((slotNumber) => ({ parking: parking._id, slotNumber })));

  if (parking.status === 'pending') {
    const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
    admins.forEach((admin) => notify(admin._id, {
      type: 'parking_status',
      title: 'New parking awaiting approval',
      message: `${req.user.name} submitted "${parking.name}" in ${parking.address.city} for verification.`,
      link: '/admin/parkings',
      data: { parkingId: parking._id },
    }));
  }
  res.status(201).json({ success: true, parking: toPublicParking(parking) });
};

const updateParking = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  const { latitude, longitude, totalSlots, ...fields } = req.body;
  Object.assign(parking, fields);
  if (latitude != null || longitude != null) {
    parking.location = {
      type: 'Point',
      coordinates: [longitude ?? parking.location.coordinates[0], latitude ?? parking.location.coordinates[1]],
    };
  }
  await parking.save();

  if (totalSlots != null) {
    const slots = await ParkingSlot.find({ parking: parking._id }).sort({ slotNumber: -1 });
    if (totalSlots > slots.length) {
      const numbers = await nextSlotNumbers(parking._id, totalSlots - slots.length);
      await ParkingSlot.insertMany(numbers.map((slotNumber) => ({ parking: parking._id, slotNumber })));
    } else if (totalSlots < slots.length) {
      const removable = slots.filter((slot) => !hasUpcomingReservations(slot)).slice(0, slots.length - totalSlots);
      if (removable.length < slots.length - totalSlots) {
        throw new AppError(409, 'Some slots have upcoming bookings. Reduce slots after those bookings end, or block them instead.');
      }
      const removed = await ParkingSlot.deleteMany({ _id: { $in: removable.map((slot) => slot._id) }, ...noUpcomingReservations() });
      if (removed.deletedCount < removable.length) {
        await syncTotalSlots(parking._id);
        throw new AppError(409, 'Some slots were booked while you were editing. Refresh and try again.');
      }
    }
    await syncTotalSlots(parking._id);
  }
  broadcastAvailability(parking._id);
  res.json({ success: true, parking: toPublicParking(await Parking.findById(parking._id)) });
};

const archiveParking = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  const openBookings = await Booking.countDocuments({ parking: parking._id, status: { $in: ['pending', 'confirmed', 'active'] } });
  if (openBookings > 0) {
    throw new AppError(409, `This parking has ${openBookings} open booking(s). Complete or cancel them before deleting it.`);
  }
  parking.status = 'archived';
  parking.isAcceptingBookings = false;
  await parking.save();
  broadcastAvailability(parking._id);
  res.json({ success: true, message: 'Parking location removed.' });
};

const uploadPhotos = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  const files = req.files || [];
  if (!files.length) throw new AppError(400, 'Choose at least one photo to upload.');
  if (parking.photos.length + files.length > MAX_PHOTOS) {
    throw new AppError(400, `A parking can have at most ${MAX_PHOTOS} photos.`);
  }
  const saved = await Promise.all(files.map((file) => savePhoto(file)));
  parking.photos.push(...saved);
  await parking.save();
  res.status(201).json({ success: true, photos: parking.photos });
};

const deleteParkingPhoto = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  const photo = parking.photos.id(req.params.photoId);
  if (!photo) throw new AppError(404, 'Photo not found.');
  await deletePhoto(photo);
  photo.deleteOne();
  await parking.save();
  res.json({ success: true, photos: parking.photos });
};

const listOwnerParkings = async (req, res) => {
  const filter = { owner: req.user._id, status: { $ne: 'archived' } };
  const parkings = await Parking.find(filter).sort({ createdAt: -1 });
  const summary = await getAvailabilitySummary(parkings.map((p) => p._id));
  res.json({
    success: true,
    parkings: parkings.map((parking) => toPublicParking(parking, { availability: summary.get(String(parking._id)) })),
  });
};

const listSlots = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  res.json({ success: true, slots: await getSlotBoard(parking._id) });
};

const addSlots = async (req, res) => {
  const parking = await loadEditableParking(req.params.id, req.user);
  const current = await ParkingSlot.countDocuments({ parking: parking._id });
  if (current + req.body.count > 2000) throw new AppError(400, 'A parking can have at most 2000 slots.');
  const numbers = await nextSlotNumbers(parking._id, req.body.count, req.body.prefix);
  await ParkingSlot.insertMany(numbers.map((slotNumber) => ({ parking: parking._id, slotNumber, vehicleType: req.body.vehicleType })));
  await syncTotalSlots(parking._id);
  broadcastAvailability(parking._id);
  res.status(201).json({ success: true, slots: await getSlotBoard(parking._id) });
};

const loadEditableSlot = async (slotId, user) => {
  if (!mongoose.isValidObjectId(slotId)) throw new AppError(404, 'Slot not found.');
  const slot = await ParkingSlot.findById(slotId);
  if (!slot) throw new AppError(404, 'Slot not found.');
  await loadEditableParking(slot.parking, user);
  return slot;
};

const updateSlot = async (req, res) => {
  const slot = await loadEditableSlot(req.params.slotId, req.user);
  if (req.body.isActive === false && slot.isActive && hasUpcomingReservations(slot)) {
    throw new AppError(409, 'This slot has upcoming bookings. Cancel or wait for them before blocking it.');
  }
  const guard = req.body.isActive === false ? noUpcomingReservations() : {};
  const updated = await ParkingSlot.findOneAndUpdate({ _id: slot._id, ...guard }, { $set: req.body }, { runValidators: true });
  if (!updated) throw new AppError(409, 'This slot was just booked. Refresh and try again.');
  broadcastAvailability(slot.parking);
  res.json({ success: true, slots: await getSlotBoard(slot.parking) });
};

const deleteSlot = async (req, res) => {
  const slot = await loadEditableSlot(req.params.slotId, req.user);
  if (hasUpcomingReservations(slot)) {
    throw new AppError(409, 'This slot has upcoming bookings and cannot be removed.');
  }
  const total = await ParkingSlot.countDocuments({ parking: slot.parking });
  if (total <= 1) throw new AppError(400, 'A parking needs at least one slot.');
  const removed = await ParkingSlot.deleteOne({ _id: slot._id, ...noUpcomingReservations() });
  if (!removed.deletedCount) throw new AppError(409, 'This slot was just booked and cannot be removed.');
  await syncTotalSlots(slot.parking);
  broadcastAvailability(slot.parking);
  res.json({ success: true, slots: await getSlotBoard(slot.parking) });
};

module.exports = {
  toPublicParking,
  searchParkings,
  getSearchFilters,
  getParking,
  getQuote,
  getTimeSlots,
  getReviews,
  createReview,
  createParking,
  updateParking,
  archiveParking,
  uploadPhotos,
  deleteParkingPhoto,
  listOwnerParkings,
  listSlots,
  addSlots,
  updateSlot,
  deleteSlot,
};
