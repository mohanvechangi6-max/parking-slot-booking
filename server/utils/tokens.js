const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const signAuthToken = (user) => jwt.sign(
  { id: user._id.toString(), v: user.tokenVersion || 0 },
  env.jwtSecret,
  { expiresIn: env.jwtExpiresIn },
);

const verifyAuthToken = (token) => jwt.verify(token, env.jwtSecret);

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

const generateOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

const safeEqual = (first, second) => {
  if (typeof first !== 'string' || typeof second !== 'string') return false;
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Human-friendly, unguessable booking reference, e.g. PB-261214-7KQ2M9XA
const bookingCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generateBookingCode = (date = new Date()) => {
  const stamp = date.toISOString().slice(2, 10).replace(/-/g, '');
  const random = Array.from(crypto.randomBytes(8), (byte) => bookingCodeAlphabet[byte % bookingCodeAlphabet.length]).join('');
  return `PB-${stamp}-${random}`;
};

module.exports = {
  signAuthToken,
  verifyAuthToken,
  sha256,
  randomToken,
  generateOtp,
  safeEqual,
  generateBookingCode,
};
