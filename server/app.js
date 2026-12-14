const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const env = require('./config/env');
const { apiLimiter } = require('./middleware/rateLimiters');
const sanitizeInput = require('./middleware/sanitize');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const paymentController = require('./controllers/paymentController');
const razorpay = require('./services/razorpayService');
const { getEmailMode } = require('./services/emailService');
const { uploadsRoot, useCloudinary } = require('./services/storageService');

// Any port on this machine, e.g. http://localhost:5173 or http://127.0.0.1:5174.
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const corsOrigin = (origin, callback) => {
  // Allow same-origin / server-to-server requests (no Origin header) and the configured client URLs.
  if (!origin) return callback(null, true);
  const normalized = origin.replace(/\/$/, '');
  if (env.clientUrls.includes(normalized)) return callback(null, true);
  // In development Vite moves to the next free port (5173 -> 5174 -> ...) when one is taken,
  // so a fixed CLIENT_URL silently blocks the browser. Production keeps the exact allowlist.
  if (!env.isProduction && LOOPBACK_ORIGIN.test(normalized)) return callback(null, true);
  if (!env.isTest) console.warn(`CORS: blocked request from origin ${normalized}. Add it to CLIENT_URL in server/.env.`);
  return callback(null, false);
};

const createApp = () => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: corsOrigin, credentials: true }));

  // Razorpay webhooks need the raw body for signature verification.
  app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }), paymentController.handleWebhook);

  app.use(express.json({ limit: '200kb' }));
  app.use(sanitizeInput);
  app.use('/uploads', express.static(uploadsRoot, { maxAge: '7d', fallthrough: false }));

  app.get('/api/health', (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    res.status(dbUp ? 200 : 503).json({
      success: dbUp,
      service: 'parkbay-api',
      database: dbUp ? 'connected' : 'disconnected',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', apiLimiter);
  app.use('/api', (req, res, next) => {
    if (mongoose.connection.readyState === 1) return next();
    return res.status(503).json({ success: false, message: 'Database is not connected. Check MONGO_URI and restart the API.' });
  });

  // Public, non-secret runtime configuration for the frontend.
  app.get('/api/config', (req, res) => res.json({
    success: true,
    config: {
      paymentsEnabled: razorpay.isConfigured(),
      razorpayKeyId: env.razorpay.keyId || null,
      currency: env.currency,
      timezone: env.timezone,
      holdMinutes: env.booking.holdMinutes,
      cancellationCutoffMinutes: env.booking.cancellationCutoffMinutes,
      checkInGraceMinutes: env.booking.checkInGraceMinutes,
      overstayGraceMinutes: env.booking.overstayGraceMinutes,
      maxUnpaidOfflineBookings: env.booking.maxUnpaidOfflineBookings,
      emailDelivery: getEmailMode(),
      photoStorage: useCloudinary() ? 'cloudinary' : 'local',
    },
  }));

  const { users, notifications } = require('./routes/userRoutes');
  app.use('/api/auth', require('./routes/authRoutes'));
  app.use('/api/users', users);
  app.use('/api/notifications', notifications);
  app.use('/api/parkings', require('./routes/parkingRoutes'));
  app.use('/api/slots', require('./routes/slotRoutes'));
  app.use('/api/bookings', require('./routes/bookingRoutes'));
  app.use('/api/payments', require('./routes/paymentRoutes'));
  app.use('/api/owner', require('./routes/ownerRoutes'));
  app.use('/api/admin', require('./routes/adminRoutes'));
  app.use('/api/complaints', require('./routes/complaintRoutes'));

  app.use(notFound);
  app.use(errorHandler);
  return app;
};

module.exports = { createApp, corsOrigin };
