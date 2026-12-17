const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const AppError = require('../utils/AppError');
const razorpay = require('../services/razorpayService');
const bookingService = require('../services/bookingService');
const { serialize } = require('./bookingController');
const { escapeHtml, formatDateTime, formatMoney } = require('../utils/format');

const verifyPayment = async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const payment = await Payment.findOne({ razorpayOrderId: orderId });
  if (!payment || String(payment.user) !== String(req.user._id)) throw new AppError(404, 'Payment order not found.');

  if (!razorpay.verifyCheckoutSignature(orderId, paymentId, signature)) {
    await bookingService.recordPaymentFailure({ orderId, paymentId, reason: 'Payment signature verification failed.' });
    throw new AppError(400, 'Payment verification failed. If money was deducted, it will be refunded automatically by your bank.', 'INVALID_SIGNATURE');
  }

  const { booking, outcome } = await bookingService.finalizePayment({ orderId, paymentId, signature });
  res.json({
    success: true,
    outcome,
    booking: serialize(booking, req.user),
    message: booking.approvalStatus === 'awaiting'
      ? 'Payment received. Your booking is awaiting the owner\'s approval.'
      : 'Payment verified. Your booking is confirmed.',
  });
};

const reportFailure = async (req, res) => {
  const payment = await Payment.findOne({ razorpayOrderId: req.body.razorpay_order_id, user: req.user._id });
  if (!payment) throw new AppError(404, 'Payment order not found.');
  await bookingService.recordPaymentFailure({
    orderId: req.body.razorpay_order_id,
    paymentId: req.body.razorpay_payment_id,
    reason: req.body.reason,
  });
  res.json({ success: true, message: 'Payment failure recorded. You can retry while your slot is on hold.' });
};

// Razorpay server-to-server webhook. Mounted with a raw body parser so the
// signature can be checked against the exact bytes Razorpay sent.
const handleWebhook = async (req, res) => {
  const signature = req.get('x-razorpay-signature');
  if (!razorpay.verifyWebhookSignature(req.body, signature)) {
    throw new AppError(400, 'Invalid webhook signature.', 'INVALID_SIGNATURE');
  }
  const event = JSON.parse(req.body.toString('utf8'));
  const entity = event.payload?.payment?.entity;
  try {
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      if (entity?.order_id) await bookingService.finalizePayment({ orderId: entity.order_id, paymentId: entity.id });
    } else if (event.event === 'payment.failed' && entity?.order_id) {
      await bookingService.recordPaymentFailure({ orderId: entity.order_id, paymentId: entity.id, reason: entity.error_description });
    } else if (event.event === 'refund.processed') {
      const refund = event.payload?.refund?.entity;
      const payment = await Payment.findOneAndUpdate(
        { razorpayPaymentId: refund?.payment_id, status: 'refund_pending' },
        { $set: { status: 'refunded', 'refund.status': 'processed', 'refund.id': refund.id, 'refund.processedAt': new Date() } },
        { returnDocument: 'after' },
      );
      if (payment) {
        await Booking.updateOne({ _id: payment.booking }, { $set: { paymentStatus: 'refunded' } });
      }
    }
  } catch (error) {
    // Business-rule outcomes (e.g. hold expired -> auto refund) are already handled;
    // acknowledge so Razorpay does not retry indefinitely.
    if (!(error instanceof AppError)) throw error;
  }
  res.json({ success: true });
};

const listMyPayments = async (req, res) => {
  const { page, limit } = req.validatedQuery;
  const filter = { user: req.user._id, status: { $ne: 'created' } };
  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate('booking', 'bookingCode startTime endTime status slotNumber')
      .populate('parking', 'name address')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), payments });
};

const OFFLINE_METHOD = { cash: 'Cash', upi: 'UPI at counter', card: 'Card at counter' };

const statusLabel = {
  paid: 'Paid',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  created: 'Awaiting payment',
};

