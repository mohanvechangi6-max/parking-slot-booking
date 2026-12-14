const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

const build = (windowMinutes, limit, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // Automated tests exercise auth endpoints many times; the limiter itself is
  // covered separately by enabling RATE_LIMIT_IN_TESTS.
  skip: () => env.isTest && process.env.RATE_LIMIT_IN_TESTS !== 'true',
  handler: (req, res) => res.status(429).json({ success: false, code: 'RATE_LIMITED', message }),
});

const authLimiter = build(15, 20, 'Too many attempts. Please wait 15 minutes and try again.');
const otpLimiter = build(15, 10, 'Too many verification attempts. Please wait 15 minutes and try again.');
const apiLimiter = build(1, 300, 'Too many requests. Please slow down.');

module.exports = { authLimiter, otpLimiter, apiLimiter };
