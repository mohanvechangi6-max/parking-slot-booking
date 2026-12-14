const express = require('express');
const controller = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter, otpLimiter } = require('../middleware/rateLimiters');
const validate = require('../middleware/validate');
const { auth } = require('../validators/schemas');

const router = express.Router();

router.post('/register', authLimiter, validate({ body: auth.register }), controller.register);
router.post('/verify-otp', otpLimiter, validate({ body: auth.verifyOtp }), controller.verifyOtp);
router.post('/resend-otp', otpLimiter, validate({ body: auth.email }), controller.resendOtp);
router.post('/login', authLimiter, validate({ body: auth.login }), controller.login);
router.post('/forgot-password', authLimiter, validate({ body: auth.email }), controller.forgotPassword);
router.post('/reset-password', authLimiter, validate({ body: auth.resetPassword }), controller.resetPassword);
router.post('/logout', protect, controller.logout);
router.get('/me', protect, controller.getMe);

module.exports = router;
