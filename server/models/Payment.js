const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    parking: { type: mongoose.Schema.Types.ObjectId, ref: 'Parking', required: true, index: true },
    receiptNumber: { type: String, required: true, unique: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    // razorpay = paid online; offline = collected by the owner at the parking.
    provider: { type: String, enum: ['razorpay', 'offline'], default: 'razorpay' },
    razorpayOrderId: { type: String, default: null },
    razorpayPaymentId: { type: String, default: null },
    razorpaySignature: { type: String, default: null, select: false },
    method: { type: String, default: '' },
    status: {
      type: String,
      enum: ['created', 'paid', 'failed', 'cancelled', 'refund_pending', 'refunded'],
      default: 'created',
      index: true,
    },
    failureReason: { type: String, default: '' },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paidAt: { type: Date, default: null, index: true },
    refund: {
      id: { type: String, default: null },
      amount: { type: Number, default: 0 },
      status: { type: String, enum: ['none', 'pending', 'processed', 'failed'], default: 'none' },
      reason: { type: String, default: '' },
      error: { type: String, default: '' },
      requestedAt: { type: Date, default: null },
      processedAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);

paymentSchema.index({ razorpayPaymentId: 1 }, { sparse: true });
// Unique for online payments only; offline payments have no Razorpay order.
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string' } } });

module.exports = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
