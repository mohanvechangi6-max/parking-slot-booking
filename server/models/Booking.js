const mongoose = require('mongoose');

const BOOKING_STATUSES = ['pending', 'confirmed', 'active', 'completed', 'cancelled', 'expired'];
const PAYMENT_STATUSES = ['unpaid', 'paid', 'failed', 'refund_pending', 'refunded'];

const bookingSchema = new mongoose.Schema(
  {
    bookingCode: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    parking: { type: mongoose.Schema.Types.ObjectId, ref: 'Parking', required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    slot: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSlot', default: null },
    slotNumber: { type: String, default: '' },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    vehicleType: { type: String, enum: ['Car', 'Bike', 'SUV', 'EV'], default: 'Car' },
    vehicleNumber: { type: String, required: [true, 'Vehicle number is required.'], trim: true, uppercase: true, maxlength: 20 },
    pricing: {
      hourlyPrice: Number,
      dailyPrice: Number,
      days: Number,
      extraHours: Number,
      billedHours: Number,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: BOOKING_STATUSES, default: 'pending', index: true },
    approvalStatus: {
      type: String,
      enum: ['not_required', 'awaiting', 'approved', 'rejected'],
      default: 'not_required',
    },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid' },
    // online = Razorpay at booking time; offline = paid at the parking counter (cash/UPI/card).
    paymentMethod: { type: String, enum: ['online', 'offline'], default: 'online' },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    holdExpiresAt: { type: Date, default: null },
    qrToken: { type: String, default: null },
    checkedInAt: { type: Date, default: null },
    checkedOutAt: { type: Date, default: null },
    // Time beyond the booked departure (after the grace period), charged per started hour.
    overstayMinutes: { type: Number, default: 0, min: 0 },
    overstayCharge: { type: Number, default: 0, min: 0 },
    endReminderSentAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: String, enum: ['customer', 'owner', 'admin', 'system', null], default: null },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: '' },
    refundAmount: { type: Number, default: 0 },
    reminderSentAt: { type: Date, default: null },
    reviewed: { type: Boolean, default: false },
  },
  { timestamps: true },
);

bookingSchema.index({ status: 1, holdExpiresAt: 1 });
bookingSchema.index({ status: 1, startTime: 1 });
bookingSchema.index({ status: 1, endTime: 1 });
bookingSchema.index({ user: 1, paymentMethod: 1, paymentStatus: 1, status: 1 });
bookingSchema.index({ user: 1, startTime: -1 });
bookingSchema.index({ owner: 1, createdAt: -1 });
bookingSchema.index({ qrToken: 1 }, { unique: true, partialFilterExpression: { qrToken: { $type: 'string' } } });

bookingSchema.pre('validate', function validateTimes() {
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate('endTime', 'Departure must be after arrival.');
  }
});

bookingSchema.statics.STATUSES = BOOKING_STATUSES;

module.exports = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
