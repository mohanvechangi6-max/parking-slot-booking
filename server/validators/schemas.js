const { z } = require('zod');
const { PARKING_TYPES } = require('../utils/parkingTypes');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier.');
const time = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:MM (24-hour) time.');
const vehicleType = z.enum(['Car', 'Bike', 'SUV', 'EV'], { error: 'Choose a valid vehicle type.' });
const email = z.string().trim().toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address.').max(254);
const phone = z.string().trim().refine((value) => {
  const digits = value.replace(/\D/g, '');
  return /^\+?[\d\s\-()]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
}, 'Enter a valid phone number with 7 to 15 digits.');
const password = z.string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password must be at most 128 characters long.')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Password must contain at least one letter and one number.');
const name = z.string().trim().min(2, 'Full name must be at least 2 characters.').max(80, 'Full name is too long.')
  .regex(/^[\p{L}\p{M}' .-]+$/u, 'Full name can only contain letters, spaces, apostrophes, dots and hyphens.');
const vehicleNumber = z.string().trim().toUpperCase().regex(/^[A-Z0-9 -]{4,20}$/, 'Enter a valid vehicle registration number.')
  .transform((value) => value.replace(/\s+/g, ' '));
const isoDate = z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), 'Invalid date/time.');
const page = z.coerce.number().int().min(1).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);
const boolString = z.enum(['true', 'false']).transform((value) => value === 'true');

const idParams = z.object({ id: objectId });

const auth = {
  register: z.object({
    name,
    email,
    phone: phone.optional(),
    role: z.enum(['customer', 'owner'], { error: 'Choose Customer or Parking Owner.' }),
    password,
    confirmPassword: z.string(),
  }).refine((data) => data.password === data.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] }),
  login: z.object({ email, password: z.string().min(1, 'Password is required.').max(128) }),
  verifyOtp: z.object({ email, otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your email.') }),
  email: z.object({ email }),
  resetPassword: z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/, 'This reset link is invalid.'),
    password,
    confirmPassword: z.string(),
  }).refine((data) => data.password === data.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] }),
};

const user = {
  updateProfile: z.object({
    name: name.optional(),
    phone: z.union([phone, z.literal('')]).optional(),
    defaultVehicleNumber: z.union([vehicleNumber, z.literal('')]).optional(),
    defaultVehicleType: vehicleType.optional(),
  }).strict(),
  changePassword: z.object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: password,
    confirmPassword: z.string(),
  }).refine((data) => data.newPassword === data.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] }),
};

const parkingBase = {
  name: z.string().trim().min(3, 'Parking name must be at least 3 characters.').max(120),
  description: z.string().trim().max(2000).optional().default(''),
  address: z.object({
    line1: z.string().trim().min(3, 'Street address is required.').max(200),
    city: z.string().trim().min(2, 'City is required.').max(80),
    state: z.string().trim().max(80).optional().default(''),
    postalCode: z.string().trim().max(12).optional().default(''),
  }),
  parkingType: z.enum(PARKING_TYPES, { error: 'Choose a valid parking type.' }).default('open_air'),
  latitude: z.coerce.number().min(-90, 'Latitude must be between -90 and 90.').max(90, 'Latitude must be between -90 and 90.'),
  longitude: z.coerce.number().min(-180, 'Longitude must be between -180 and 180.').max(180, 'Longitude must be between -180 and 180.'),
  hourlyPrice: z.coerce.number().min(1, 'Hourly price must be at least ₹1.').max(100000),
  dailyPrice: z.union([z.coerce.number().min(1, 'Daily price must be at least ₹1.').max(1000000), z.null()]).optional().default(null),
  isOpen24Hours: z.boolean().optional().default(false),
  openingTime: time.optional().default('08:00'),
  closingTime: time.optional().default('22:00'),
  totalSlots: z.coerce.number().int('Total slots must be a whole number.').min(1, 'At least one slot is required.').max(2000),
  vehicleTypes: z.array(vehicleType).min(1, 'Select at least one vehicle type.').max(4),
  amenities: z.array(z.string().trim().min(1).max(40)).max(15).optional().default([]),
  autoApproveBookings: z.boolean().optional().default(true),
  acceptsOfflinePayment: z.boolean().optional().default(true),
  isAcceptingBookings: z.boolean().optional().default(true),
};

const hoursRefinement = (data) => data.isOpen24Hours || !data.openingTime || !data.closingTime || data.closingTime > data.openingTime;
const hoursMessage = { message: 'Closing time must be after opening time (or choose open 24 hours).', path: ['closingTime'] };

const parking = {
  create: z.object(parkingBase).refine(hoursRefinement, hoursMessage),
  // Partial update: strip defaults so omitted fields stay untouched.
  update: z.object(Object.fromEntries(Object.entries(parkingBase).map(([key, schema]) => {
    let inner = schema;
    while (inner.def && ['default', 'optional'].includes(inner.def.type)) inner = inner.def.innerType;
    return [key, inner.optional()];
  }))).refine(hoursRefinement, hoursMessage),
  search: z.object({
    q: z.string().trim().max(100).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().min(0.5).max(100).default(10),
    start: isoDate.optional(),
    end: isoDate.optional(),
    vehicleType: vehicleType.optional(),
    parkingType: z.enum(PARKING_TYPES, { error: 'Choose a valid parking type.' }).optional(),
    amenities: z.string().trim().max(600).optional().default('').transform((value) => [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))])
      .refine((items) => items.every((item) => item.length <= 40), 'Facility names must be at most 40 characters.'),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    favoritesOnly: boolString.optional(),
    sort: z.enum(['recommended', 'distance', 'price', 'rating', 'availability']).default('recommended'),
    page,
    limit,
  }),
  quote: z.object({ start: isoDate, end: isoDate, vehicleType: vehicleType.optional() }),
  timeslots: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'), vehicleType: vehicleType.optional() }),
  photoParams: z.object({ id: objectId, photoId: objectId }),
  review: z.object({
    bookingId: objectId,
    rating: z.coerce.number().int().min(1, 'Rating must be 1–5.').max(5, 'Rating must be 1–5.'),
    comment: z.string().trim().max(1000).optional().default(''),
  }),
};

