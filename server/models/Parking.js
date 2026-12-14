const mongoose = require('mongoose');
const { PARKING_TYPES } = require('../utils/parkingTypes');

const VEHICLE_TYPES = ['Car', 'Bike', 'SUV', 'EV'];
const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const photoSchema = new mongoose.Schema({
  url: { type: String, required: true },
  publicId: { type: String, default: '' },
  storage: { type: String, enum: ['cloudinary', 'local'], required: true },
}, { _id: true, timestamps: false });

const parkingSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: [true, 'Parking name is required.'], trim: true, minlength: 3, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    address: {
      line1: { type: String, required: [true, 'Street address is required.'], trim: true, maxlength: 200 },
      city: { type: String, required: [true, 'City is required.'], trim: true, maxlength: 80 },
      state: { type: String, trim: true, maxlength: 80, default: '' },
      postalCode: { type: String, trim: true, maxlength: 12, default: '' },
    },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      // [longitude, latitude]
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (value) => Array.isArray(value) && value.length === 2
            && value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90,
          message: 'Coordinates must be [longitude, latitude] within valid ranges.',
        },
      },
    },
    photos: { type: [photoSchema], default: [] },
    parkingType: { type: String, enum: PARKING_TYPES, default: 'open_air' },
    hourlyPrice: { type: Number, required: [true, 'Hourly price is required.'], min: [0, 'Hourly price cannot be negative.'] },
    dailyPrice: { type: Number, min: [0, 'Daily price cannot be negative.'], default: null },
    isOpen24Hours: { type: Boolean, default: false },
    openingTime: { type: String, match: [timePattern, 'Opening time must be HH:MM.'], default: '08:00' },
    closingTime: { type: String, match: [timePattern, 'Closing time must be HH:MM.'], default: '22:00' },
    totalSlots: { type: Number, required: true, min: [1, 'At least one slot is required.'], max: [2000, 'At most 2000 slots are supported.'] },
    vehicleTypes: { type: [{ type: String, enum: VEHICLE_TYPES }], default: ['Car'] },
    amenities: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    // Admin verification workflow.
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended', 'archived'],
      default: 'pending',
      index: true,
    },
    statusReason: { type: String, trim: true, maxlength: 500, default: '' },
    // Owner can temporarily stop accepting bookings.
    isAcceptingBookings: { type: Boolean, default: true },
    // When false, paid bookings wait for the owner's approval.
    autoApproveBookings: { type: Boolean, default: true },
    // Lets customers reserve now and pay at the counter (cash/UPI/card).
    acceptsOfflinePayment: { type: Boolean, default: true },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

parkingSchema.index({ location: '2dsphere' });
parkingSchema.index({ status: 1, isAcceptingBookings: 1 });
parkingSchema.index({ name: 'text', 'address.line1': 'text', 'address.city': 'text', description: 'text' });

parkingSchema.pre('validate', function validateHours() {
  if (!this.isOpen24Hours && this.openingTime && this.closingTime && this.closingTime <= this.openingTime) {
    this.invalidate('closingTime', 'Closing time must be after opening time (or mark the parking as open 24 hours).');
  }
});

parkingSchema.statics.VEHICLE_TYPES = VEHICLE_TYPES;

module.exports = mongoose.models.Parking || mongoose.model('Parking', parkingSchema);