const getReceipt = async (req, res) => {
  const payment = await Payment.findById(req.params.id)
    .populate('booking')
    .populate('parking', 'name address owner')
    .populate('user', 'name email phone');
  if (!payment) throw new AppError(404, 'Receipt not found.');
  const allowed = String(payment.user._id) === String(req.user._id)
    || String(payment.owner) === String(req.user._id)
    || req.user.role === 'admin';
  if (!allowed) throw new AppError(404, 'Receipt not found.');
  if (!['paid', 'refund_pending', 'refunded'].includes(payment.status)) {
    throw new AppError(400, 'A receipt is available only for completed payments.');
  }
  const { booking, parking, user } = payment;
  const rows = [
    ['Receipt number', payment.receiptNumber],
    ['Booking ID', booking.bookingCode],
    ['Customer', `${user.name} (${user.email})`],
    ['Parking', `${parking.name}, ${parking.address.line1}, ${parking.address.city}`],
    ['Slot', booking.slotNumber],
    ['Vehicle', `${booking.vehicleNumber} · ${booking.vehicleType}`],
    ['Arrival', formatDateTime(booking.startTime)],
    ['Departure', formatDateTime(booking.endTime)],
    ['Billing', booking.pricing?.days
      ? `${booking.pricing.days} day(s) × ${formatMoney(booking.pricing.dailyPrice)} + ${booking.pricing.extraHours} hour(s) × ${formatMoney(booking.pricing.hourlyPrice)}`
      : `${booking.pricing?.billedHours} hour(s) × ${formatMoney(booking.pricing?.hourlyPrice)}`],
    ...(payment.provider === 'offline'
      ? [['Payment method', `Paid at parking · ${OFFLINE_METHOD[payment.method] || payment.method}`]]
      : [['Payment method', payment.method ? `Razorpay · ${payment.method}` : 'Razorpay'], ['Razorpay payment ID', payment.razorpayPaymentId]]),
    ...(booking.overstayCharge ? [['Overstay', `${booking.overstayMinutes} min · ${formatMoney(booking.overstayCharge)}`]] : []),
    ['Paid at', payment.paidAt ? formatDateTime(payment.paidAt) : '—'],
    ['Payment status', statusLabel[payment.status]],
    ...(payment.refund?.amount ? [['Refund', `${formatMoney(payment.refund.amount)} (${payment.refund.status})`]] : []),
    ['Amount paid', formatMoney(payment.amount)],
  ];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ParkBay receipt ${escapeHtml(payment.receiptNumber)}</title>
<style>body{margin:0;padding:40px 18px;background:#f3f5f3;color:#17231f;font:15px/1.5 Arial,sans-serif}main{max-width:680px;margin:auto;border:1px solid #dfe5df;border-radius:18px;padding:32px;background:#fff}header{display:grid;grid-template-columns:auto 1fr auto;gap:16px;align-items:center;border-bottom:1px solid #e6ebe6;padding-bottom:20px}h1{margin:0;font-size:24px;text-align:center}header strong{font-size:22px}header strong span{color:#1d4f9f}.back-button,.actions button{border:0;border-radius:10px;padding:10px 16px;background:#1d4f9f;color:#fff;font-weight:700;cursor:pointer}.back-button{background:#edf2fa;color:#1d4f9f}table{width:100%;margin-top:22px;border-collapse:collapse}th,td{border-bottom:1px solid #edf0ed;padding:11px 4px;text-align:left;vertical-align:top}th{width:38%;color:#69756c;font-size:13px;font-weight:600}td{font-weight:700}tr:last-child td{font-size:20px}.actions{margin-top:24px;text-align:right}@media print{body{padding:0;background:#fff}main{border:0}.actions,.back-button{display:none}}</style>
</head><body><main><header><button type="button" class="back-button" onclick="if(history.length>1){history.back()}else{window.close()}">← Back</button><h1>Payment receipt</h1><strong>Park<span>Bay</span></strong></header>
<table><tbody>${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}</tbody></table>
<div class="actions"><button type="button" onclick="window.print()">Print / Save as PDF</button></div></main></body></html>`;
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src-attr 'unsafe-inline'");
  res.type('html').send(html);
};

module.exports = { verifyPayment, reportFailure, handleWebhook, listMyPayments, getReceipt };
