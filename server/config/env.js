const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env'), quiet: true });

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const jwtSecret = process.env.JWT_SECRET || (isProduction ? '' : 'development-only-secret-change-me');
if (!jwtSecret) {
  throw new Error('JWT_SECRET must be set in production.');
}

const productionClientUrl = 'https://parking-slot-booking-frontend.onrender.com';
const clientUrlDefaults = isProduction
  ? productionClientUrl
  : 'http://localhost:5173,http://127.0.0.1:5173';
const clientUrls = [...new Set([
  ...(process.env.CLIENT_URL || clientUrlDefaults)
  .split(',')
  .map((url) => url.trim().replace(/\/$/, ''))
  .filter(Boolean),
  ...(isProduction ? [productionClientUrl] : []),
])];

const env = {
  nodeEnv,
  isProduction,
  isTest,
  port: toInt(process.env.PORT, 5000),
  mongoUri: process.env.MONGO_URI || (isProduction ? '' : 'mongodb://127.0.0.1:27017/parkbay'),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientUrls,
  // The first CLIENT_URL is used to build links in emails.
  appUrl: clientUrls[0],
  timezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  currency: 'INR',
  booking: {
    holdMinutes: toInt(process.env.CHECKOUT_HOLD_MINUTES, 10),
    cancellationCutoffMinutes: toInt(process.env.CANCELLATION_CUTOFF_MINUTES, 60),
    reminderMinutes: toInt(process.env.REMINDER_MINUTES_BEFORE, 60),
    checkInGraceMinutes: toInt(process.env.CHECK_IN_GRACE_MINUTES, 15),
    overstayGraceMinutes: toInt(process.env.OVERSTAY_GRACE_MINUTES, 10),
    endingSoonMinutes: toInt(process.env.ENDING_SOON_MINUTES, 15),
    maxUnpaidOfflineBookings: toInt(process.env.MAX_UNPAID_OFFLINE_BOOKINGS, 3),
    maxAdvanceDays: toInt(process.env.MAX_ADVANCE_BOOKING_DAYS, 60),
    maxDurationDays: toInt(process.env.MAX_BOOKING_DURATION_DAYS, 30),
  },
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.EMAIL_FROM || 'ParkBay <no-reply@parkbay.local>',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  sensorApiKey: process.env.SENSOR_API_KEY || '',
  publicServerUrl: (process.env.PUBLIC_SERVER_URL || `http://localhost:${toInt(process.env.PORT, 5000)}`).replace(/\/$/, ''),
};

module.exports = env;
