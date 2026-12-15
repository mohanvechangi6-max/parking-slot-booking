const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { normalizePhone, escapeHtml } = require('../utils/format');
const { generateOtp, randomToken, sha256, signAuthToken, safeEqual } = require('../utils/tokens');
const { sendEmail, layout, getEmailMode } = require('../services/emailService');
const { notify } = require('../services/notificationService');

const OTP_TTL_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;

const sendOtpEmail = async (user, otp) => sendEmail({
  to: user.email,
  subject: `${otp} is your ParkBay verification code`,
  text: `Your ParkBay verification code is ${otp}. It expires in ${OTP_TTL_MINUTES} minutes.`,
  html: layout('Verify your email', `<p>Hi ${escapeHtml(user.name)},</p>
<p>Use this code to verify your email address. It expires in ${OTP_TTL_MINUTES} minutes.</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:20px 0">${otp}</p>
<p style="color:#69756c">If you did not create a ParkBay account, you can ignore this email.</p>`),
});

const issueOtp = async (user) => {
  const otp = generateOtp();
  user.emailOtpHash = sha256(`${user._id}:${otp}`);
  user.emailOtpExpiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);
  user.emailOtpAttempts = 0;
  user.emailOtpSentAt = new Date();
  await user.save();
  await sendOtpEmail(user, otp);
  return otp;
};

// Local development without SMTP: emails are only printed in the API terminal,
// so hand the code to the page that asks for it. Never in production or with real email.
const devOtp = (otp) => (otp && !env.isProduction && getEmailMode() === 'console' ? { devOtp: otp } : {});

const authResponse = (user) => ({ success: true, token: signAuthToken(user), user: user.toSafeJSON() });

const register = async (req, res) => {
  const { name, email, role, password } = req.body;
  const phone = req.body.phone ? normalizePhone(req.body.phone) : undefined;

  const [existing, phoneOwner] = await Promise.all([
    User.findOne({ email }).select('+emailOtpSentAt'),
    phone ? User.findOne({ phone }).select('_id') : Promise.resolve(null),
  ]);

  // Registered before but never entered the code (e.g. the email did not arrive):
  // send a fresh code instead of blocking them with "already exists".
  // The original password is kept; only the email owner can finish verification.
  if (existing && !existing.isEmailVerified) {
    if (phoneOwner && String(phoneOwner._id) !== String(existing._id)) {
      throw new AppError(409, 'An account with this phone number already exists.', 'DUPLICATE_PHONE', { field: 'phone' });
    }
    const recentlySent = existing.emailOtpSentAt && Date.now() - existing.emailOtpSentAt.getTime() < OTP_RESEND_SECONDS * 1000;
    const otp = recentlySent ? null : await issueOtp(existing);
    return res.status(200).json({
      success: true,
      requiresVerification: true,
      resumed: true,
      email: existing.email,
      message: recentlySent
        ? `This email is already registered and waiting for verification. Enter the code we sent to ${existing.email} a moment ago. Your password is the one you chose the first time.`
        : `This email is already registered but not verified yet. We sent a new code to ${existing.email}. Your password is the one you chose the first time.`,
      ...devOtp(otp),
    });
  }
  if (existing) throw new AppError(409, 'An account with this email already exists. Please log in.', 'DUPLICATE_EMAIL', { field: 'email' });
  if (phoneOwner) throw new AppError(409, 'An account with this phone number already exists.', 'DUPLICATE_PHONE', { field: 'phone' });

  let user;
  try {
    user = await User.create({ name, email, phone, role, password, isEmailVerified: false });
  } catch (error) {
    // Two submits at once (double click): the unique index catches the second one.
    if (error?.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0] === 'phone' ? 'phone' : 'email';
      throw new AppError(409, `An account with this ${field === 'phone' ? 'phone number' : 'email'} already exists.`, field === 'phone' ? 'DUPLICATE_PHONE' : 'DUPLICATE_EMAIL', { field });
    }
    throw error;
  }
  const otp = await issueOtp(user);

  res.status(201).json({
    success: true,
    requiresVerification: true,
    email: user.email,
    message: `We sent a 6-digit verification code to ${user.email}.`,
    ...devOtp(otp),
  });
};

