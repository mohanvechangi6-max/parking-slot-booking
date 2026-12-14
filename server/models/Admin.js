const mongoose = require('mongoose');

const PERMISSIONS = ['users', 'parkings', 'bookings', 'payments', 'reports'];

// Admin profile linked to a User with role "admin". Holds granular permissions
// and an audit trail of administrative actions.
const adminSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    permissions: { type: [{ type: String, enum: PERMISSIONS }], default: PERMISSIONS },
    isSuperAdmin: { type: Boolean, default: false },
    lastActiveAt: { type: Date, default: null },
    auditLog: {
      type: [{
        action: { type: String, required: true },
        targetType: { type: String, required: true },
        targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
        details: { type: String, default: '' },
        at: { type: Date, default: Date.now },
      }],
      default: [],
    },
  },
  { timestamps: true },
);

adminSchema.statics.PERMISSIONS = PERMISSIONS;

adminSchema.statics.log = function log(userId, action, targetType, targetId, details = '') {
  return this.updateOne(
    { user: userId },
    {
      $set: { lastActiveAt: new Date() },
      $push: { auditLog: { $each: [{ action, targetType, targetId, details }], $slice: -500 } },
    },
  );
};

module.exports = mongoose.models.Admin || mongoose.model('Admin', adminSchema);
