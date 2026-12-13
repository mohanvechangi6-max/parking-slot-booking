const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');

const emitAvailabilityUpdate = async (io, location) => {
  if (!io) return;

  const query = location ? { location } : {};
  const slots = await ParkingSlot.find(query)
    .select('slotNumber location isActive sensorOccupied sensorUpdatedAt')
    .lean();
  const now = new Date();
  const [occupiedSlotIds, activeVehicleSlotIds, reservedSlotIds] = await Promise.all([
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
  ]);
  const occupied = new Set([...occupiedSlotIds, ...activeVehicleSlotIds].map((id) => id.toString()));
  const reserved = new Set(reservedSlotIds.map((id) => id.toString()));
  const locations = [...new Set(slots.map((slot) => slot.location))];
  if (location && !locations.includes(location)) {
    locations.push(location);
  }

  locations.forEach((locationName) => {
    const locationSlots = slots.filter((slot) => slot.location === locationName);
    const slotStatuses = locationSlots.map((slot) => {
      const sensorDetectedOccupancy = slot.sensorOccupied === true;
      const status = !slot.isActive
        ? 'maintenance'
        : sensorDetectedOccupancy || (slot.sensorOccupied !== false && occupied.has(slot._id.toString()))
          ? 'occupied'
          : reserved.has(slot._id.toString())
            ? 'reserved'
            : 'available';
      return {
        id: slot._id,
        slotNumber: slot.slotNumber,
        status,
        isOccupied: status === 'occupied',
        isAvailable: status === 'available',
        sensorOccupied: slot.sensorOccupied,
        sensorUpdatedAt: slot.sensorUpdatedAt,
      };
    });
    io.emit('parking:availability', {
      location: locationName,
      totalSlots: locationSlots.length,
      availableSlots: slotStatuses.filter((slot) => slot.status === 'available').length,
      occupiedSlots: slotStatuses.filter((slot) => slot.status === 'occupied').length,
      reservedSlots: slotStatuses.filter((slot) => slot.status === 'reserved').length,
      maintenanceSlots: slotStatuses.filter((slot) => slot.status === 'maintenance').length,
      slots: slotStatuses,
    });
  });
};

const emitBookingChanged = (io, booking) => {
  if (!io) return;
  const update = {
    bookingId: booking._id,
    slotId: booking.slot?._id || booking.slot,
    status: booking.status,
    startTime: booking.startTime,
    endTime: booking.endTime,
    entryTime: booking.entryTime,
    exitTime: booking.exitTime,
    changedAt: new Date(),
  };
  io.emit('booking:changed', update);
  io.to('admins').emit('admin:booking:changed', update);
};

const publishParkingChangesToIo = (io, booking, location) => {
  if (!io) return;
  emitBookingChanged(io, booking);
  emitAvailabilityUpdate(io, location).catch((error) => {
    console.error('Unable to broadcast parking availability:', error.message);
  });
};

const publishParkingChanges = (req, booking, location) => (
  publishParkingChangesToIo(req.app.get('io'), booking, location)
);

module.exports = {
  emitAvailabilityUpdate,
  publishParkingChanges,
  publishParkingChangesToIo,
};