const verifyOtp = async (req, res) => {
  const { email, otp } = req.body;
  const user = await User.findOne({ email }).select('+emailOtpHash +emailOtpExpiresAt +emailOtpAttempts +tokenVersion');
  const invalid = new AppError(400, 'The verification code is incorrect or has expired.', 'INVALID_OTP');
  if (!user) throw invalid;
  if (user.isEmailVerified) throw new AppError(400, 'This email is already verified. Please log in.', 'ALREADY_VERIFIED');
  if (!user.emailOtpHash || !user.emailOtpExpiresAt || user.emailOtpExpiresAt < new Date()) {
    throw new AppError(400, 'The verification code has expired. Request a new one.', 'OTP_EXPIRED');
  }
  if (user.emailOtpAttempts >= OTP_MAX_ATTEMPTS) {
    throw new AppError(429, 'Too many incorrect attempts. Request a new code.', 'OTP_LOCKED');
  }
  if (!safeEqual(sha256(`${user._id}:${otp}`), user.emailOtpHash)) {
    await User.updateOne({ _id: user._id }, { $inc: { emailOtpAttempts: 1 } });
    throw invalid;
  }

  user.isEmailVerified = true;
  user.emailOtpHash = undefined;
  user.emailOtpExpiresAt = undefined;
  user.emailOtpAttempts = 0;
  user.lastLoginAt = new Date();
  await user.save();

  notify(user._id, {
    type: 'registration',
    title: 'Welcome to ParkBay',
    message: user.role === 'owner'
      ? 'Your owner account is ready. Add your first parking location to start receiving bookings.'
      : 'Your account is ready. Search nearby parking and reserve a slot in seconds.',
    link: user.role === 'owner' ? '/owner/parkings/new' : '/parkings',
  }, { subject: 'Welcome to ParkBay' });

  res.json(authResponse(user));
};

const resendOtp = async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select('+emailOtpSentAt');
  // Same response whether or not the account exists, to avoid account enumeration.
  const response = { success: true, message: 'If this email is awaiting verification, a new code has been sent.' };
  if (!user || user.isEmailVerified) return res.json(response);
  const secondsSinceLast = user.emailOtpSentAt ? (Date.now() - user.emailOtpSentAt.getTime()) / 1000 : Infinity;
  if (secondsSinceLast < OTP_RESEND_SECONDS) {
    throw new AppError(429, `Please wait ${Math.ceil(OTP_RESEND_SECONDS - secondsSinceLast)} seconds before requesting another code.`, 'OTP_COOLDOWN');
  }
  const otp = await issueOtp(user);
  return res.json({ ...response, ...devOtp(otp) });
};

const login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+password +tokenVersion +emailOtpSentAt');
  if (!user || !(await user.comparePassword(password))) {
    throw new AppError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }
  if (user.status === 'suspended') throw new AppError(403, 'This account has been suspended. Contact support.', 'ACCOUNT_SUSPENDED');
  if (!user.isEmailVerified) {
    const recentlySent = user.emailOtpSentAt && Date.now() - user.emailOtpSentAt.getTime() < OTP_RESEND_SECONDS * 1000;
    const otp = recentlySent ? null : await issueOtp(user);
    throw new AppError(403, 'Please verify your email. We sent a verification code to your inbox.', 'EMAIL_NOT_VERIFIED', { email: user.email, ...devOtp(otp) });
  }
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  res.json(authResponse(user));
};

const logout = async (req, res) => {
  // Invalidate every token issued for this user so a stolen token cannot be reused.
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  res.json({ success: true, message: 'You have been logged out.' });
};

const getMe = async (req, res) => {
  res.json({ success: true, user: req.user.toSafeJSON() });
};

const forgotPassword = async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user && user.status === 'active') {
    const token = randomToken(32);
    user.passwordResetTokenHash = sha256(token);
    user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60_000);
    await user.save();
    const link = `${env.appUrl}/reset-password?token=${token}`;
    await sendEmail({
      to: user.email,
      subject: 'Reset your ParkBay password',
      text: `Reset your ParkBay password using this link (valid for 30 minutes): ${link}`,
      html: layout('Reset your password', `<p>Hi ${escapeHtml(user.name)},</p>
<p>We received a request to reset your password. This link is valid for 30 minutes.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d4f9f;color:#fff;padding:12px 18px;border-radius:10px;font-weight:700">Reset password</a></p>
<p style="color:#69756c">If you did not request this, you can ignore this email.</p>`),
    });
  }
  res.json({ success: true, message: 'If an account exists for that email, a password reset link has been sent.' });
};

const resetPassword = async (req, res) => {
  const user = await User.findOne({
    passwordResetTokenHash: sha256(req.body.token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpiresAt +tokenVersion');
  if (!user) throw new AppError(400, 'This password reset link is invalid or has expired. Request a new one.', 'INVALID_RESET_TOKEN');

  user.password = req.body.password;
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  // Possession of the emailed link proves ownership of the address.
  user.isEmailVerified = true;
  await user.save();
  res.json({ success: true, message: 'Your password has been updated. You can now log in.' });
};

module.exports = { register, verifyOtp, resendOtp, login, logout, getMe, forgotPassword, resetPassword };
