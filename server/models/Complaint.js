const mongoose = require('mongoose');

const CATEGORIES = ['booking', 'payment', 'refund', 'parking_facility', 'owner', 'account', 'other'];
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];

const messageSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: { type: String, enum: ['customer', 'owner', 'admin'], required: true },
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A support ticket raised by a customer or parking owner and handled by admins.
const complaintSchema = new mongoose.Schema(
  {
    ticketCode: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    raisedByRole: { type: String, enum: ['customer', 'owner'], required: true },
    category: { type: String, enum: CATEGORIES, required: true },
    subject: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    parking: { type: mongoose.Schema.Types.ObjectId, ref: 'Parking', default: null },
    status: { type: String, enum: STATUSES, default: 'open' },
    messages: { type: [messageSchema], default: [] },
    lastActivityAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

complaintSchema.index({ user: 1, createdAt: -1 });
complaintSchema.index({ status: 1, lastActivityAt: -1 });

complaintSchema.statics.CATEGORIES = CATEGORIES;
complaintSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema);
