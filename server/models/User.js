const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const ROLES = ['customer', 'owner', 'admin'];
const profilePhotoSchema = new mongoose.Schema({
  url: { type: String, required: true },
  publicId: { type: String, required: true },
  storage: { type: String, enum: ['cloudinary', 'local'], required: true },
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required.'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters.'],
      maxlength: [80, 'Full name must be at most 80 characters.'],
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address.'],
    },
    phone: {
      type: String,
      trim: true,
      default: undefined,
      match: [/^\+?\d{7,15}$/, 'Enter a valid phone number with 7 to 15 digits.'],
    },
    password: {
      type: String,
      required: [true, 'Password is required.'],
      minlength: [8, 'Password must be at least 8 characters long.'],
      select: false,
    },
    role: { type: String, enum: ROLES, default: 'customer', index: true },
    avatar: { type: profilePhotoSchema, default: null },
    status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
    isEmailVerified: { type: Boolean, default: false },
    emailOtpHash: { type: String, select: false },
    emailOtpExpiresAt: { type: Date, select: false },
    emailOtpAttempts: { type: Number, default: 0, select: false },
    emailOtpSentAt: { type: Date, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    // Incremented on logout / password change so older JWTs stop working.
    tokenVersion: { type: Number, default: 0, select: false },
    defaultVehicleNumber: { type: String, trim: true, uppercase: true, maxlength: 20, default: '' },
    defaultVehicleType: { type: String, enum: ['Car', 'Bike', 'SUV', 'EV'], default: 'Car' },
    lastLoginAt: { type: Date, default: null },
    // Set by an admin after checking a parking owner's identity/ownership documents.
    isOwnerVerified: { type: Boolean, default: false },
    ownerVerifiedAt: { type: Date, default: null },
    favoriteParkings: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Parking' }],
  },
  { timestamps: true },
);

userSchema.index({ createdAt: -1 });
userSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: {
      phone: { $type: 'string' },
    },
  },
);

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const user = this.toObject();
  delete user.password;
  delete user.emailOtpHash;
  delete user.emailOtpExpiresAt;
  delete user.emailOtpAttempts;
  delete user.emailOtpSentAt;
  delete user.passwordResetTokenHash;
  delete user.passwordResetExpiresAt;
  delete user.tokenVersion;
  delete user.__v;
  return user;
};

userSchema.statics.ROLES = ROLES;

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
