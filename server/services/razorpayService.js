const crypto = require('crypto');
const Razorpay = require('razorpay');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { safeEqual } = require('../utils/tokens');

let client = null;

const isConfigured = () => Boolean(env.razorpay.keyId && env.razorpay.keySecret);

const getClient = () => {
  if (client) return client;
  if (!isConfigured()) {
    throw new AppError(
      503,
      'Online payments are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the server.',
      'PAYMENTS_NOT_CONFIGURED',
    );
  }
  client = new Razorpay({ key_id: env.razorpay.keyId, key_secret: env.razorpay.keySecret });
  return client;
};

// Test hook: integration tests inject a client that mimics Razorpay's API so the
// real signature-verification code path can be exercised without network access.
const setClientForTesting = (testClient) => { client = testClient; };

const assertReady = () => { getClient(); };

const describeError =(error) => error?.error?.description || error?.message || 'Payment gateway error.';

const createOrder = async ({ amountPaise, receipt, notes }) => {
  try {
    return await getClient().orders.create({ amount: amountPaise, currency: env.currency, receipt, notes });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, `Unable to start payment: ${describeError(error)}`, 'GATEWAY_ERROR');
  }
};

const fetchPayment = async (paymentId) => {
  try {
    return await getClient().payments.fetch(paymentId);
  } catch (error) {
    throw new AppError(502, `Unable to verify the payment with Razorpay: ${describeError(error)}`, 'GATEWAY_ERROR');
  }
};

const capturePayment = async (paymentId, amountPaise) => {
  try {
    return await getClient().payments.capture(paymentId, amountPaise, env.currency);
  } catch (error) {
    throw new AppError(502, `Unable to capture the payment: ${describeError(error)}`, 'GATEWAY_ERROR');
  }
};

const refundPayment = async (paymentId, amountPaise, notes) => {
  try {
    return await getClient().payments.refund(paymentId, { amount: amountPaise, speed: 'normal', notes });
  } catch (error) {
    throw new AppError(502, describeError(error), 'REFUND_FAILED');
  }
};

// Checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
const verifyCheckoutSignature = (orderId, paymentId, signature) => {
  if (!env.razorpay.keySecret) return false;
  const expected = crypto
    .createHmac('sha256', env.razorpay.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeEqual(expected, signature);
};

// Webhook signature: HMAC_SHA256(raw request body, webhook_secret)
const verifyWebhookSignature = (rawBody, signature) => {
  if (!env.razorpay.webhookSecret || !rawBody) return false;
  const expected = crypto.createHmac('sha256', env.razorpay.webhookSecret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
};

module.exports = {
  isConfigured,
  assertReady,
  createOrder,
  fetchPayment,
  capturePayment,
  refundPayment,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  setClientForTesting,
};
