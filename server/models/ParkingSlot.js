const mongoose = require('mongoose');

// A reservation entry is pushed with a single atomic conditional update that
// only succeeds when no overlapping, still-valid reservation exists on the slot.
// This is what prevents double bookings without multi-document transactions.
const reservationSchema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
  startTime: { type: Date, required: true },
  endTime: { type: Date, required: true },
  // Set while the customer is in checkout. null = confirmed (permanent) reservation.
  holdExpiresAt: { type: Date, default: null },
}, { _id: false });

const parkingSlotSchema = new mongoose.Schema(
  {
    parking: { type: mongoose.Schema.Types.ObjectId, ref: 'Parking', required: true, index: true },
    slotNumber: { type: String, required: [true, 'Slot number is required.'], trim: true, uppercase: true, maxlength: 20 },
    vehicleType: { type: String, enum: ['Any', 'Car', 'Bike', 'SUV', 'EV'], default: 'Any' },
    // false = under maintenance / blocked by the owner.
    isActive: { type: Boolean, default: true },
    sensorOccupied: { type: Boolean, default: null },
    sensorUpdatedAt: { type: Date, default: null },
    reservations: { type: [reservationSchema], default: [] },
  },
  { timestamps: true, collection: 'parking_slots' },
);

parkingSlotSchema.index({ parking: 1, slotNumber: 1 }, { unique: true });
parkingSlotSchema.index({ 'reservations.booking': 1 });

module.exports = mongoose.models.ParkingSlot || mongoose.model('ParkingSlot', parkingSlotSchema);