const slot = {
  add: z.object({
    count: z.coerce.number().int().min(1).max(500).default(1),
    prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{0,6}$/, 'Prefix can contain letters, digits and hyphens (max 6).').optional().default(''),
    vehicleType: z.enum(['Any', 'Car', 'Bike', 'SUV', 'EV']).default('Any'),
  }),
  update: z.object({
    slotNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, 'Slot number can contain letters, digits and hyphens.').optional(),
    vehicleType: z.enum(['Any', 'Car', 'Bike', 'SUV', 'EV']).optional(),
    isActive: z.boolean().optional(),
  }).strict(),
  sensor: z.object({
    slotId: objectId,
    isOccupied: z.boolean(),
    observedAt: isoDate,
  }),
};

const booking = {
  create: z.object({
    parkingId: objectId,
    slotId: objectId.optional(),
    startTime: isoDate,
    endTime: isoDate,
    vehicleType,
    vehicleNumber,
    paymentMethod: z.enum(['online', 'offline']).default('online'),
  }),
  collect: z.object({ method: z.enum(['cash', 'upi', 'card'], { error: 'Choose cash, UPI or card.' }) }),
  mine: z.object({ scope: z.enum(['upcoming', 'history', 'all']).default('all'), page, limit }),
  cancel: z.object({ reason: z.string().trim().max(300).optional().default('') }),
  scan: z.object({ code: z.string().trim().min(10).max(200) }),
  ownerList: z.object({
    status: z.enum(['pending', 'confirmed', 'active', 'completed', 'cancelled', 'expired', 'live', 'awaiting']).optional(),
    parkingId: objectId.optional(),
    q: z.string().trim().max(60).optional(),
    page,
    limit,
  }),
};

const payment = {
  verify: z.object({
    razorpay_order_id: z.string().trim().min(5).max(100),
    razorpay_payment_id: z.string().trim().min(5).max(100),
    razorpay_signature: z.string().trim().regex(/^[a-f0-9]{64}$/, 'Invalid payment signature.'),
  }),
  failure: z.object({
    razorpay_order_id: z.string().trim().min(5).max(100),
    razorpay_payment_id: z.string().trim().max(100).optional(),
    reason: z.string().trim().max(300).optional().default('Payment was not completed.'),
  }),
  list: z.object({ page, limit }),
};

const admin = {
  users: z.object({ q: z.string().trim().max(60).optional(), role: z.enum(['customer', 'owner', 'admin']).optional(), status: z.enum(['active', 'suspended']).optional(), verified: boolString.optional(), page, limit }),
  userStatus: z.object({ status: z.enum(['active', 'suspended']) }),
  ownerVerification: z.object({ verified: z.boolean(), note: z.string().trim().max(300).optional().default('') }),
  parkings: z.object({ status: z.enum(['pending', 'approved', 'rejected', 'suspended', 'archived']).optional(), q: z.string().trim().max(60).optional(), page, limit }),
  parkingStatus: z.object({ status: z.enum(['approved', 'rejected', 'suspended']), reason: z.string().trim().max(500).optional().default('') }),
  bookings: z.object({ status: z.enum(['pending', 'confirmed', 'active', 'completed', 'cancelled', 'expired']).optional(), q: z.string().trim().max(60).optional(), page, limit }),
  payments: z.object({ status: z.enum(['created', 'paid', 'failed', 'cancelled', 'refund_pending', 'refunded']).optional(), page, limit }),
  analytics: z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }),
  report: z.object({ from: isoDate.optional(), to: isoDate.optional() }),
};

const notification = { list: z.object({ page, limit, unread: boolString.optional() }) };

const complaintStatus = z.enum(['open', 'in_progress', 'resolved', 'closed']);
const complaint = {
  create: z.object({
    category: z.enum(['booking', 'payment', 'refund', 'parking_facility', 'owner', 'account', 'other'], { error: 'Choose a complaint category.' }),
    subject: z.string().trim().min(3, 'Subject must be at least 3 characters.').max(120, 'Subject is too long.'),
    message: z.string().trim().min(10, 'Describe the problem in at least 10 characters.').max(2000, 'Message is too long.'),
    bookingId: objectId.optional(),
  }),
  message: z.object({ message: z.string().trim().min(1, 'Write a message.').max(2000, 'Message is too long.') }),
  list: z.object({ status: complaintStatus.optional(), page, limit }),
  adminList: z.object({ status: complaintStatus.optional(), q: z.string().trim().max(60).optional(), page, limit }),
  status: z.object({ status: complaintStatus, note: z.string().trim().max(2000).optional().default('') }),
};

module.exports = { objectId, idParams, auth, user, parking, slot, booking, payment, admin, notification, complaint };
