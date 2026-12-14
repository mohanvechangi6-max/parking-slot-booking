const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const { broadcast, emitTo, rooms } = require('../sockets');
const { parseHHMM, parseDateKey, zonedTimeToUtc } = require('../utils/time');

const isReservationLive = (reservation, now) => (
  reservation.holdExpiresAt == null || new Date(reservation.holdExpiresAt) > now
);

const overlaps = (reservation, start, end) => (
  new Date(reservation.startTime) < end && new Date(reservation.endTime) > start
);

const slotFitsVehicle = (slot, vehicleType) => !vehicleType || slot.vehicleType === 'Any' || slot.vehicleType === vehicleType;

const isSlotFreeForWindow = (slot, start, end, now = new Date()) => slot.isActive
  && !slot.reservations.some((reservation) => isReservationLive(reservation, now) && overlaps(reservation, start, end));

// Status of each slot right now: available | reserved | occupied | maintenance
const describeSlotsNow = (slots, activeSlotIds, now = new Date()) => slots.map((slot) => {
  let status = 'available';
  const current = slot.reservations.find((reservation) => (
    isReservationLive(reservation, now) && new Date(reservation.startTime) <= now && new Date(reservation.endTime) > now
  ));
  if (!slot.isActive) status = 'maintenance';
  else if (slot.sensorOccupied === true || activeSlotIds.has(String(slot._id))) status = 'occupied';
  else if (current) status = current.holdExpiresAt ? 'held' : 'reserved';
  const next = slot.reservations
    .filter((reservation) => isReservationLive(reservation, now) && new Date(reservation.startTime) > now)
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime))[0];
  return {
    id: slot._id,
    slotNumber: slot.slotNumber,
    vehicleType: slot.vehicleType,
    isActive: slot.isActive,
    status,
    nextReservationAt: next ? next.startTime : null,
  };
});

// Natural order: A2 comes before A10.
const slotCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const sortSlots = (slots) => slots.sort((a, b) => slotCollator.compare(a.slotNumber, b.slotNumber));

const loadSlots = async (parkingIds) => sortSlots(await ParkingSlot.find({ parking: { $in: parkingIds } })
  .select('parking slotNumber vehicleType isActive sensorOccupied reservations')
  .lean());

const loadActiveSlotIds = async (parkingIds) => new Set(
  (await Booking.distinct('slot', { parking: { $in: parkingIds }, status: 'active' })).map(String),
);

/**
 * Returns Map(parkingId -> {
 *   totalSlots, activeSlots, availableNow, availableForWindow,
 *   occupiedNow, reservedNow, maintenanceSlots,
 * })
 * availableNow honours the vehicleType filter; the occupied/reserved/maintenance
 * breakdown always describes the whole parking.
 */
const getAvailabilitySummary = async (parkingIds, { start, end, vehicleType } = {}) => {
  const now = new Date();
  const [slots, activeSlotIds] = await Promise.all([loadSlots(parkingIds), loadActiveSlotIds(parkingIds)]);
  const summary = new Map(parkingIds.map((id) => [String(id), {
    totalSlots: 0,
    activeSlots: 0,
    availableNow: 0,
    availableForWindow: start && end ? 0 : null,
    occupiedNow: 0,
    reservedNow: 0,
    maintenanceSlots: 0,
  }]));

  const statuses = describeSlotsNow(slots, activeSlotIds, now);
  slots.forEach((slot, index) => {
    const entry = summary.get(String(slot.parking));
    if (!entry) return;
    entry.totalSlots += 1;
    if (slot.isActive) entry.activeSlots += 1;
    const { status } = statuses[index];
    if (status === 'available' && slotFitsVehicle(slot, vehicleType)) entry.availableNow += 1;
    else if (status === 'occupied') entry.occupiedNow += 1;
    else if (status === 'reserved' || status === 'held') entry.reservedNow += 1;
    else if (status === 'maintenance') entry.maintenanceSlots += 1;
    if (start && end && slotFitsVehicle(slot, vehicleType) && isSlotFreeForWindow(slot, start, end, now)) {
      entry.availableForWindow += 1;
    }
  });
  return summary;
};

const getSlotBoard = async (parkingId) => {
  const [slots, activeSlotIds] = await Promise.all([loadSlots([parkingId]), loadActiveSlotIds([parkingId])]);
  return describeSlotsNow(slots, activeSlotIds);
};

// Slots a customer can pick for a time window (and vehicle type).
const getFreeSlotsForWindow = async (parkingId, start, end, vehicleType) => {
  const now = new Date();
  return (await loadSlots([parkingId]))
    .filter((slot) => slotFitsVehicle(slot, vehicleType) && isSlotFreeForWindow(slot, start, end, now))
    .map((slot) => ({ id: slot._id, slotNumber: slot.slotNumber, vehicleType: slot.vehicleType }));
};

// Hour-by-hour free-slot counts for one local date (APP_TIMEZONE).
const getHourlyAvailability = async (parking, dateString, vehicleType) => {
  const date = parseDateKey(dateString);
  if (!date) return [];
  const openMinutes = parking.isOpen24Hours ? 0 : parseHHMM(parking.openingTime);
  const closeMinutes = parking.isOpen24Hours ? 24 * 60 : parseHHMM(parking.closingTime);
  const slots = (await loadSlots([parking._id])).filter((slot) => slotFitsVehicle(slot, vehicleType));
  const now = new Date();
  const result = [];
  for (let minute = openMinutes; minute < closeMinutes; minute += 60) {
    const blockEnd = Math.min(minute + 60, closeMinutes);
    const start = zonedTimeToUtc(date.year, date.month, date.day, Math.floor(minute / 60), minute % 60);
    const end = zonedTimeToUtc(date.year, date.month, date.day, Math.floor(blockEnd / 60), blockEnd % 60);
    const available = slots.filter((slot) => isSlotFreeForWindow(slot, start, end, now)).length;
    result.push({
      label: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
      start,
      end,
      available,
      total: slots.filter((slot) => slot.isActive).length,
      isPast: end <= now,
    });
  }
  return result;
};

/**
 * Pushes fresh availability for a parking to every connected client:
 *  - "availability:update" (summary) to everyone, for search/map views;
 *  - "parking:slots" (per-slot board) to clients watching that parking.
 */
const broadcastAvailability = async (parkingId) => {
  try {
    const id = String(parkingId);
    const [summary, board] = await Promise.all([getAvailabilitySummary([id]), getSlotBoard(id)]);
    const payload = { parkingId: id, ...summary.get(id), updatedAt: new Date() };
    broadcast('availability:update', payload);
    emitTo(rooms.parking(id), 'parking:slots', { parkingId: id, slots: board, updatedAt: payload.updatedAt });
  } catch (error) {
    console.error('Unable to broadcast availability:', error.message);
  }
};

module.exports = {
  isReservationLive,
  isSlotFreeForWindow,
  slotFitsVehicle,
  getAvailabilitySummary,
  getSlotBoard,
  getFreeSlotsForWindow,
  getHourlyAvailability,
  slotCollator,
  broadcastAvailability,
};
