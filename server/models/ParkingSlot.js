const mongoose = require('mongoose');

const parkingSlotSchema = new mongoose.Schema(
  {
    slotNumber: {
      type: String,
      required: [true, 'Slot number is required.'],
      unique: true,
      trim: true,
    },
    location: {
      type: String,
      required: [true, 'Location is required.'],
      trim: true,
    },
    pricePerHour: {
      type: Number,
      required: [true, 'Price per hour is required.'],
      min: [0, 'Price per hour cannot be negative.'],
    },
    latitude: {
      type: Number,
      min: [-90, 'Latitude must be between -90 and 90.'],
      max: [90, 'Latitude must be between -90 and 90.'],
    },
    longitude: {
      type: Number,
      min: [-180, 'Longitude must be between -180 and 180.'],
      max: [180, 'Longitude must be between -180 and 180.'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    peakPeriods: {
      type: [{
        startTime: { type: String, required: true },
        endTime: { type: String, required: true },
        multiplier: { type: Number, required: true, min: 1, max: 10 },
      }],
      default: [],
    },
    sensorOccupied: {
      type: Boolean,
      default: null,
    },
    sensorUpdatedAt: {
      type: Date,
      default: null,
    },
    sensorDeviceId: {
      type: String,
      trim: true,
      default: null,
    },
    reservations: [{
      booking: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Booking',
        required: true,
      },
      startTime: {
        type: Date,
        required: true,
      },
      endTime: {
        type: Date,
        required: true,
      },
    }],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true },
);

parkingSlotSchema.pre('validate', function validateCoordinates() {
  if ((this.latitude == null) !== (this.longitude == null)) {
    this.invalidate('latitude', 'Latitude and longitude must both be provided.');
  }
});

module.exports = mongoose.models.ParkingSlot || mongoose.model('ParkingSlot', parkingSlotSchema);
