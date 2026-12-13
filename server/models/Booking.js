const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User is required.'],
    },
    slot: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ParkingSlot',
      required: [true, 'Parking slot is required.'],
    },
    startTime: {
      type: Date,
      required: [true, 'Start time is required.'],
    },
    endTime: {
      type: Date,
      required: [true, 'End time is required.'],
    },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'completed', 'cancelled', 'expired'],
      default: 'pending',
    },
    totalFee: {
      type: Number,
      default: 0,
      min: [0, 'Total fee cannot be negative.'],
    },
    basePricePerHour: {
      type: Number,
      min: [0, 'Hourly rate cannot be negative.'],
    },
    peakPeriods: {
      type: [{
        startTime: { type: String, required: true },
        endTime: { type: String, required: true },
        multiplier: { type: Number, required: true, min: 1, max: 10 },
      }],
      default: [],
    },
    paymentExpiresAt: {
      type: Date,
      default: null,
    },
    vehicleType: {
      type: String,
      enum: ['Car', 'SUV', 'Bike', 'Electric Vehicle'],
      default: 'Car',
    },
    vehicleNumber: {
      type: String,
      trim: true,
      uppercase: true,
    },
    paymentMethod: {
      type: String,
      enum: ['UPI', 'Credit / Debit Card', 'Cash'],
      default: 'UPI',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
    },
    paidAt: {
      type: Date,
      default: null,
    },
    refundStatus: {
      type: String,
      enum: ['not_applicable', 'pending', 'refunded'],
      default: 'not_applicable',
    },
    entryTime: {
      type: Date,
      default: null,
    },
    exitTime: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

bookingSchema.index({ status: 1, paymentStatus: 1, paymentExpiresAt: 1 });

bookingSchema.pre('validate', function validateTimeRange() {
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate('endTime', 'End time must be after start time.');
  }
});

module.exports = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
