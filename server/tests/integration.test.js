/* End-to-end API tests against a real MongoDB database (parkbay_test).
 * Only the Razorpay HTTP client is replaced by an in-process fake gateway, so the
 * real signature verification, amount checks, refunds and slot locking run.
 * Run with: npm test
 */
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/parkbay_test';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.RAZORPAY_KEY_ID = 'rzp_test_localfake';
process.env.RAZORPAY_KEY_SECRET = 'test_key_secret_for_signatures';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.SENSOR_API_KEY = 'test_sensor_key';
// Keep uploaded test photos out of the real server/uploads folder.
process.env.UPLOADS_DIR = require('path').join(require('os').tmpdir(), `parkbay-test-uploads-${process.pid}`);

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');

const { connectDatabase } = require('../config/db');
const { createApp, corsOrigin } = require('../app');
const { initSocket, closeSocket } = require('../sockets');
const razorpay = require('../services/razorpayService');
const bookingService = require('../services/bookingService');
const { outbox } = require('../services/emailService');
const Admin = require('../models/Admin');
const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const Payment = require('../models/Payment');
const User = require('../models/User');

// ------------------------------------------------------------------ fake gateway
// failRefunds: number of upcoming refund calls that should fail (simulates a gateway outage).
const gateway = { orders: new Map(), payments: new Map(), refunds: [], failRefunds: 0 };
let counter = 0;
razorpay.setClientForTesting({
  orders: {
    create: async ({ amount, currency, receipt }) => {
      counter += 1;
      const order = { id: `order_TEST${counter}`, amount, currency, receipt, status: 'created' };
      gateway.orders.set(order.id, order);
      return order;
    },
  },
  payments: {
    fetch: async (id) => {
      const payment = gateway.payments.get(id);
      if (!payment) throw Object.assign(new Error('not found'), { error: { description: 'The id provided does not exist' } });
      return payment;
    },
    capture: async (id) => { gateway.payments.get(id).status = 'captured'; return gateway.payments.get(id); },
    refund: async (id, { amount }) => {
      if (gateway.failRefunds > 0) {
        gateway.failRefunds -= 1;
        throw Object.assign(new Error('gateway timeout'), { error: { description: 'Gateway timeout' } });
      }
      const refund = { id: `rfnd_TEST${gateway.refunds.length + 1}`, payment_id: id, amount, status: 'processed' };
      gateway.refunds.push(refund);
      return refund;
    },
  },
});

// Simulates the customer completing Razorpay Checkout and returns the handler payload.
const payOrder = (orderId, { amount, tamper = false } = {}) => {
  counter += 1;
  const order = gateway.orders.get(orderId);
  const paymentId = `pay_TEST${counter}`;
  gateway.payments.set(paymentId, {
    id: paymentId, order_id: orderId, amount: amount ?? order.amount, currency: order.currency, status: 'captured', method: 'upi',
  });
  const signature = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  return { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: tamper ? signature.replace(/.$/, signature.endsWith('a') ? 'b' : 'a') : signature };
};

// ------------------------------------------------------------------ helpers
let app;
let server;
let baseUrl;
const api = () => request(app);
const auth = (token) => ({ Authorization: `Bearer ${token}` });
// Notifications/emails are dispatched asynchronously after the response.
const settle = (ms = 250) => new Promise((resolve) => { setTimeout(resolve, ms); });
const hoursFromNow = (hours) => new Date(Date.now() + hours * 3600_000);
const latestOtp = (email) => {
  const message = [...outbox].reverse().find((m) => m.to === email && /verification code/.test(m.subject));
  return message && /(\d{6})/.exec(message.subject)[1];
};
let phoneSeq = 9000000000;

const registerAndVerify = async ({ name = 'Test User', role = 'customer', email }) => {
  phoneSeq += 1;
  const res = await api().post('/api/auth/register').send({
    name, email, phone: `+91 ${phoneSeq}`, role, password: 'Secret123', confirmPassword: 'Secret123',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const verify = await api().post('/api/auth/verify-otp').send({ email, otp: latestOtp(email) });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return { token: verify.body.token, user: verify.body.user };
};

const parkingPayload = (overrides = {}) => ({
  name: 'Phoenix Mall Parking',
  description: 'Covered basement parking',
  address: { line1: 'Viman Nagar Road', city: 'Pune', state: 'Maharashtra', postalCode: '411014' },
  latitude: 18.5679,
  longitude: 73.9143,
  hourlyPrice: 40,
  dailyPrice: 300,
  isOpen24Hours: true,
  totalSlots: 3,
  vehicleTypes: ['Car', 'Bike'],
  amenities: ['CCTV', 'EV charging'],
  ...overrides,
});

const ctx = {};

before(async () => {
  await connectDatabase(process.env.MONGO_URI);
  await mongoose.connection.db.dropDatabase();
  await connectDatabase(process.env.MONGO_URI);
  app = createApp();
  server = http.createServer(app);
  initSocket(server, corsOrigin);
  await new Promise((resolve) => { server.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Platform admin (created the same way scripts/createAdmin.js does).
  const admin = await User.create({ name: 'Platform Admin', email: 'admin@parkbay.test', phone: '+919999999999', password: 'Admin1234', role: 'admin', isEmailVerified: true });
  await Admin.create({ user: admin._id, isSuperAdmin: true });
  const login = await api().post('/api/auth/login').send({ email: 'admin@parkbay.test', password: 'Admin1234' });
  ctx.adminToken = login.body.token;
});

after(async () => {
  await closeSocket();
  await new Promise((resolve) => { server.close(resolve); });
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
  await require('fs/promises').rm(process.env.UPLOADS_DIR, { recursive: true, force: true });
});

// ------------------------------------------------------------------ 1-3 registration & login
test('1. customer registers with validation, duplicate protection and email OTP', async () => {
  const invalid = await api().post('/api/auth/register').send({ name: 'A', email: 'bad', phone: '12', role: 'customer', password: 'short', confirmPassword: 'x' });
  assert.equal(invalid.status, 400);

  const mismatch = await api().post('/api/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', phone: '+91 9876543210', role: 'customer', password: 'Secret123', confirmPassword: 'Secret124' });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.body.message, /do not match/);

  const res = await api().post('/api/auth/register').send({ name: 'Asha Rao', email: 'Asha@Example.com', phone: '+91 98765 43210', role: 'customer', password: 'Secret123', confirmPassword: 'Secret123' });
  assert.equal(res.status, 201);
  assert.equal(res.body.requiresVerification, true);
  assert.equal(res.body.token, undefined, 'no session before email verification');

  const stored = await User.findOne({ email: 'asha@example.com' }).select('+password');
  assert.notEqual(stored.password, 'Secret123');
  assert.match(stored.password, /^\$2[aby]\$12\$/, 'password is bcrypt-hashed');

  // Registering again before entering the code resumes verification instead of
  // failing with "already exists" (the first email may never have arrived).
  const firstOtp = latestOtp('asha@example.com');
  const resumed = await api().post('/api/auth/register').send({ name: 'Other', email: 'asha@example.com', phone: '+91 98765 43210', role: 'customer', password: 'Different99', confirmPassword: 'Different99' });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.resumed, true);
  assert.equal(resumed.body.devOtp, undefined, 'the code is never returned when email is really delivered');
  assert.equal(latestOtp('asha@example.com'), firstOtp, 'no second email inside the resend cooldown');
  const unchanged = await User.findOne({ email: 'asha@example.com' }).select('+password');
  assert.ok(await unchanged.comparePassword('Secret123'), 'resuming never changes the original password');
  assert.equal(unchanged.name, 'Asha Rao');
  const resumedOtherPhone = await api().post('/api/auth/register').send({ name: 'Other', email: 'asha@example.com', phone: '+91 9000011111', role: 'customer', password: 'Secret123', confirmPassword: 'Secret123' });
  assert.equal(resumedOtherPhone.status, 200, 'a free phone number does not block resuming');
  const dupPhone = await api().post('/api/auth/register').send({ name: 'Other', email: 'other@example.com', phone: '+919876543210', role: 'customer', password: 'Secret123', confirmPassword: 'Secret123' });
  assert.equal(dupPhone.status, 409);
  assert.match(dupPhone.body.message, /phone/);

  const early = await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Secret123' });
  assert.equal(early.status, 403);
  assert.equal(early.body.code, 'EMAIL_NOT_VERIFIED');

  const wrong = await api().post('/api/auth/verify-otp').send({ email: 'asha@example.com', otp: '000000' === latestOtp('asha@example.com') ? '111111' : '000000' });
  assert.equal(wrong.status, 400);

  const verify = await api().post('/api/auth/verify-otp').send({ email: 'asha@example.com', otp: latestOtp('asha@example.com') });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.user.role, 'customer');
  assert.equal(verify.body.user.password, undefined);
  const dupEmail = await api().post('/api/auth/register').send({ name: 'Other', email: 'asha@example.com', phone: '+91 9000011111', role: 'customer', password: 'Secret123', confirmPassword: 'Secret123' });
  assert.equal(dupEmail.status, 409, 'a verified email cannot be registered again');
  assert.equal(dupEmail.body.code, 'DUPLICATE_EMAIL');
  await settle();
  assert.ok(outbox.some((m) => m.to === 'asha@example.com' && /Welcome/.test(m.subject)), 'registration email sent');
});

test('2. customer logs in, sees profile, and logout revokes the token', async () => {
  const bad = await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Wrong1234' });
  assert.equal(bad.status, 401);
  const res = await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Secret123' });
  assert.equal(res.status, 200);
  const me = await api().get('/api/auth/me').set(auth(res.body.token));
  assert.equal(me.body.user.email, 'asha@example.com');

  await api().post('/api/auth/logout').set(auth(res.body.token)).expect(200);
  const after = await api().get('/api/auth/me').set(auth(res.body.token));
  assert.equal(after.status, 401, 'token is revoked after logout');

  const again = await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Secret123' });
  ctx.customerToken = again.body.token;
  ctx.customerId = again.body.user._id;
});

test('forgot / reset password flow uses an emailed one-time link', async () => {
  await api().post('/api/auth/forgot-password').send({ email: 'asha@example.com' }).expect(200);
  const mail = [...outbox].reverse().find((m) => m.to === 'asha@example.com' && /Reset/.test(m.subject));
  const token = /token=([a-f0-9]{64})/.exec(mail.text)[1];
  await api().post('/api/auth/reset-password').send({ token, password: 'Newpass123', confirmPassword: 'Newpass123' }).expect(200);
  const reuse = await api().post('/api/auth/reset-password').send({ token, password: 'Other1234', confirmPassword: 'Other1234' });
  assert.equal(reuse.status, 400, 'reset link is single-use');
  const oldSession = await api().get('/api/auth/me').set(auth(ctx.customerToken));
  assert.equal(oldSession.status, 401, 'password reset signs out old sessions');
  const login = await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Newpass123' });
  ctx.customerToken = login.body.token;
});

test('3. parking owner registers and is redirected by role', async () => {
  const { token, user } = await registerAndVerify({ name: 'Ravi Owner', role: 'owner', email: 'ravi.owner@example.com' });
  assert.equal(user.role, 'owner');
  ctx.ownerToken = token;
  const forbidden = await api().get('/api/admin/stats').set(auth(token));
  assert.equal(forbidden.status, 403, 'owner cannot access admin APIs');
  const customerCantCreate = await api().post('/api/parkings').set(auth(ctx.customerToken)).send(parkingPayload());
  assert.equal(customerCantCreate.status, 403, 'customers cannot create parkings');
});

// ------------------------------------------------------------------ 4-5 parking & search
test('4. owner adds a parking location; it goes live after admin approval', async () => {
  const invalid = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload({ isOpen24Hours: false, openingTime: '22:00', closingTime: '08:00' }));
  assert.equal(invalid.status, 400);

  const res = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload());
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.parking.status, 'pending');
  ctx.parkingId = res.body.parking._id;
  assert.equal(await ParkingSlot.countDocuments({ parking: ctx.parkingId }), 3);

  const hidden = await api().get('/api/parkings').query({ q: 'Phoenix' });
  assert.equal(hidden.body.total, 0, 'unapproved parking is not searchable');

  const photo = await api().post(`/api/parkings/${ctx.parkingId}/photos`).set(auth(ctx.ownerToken))
    .attach('photos', Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5d50000000049454e44ae426082', 'hex'), { filename: 'lot.png', contentType: 'image/png' });
  assert.equal(photo.status, 201, JSON.stringify(photo.body));
  assert.equal(photo.body.photos.length, 1);
  const photoFile = await request(photo.body.photos[0].url.replace(/^https?:\/\/[^/]+/, baseUrl)).get('');
  assert.equal(photoFile.status, 200, 'uploaded photo is served');

  const approve = await api().patch(`/api/admin/parkings/${ctx.parkingId}/status`).set(auth(ctx.adminToken)).send({ status: 'approved' });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.parking.status, 'approved');
});

test('5. customer searches parking by text and by GPS location', async () => {
  const byText = await api().get('/api/parkings').query({ q: 'pune' });
  assert.equal(byText.body.total, 1);
  assert.equal(byText.body.parkings[0].availability.availableNow, 3);

  const near = await api().get('/api/parkings').query({ lat: 18.56, lng: 73.91, radiusKm: 5 });
  assert.equal(near.body.total, 1);
  assert.ok(near.body.parkings[0].distanceKm < 2);
  const far = await api().get('/api/parkings').query({ lat: 28.61, lng: 77.2, radiusKm: 5 });
  assert.equal(far.body.total, 0, 'radius filter excludes distant parkings');

  const detail = await api().get(`/api/parkings/${ctx.parkingId}`);
  assert.equal(detail.body.slots.length, 3);

  const quote = await api().get(`/api/parkings/${ctx.parkingId}/quote`).query({ start: hoursFromNow(2).toISOString(), end: hoursFromNow(4.5).toISOString() });
  assert.equal(quote.status, 200);
  assert.equal(quote.body.quote.amount, 120, '2.5h is billed as 3 started hours × ₹40');

  const today = new Date().toISOString().slice(0, 10);
  const slots = await api().get(`/api/parkings/${ctx.parkingId}/timeslots`).query({ date: today });
  assert.equal(slots.body.timeslots.length, 24);
});

test('parking type, facility and price filters use approved MongoDB records; favorites are customer-protected', async () => {
  const second = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload({
    name: 'Downtown Covered Garage',
    parkingType: 'covered',
    amenities: ['CCTV', 'EV charging', 'Valet'],
    hourlyPrice: 80,
    totalSlots: 2,
    latitude: 18.569,
    longitude: 73.916,
  }));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  ctx.secondParkingId = second.body.parking._id;
  await api().patch(`/api/admin/parkings/${ctx.secondParkingId}/status`).set(auth(ctx.adminToken)).send({ status: 'approved' }).expect(200);

  const options = await api().get('/api/parkings/filters').expect(200);
  assert.deepEqual(options.body.filters.parkingTypes, ['covered', 'open_air']);
  assert.deepEqual(options.body.filters.amenities, ['CCTV', 'EV charging', 'Valet']);

  const byType = await api().get('/api/parkings').query({ parkingType: 'covered' });
  assert.equal(byType.body.total, 1);
  assert.equal(byType.body.parkings[0]._id, ctx.secondParkingId);
  const byFacilities = await api().get('/api/parkings').query({ amenities: 'CCTV,EV charging,Valet' });
  assert.equal(byFacilities.body.total, 1, 'all selected facilities must match');
  const byPrice = await api().get('/api/parkings').query({ minPrice: 80, maxPrice: 100 });
  assert.equal(byPrice.body.total, 1);
  assert.equal(byPrice.body.parkings[0]._id, ctx.secondParkingId);
  assert.equal((await api().get('/api/parkings').query({ parkingType: 'underground' })).status, 400);

  assert.equal((await api().get('/api/parkings').query({ favoritesOnly: 'true' })).status, 401);
  assert.equal((await api().get('/api/parkings').set(auth(ctx.ownerToken)).query({ favoritesOnly: 'true' })).status, 403);
  await api().put(`/api/users/me/favorites/${ctx.parkingId}`).set(auth(ctx.customerToken)).expect(200);
  await api().put(`/api/users/me/favorites/${ctx.secondParkingId}`).set(auth(ctx.customerToken)).expect(200);
  const saved = await api().get('/api/users/me/favorites').set(auth(ctx.customerToken)).expect(200);
  assert.deepEqual(new Set(saved.body.favoriteParkingIds), new Set([ctx.parkingId, ctx.secondParkingId]));
  const savedSearch = await api().get('/api/parkings').set(auth(ctx.customerToken)).query({ favoritesOnly: 'true' });
  assert.equal(savedSearch.body.total, 2);

  await api().delete(`/api/users/me/favorites/${ctx.secondParkingId}`).set(auth(ctx.customerToken)).expect(200);
  const afterRemoval = await api().get('/api/parkings').set(auth(ctx.customerToken)).query({ favoritesOnly: 'true' });
  assert.equal(afterRemoval.body.total, 1);
  assert.equal(afterRemoval.body.parkings[0]._id, ctx.parkingId);
  await api().delete(`/api/parkings/${ctx.secondParkingId}`).set(auth(ctx.ownerToken)).expect(200);
});

// ------------------------------------------------------------------ 6-10 booking, payment, QR, realtime
test('6-10. customer books and pays; payment verified server-side; QR generated; availability pushed live', async () => {
  const watcher = ioClient(baseUrl, { transports: ['websocket'], forceNew: true });
  await new Promise((resolve) => { watcher.on('connect', resolve); });
  const updates = [];
  watcher.on('availability:update', (payload) => updates.push(payload));

  const customerSocket = ioClient(baseUrl, { transports: ['websocket'], forceNew: true, auth: { token: ctx.customerToken } });
  const notifications = [];
  customerSocket.on('notification:new', (n) => notifications.push(n));
  await new Promise((resolve) => { customerSocket.on('connect', resolve); });

  const start = hoursFromNow(3);
  const end = hoursFromNow(5);
  const create = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.parkingId, startTime: start.toISOString(), endTime: end.toISOString(), vehicleType: 'Car', vehicleNumber: 'mh12 ab 1234',
  });
  assert.equal(create.status, 201, JSON.stringify(create.body));
  const { booking, checkout } = create.body;
  assert.equal(booking.status, 'pending');
  assert.equal(booking.amount, 80);
  assert.equal(checkout.amount, 8000, 'amount sent to Razorpay in paise');
  assert.equal(checkout.keyId, 'rzp_test_localfake');
  assert.equal(booking.vehicleNumber, 'MH12 AB 1234');

  // The slot is held during checkout.
  const held = await ParkingSlot.findById(booking.slot);
  assert.equal(held.reservations.length, 1);
  assert.ok(held.reservations[0].holdExpiresAt);

  // Tampered signature is rejected - success from the frontend is never trusted.
  const forged = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(checkout.orderId, { tamper: true }));
  assert.equal(forged.status, 400);
  assert.equal((await Booking.findById(booking._id)).status, 'pending');

  // Underpaid payment with a valid signature is rejected.
  const under = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(checkout.orderId, { amount: 100 }));
  assert.equal(under.status, 400);
  assert.match(under.body.message, /amount/);

  const verify = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(checkout.orderId));
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  assert.equal(verify.body.booking.status, 'confirmed');
  assert.equal(verify.body.booking.paymentStatus, 'paid');
  assert.match(verify.body.booking.bookingCode, /^PB-\d{6}-[A-Z2-9]{8}$/);
  assert.match(verify.body.booking.qrValue, /^PARKBAY:[a-f0-9]{48}$/);
  ctx.bookingId = booking._id;
  ctx.qrValue = verify.body.booking.qrValue;

  const payment = await Payment.findOne({ booking: booking._id });
  assert.equal(payment.status, 'paid');
  const slot = await ParkingSlot.findById(booking.slot);
  assert.equal(slot.reservations[0].holdExpiresAt, null, 'hold converted into a confirmed reservation');

  // Replaying the verification is idempotent.
  const replay = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(checkout.orderId));
  assert.equal(replay.body.outcome, 'already_processed');

  const receipt = await api().get(`/api/payments/${payment._id}/receipt`).set(auth(ctx.customerToken));
  assert.equal(receipt.status, 200);
  assert.match(receipt.text, /Payment receipt/);
  assert.match(receipt.text, new RegExp(verify.body.booking.bookingCode));

  const confirmationEmail = outbox.find((m) => m.to === 'asha@example.com' && /Booking confirmed/.test(m.subject));
  assert.ok(confirmationEmail, 'confirmation email sent');
  assert.ok(confirmationEmail.attachments?.[0]?.content?.length > 100, 'QR code attached to email');

  await new Promise((resolve) => { setTimeout(resolve, 300); });
  assert.ok(updates.some((u) => u.parkingId === ctx.parkingId), 'anonymous watcher received availability:update');
  assert.ok(notifications.some((n) => n.type === 'booking_confirmed'), 'customer received realtime notification');
  watcher.close();
  customerSocket.close();
});

test('11. double booking is prevented under concurrent requests', async () => {
  const single = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload({ name: 'Single Bay Lot', totalSlots: 1, latitude: 18.52, longitude: 73.85 }));
  const parkingId = single.body.parking._id;
  await api().patch(`/api/admin/parkings/${parkingId}/status`).set(auth(ctx.adminToken)).send({ status: 'approved' }).expect(200);

  const customers = await Promise.all([1, 2, 3, 4, 5, 6].map((index) => registerAndVerify({ name: `Racer ${'abcdef'[index - 1]}`, email: `racer${index}@example.com` })));
  const start = hoursFromNow(6).toISOString();
  const end = hoursFromNow(8).toISOString();
  const results = await Promise.all(customers.map(({ token }, index) => api().post('/api/bookings').set(auth(token)).send({
    parkingId, startTime: start, endTime: end, vehicleType: 'Car', vehicleNumber: `KA01 RC 10${index}`,
  })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409], `exactly one checkout wins: ${statuses}`);
  const slot = await ParkingSlot.findOne({ parking: parkingId });
  assert.equal(slot.reservations.length, 1);

  // A non-overlapping window on the same slot is still bookable.
  const later = await api().post('/api/bookings').set(auth(customers[1].token)).send({
    parkingId, startTime: hoursFromNow(8).toISOString(), endTime: hoursFromNow(9).toISOString(), vehicleType: 'Car', vehicleNumber: 'KA01 RC 999',
  });
  assert.equal(later.status, 201);

  // Same vehicle cannot hold two overlapping bookings anywhere.
  const winner = results.find((r) => r.status === 201);
  const winnerIndex = results.indexOf(winner);
  const sameVehicle = await api().post('/api/bookings').set(auth(customers[winnerIndex].token)).send({
    parkingId: ctx.parkingId, startTime: start, endTime: end, vehicleType: 'Car', vehicleNumber: `KA01 RC 10${winnerIndex}`,
  });
  assert.equal(sameVehicle.status, 409);
  assert.equal(sameVehicle.body.code, 'VEHICLE_OVERLAP');

  // Expired checkout holds are released automatically and the slot becomes bookable.
  await Booking.updateOne({ _id: winner.body.booking._id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  await ParkingSlot.updateOne({ parking: parkingId, 'reservations.booking': new mongoose.Types.ObjectId(winner.body.booking._id) }, { $set: { 'reservations.$.holdExpiresAt': new Date(Date.now() - 1000) } });
  await bookingService.expireCheckoutHolds();
  assert.equal((await Booking.findById(winner.body.booking._id)).status, 'expired');
  const retry = await api().post('/api/bookings').set(auth(customers[(winnerIndex + 1) % 6].token)).send({
    parkingId, startTime: start, endTime: end, vehicleType: 'Car', vehicleNumber: 'KA01 RC 555',
  });
  assert.equal(retry.status, 201, 'slot is bookable again after the hold expired');

  // Paying for the expired hold triggers an automatic full refund instead of a double booking.
  const lateMoney = await api().post('/api/payments/verify').set(auth(customers[winnerIndex].token)).send(payOrder(winner.body.checkout.orderId));
  assert.equal(lateMoney.status, 409);
  assert.equal(lateMoney.body.code, 'HOLD_EXPIRED');
  const latePayment = await Payment.findOne({ razorpayOrderId: winner.body.checkout.orderId });
  assert.equal(latePayment.status, 'refunded');
  ctx.singleParkingId = parkingId;
});

// ------------------------------------------------------------------ 12 owner management
test('12. owner manages bookings: approval, QR check-in/out, slot blocking, analytics', async () => {
  const list = await api().get('/api/owner/bookings').set(auth(ctx.ownerToken)).query({ status: 'live' });
  assert.ok(list.body.bookings.some((b) => b._id === ctx.bookingId));
  assert.equal(list.body.bookings[0].qrValue, null, 'owners never see customer QR tokens');

  // Approval workflow.
  await api().put(`/api/parkings/${ctx.parkingId}`).set(auth(ctx.ownerToken)).send({ autoApproveBookings: false }).expect(200);
  const create = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.parkingId, startTime: hoursFromNow(0.1).toISOString(), endTime: hoursFromNow(2).toISOString(), vehicleType: 'Car', vehicleNumber: 'MH14 ZZ 0001',
  });
  assert.equal(create.status, 201, JSON.stringify(create.body));
  const verify = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(create.body.checkout.orderId));
  assert.equal(verify.body.booking.status, 'pending');
  assert.equal(verify.body.booking.approvalStatus, 'awaiting');
  const approve = await api().post(`/api/owner/bookings/${create.body.booking._id}/approve`).set(auth(ctx.ownerToken));
  assert.equal(approve.status, 200);
  assert.equal(approve.body.booking.status, 'confirmed');
  await api().put(`/api/parkings/${ctx.parkingId}`).set(auth(ctx.ownerToken)).send({ autoApproveBookings: true }).expect(200);

  // QR scan: first scan checks in, second checks out.
  const mine = await api().get(`/api/bookings/${create.body.booking._id}`).set(auth(ctx.customerToken));
  const scanIn = await api().post('/api/owner/scan').set(auth(ctx.ownerToken)).send({ code: mine.body.booking.qrValue });
  assert.equal(scanIn.status, 200, JSON.stringify(scanIn.body));
  assert.equal(scanIn.body.action, 'checked_in');
  assert.equal(scanIn.body.booking.status, 'active');
  const board = await api().get(`/api/parkings/${ctx.parkingId}/slots`).set(auth(ctx.ownerToken));
  assert.ok(board.body.slots.some((s) => s.status === 'occupied'));
  const scanOut = await api().post('/api/owner/scan').set(auth(ctx.ownerToken)).send({ code: mine.body.booking.qrValue });
  assert.equal(scanOut.body.action, 'checked_out');
  assert.equal(scanOut.body.booking.status, 'completed');

  // Customer reviews the completed booking.
  const review = await api().post(`/api/parkings/${ctx.parkingId}/reviews`).set(auth(ctx.customerToken)).send({ bookingId: create.body.booking._id, rating: 5, comment: 'Smooth entry' });
  assert.equal(review.status, 201);
  const detail = await api().get(`/api/parkings/${ctx.parkingId}`);
  assert.equal(detail.body.parking.ratingAverage, 5);

  // Another owner cannot touch these bookings.
  const intruder = await registerAndVerify({ name: 'Other Owner', role: 'owner', email: 'other.owner@example.com' });
  const steal = await api().post('/api/owner/scan').set(auth(intruder.token)).send({ code: ctx.qrValue });
  assert.equal(steal.status, 403);
  const edit = await api().put(`/api/parkings/${ctx.parkingId}`).set(auth(intruder.token)).send({ hourlyPrice: 1 });
  assert.equal(edit.status, 403);

  // Slot management: add, block, unblock; cannot block a slot with an upcoming booking.
  const added = await api().post(`/api/parkings/${ctx.parkingId}/slots`).set(auth(ctx.ownerToken)).send({ count: 2, prefix: 'EV', vehicleType: 'Car' });
  assert.equal(added.status, 201);
  assert.equal(added.body.slots.length, 5);
  const evSlot = added.body.slots.find((s) => s.slotNumber === 'EV1');
  const block = await api().patch(`/api/slots/${evSlot.id}`).set(auth(ctx.ownerToken)).send({ isActive: false });
  assert.equal(block.status, 200);
  assert.equal(block.body.slots.find((s) => s.id === evSlot.id).status, 'maintenance');
  const booked = await Booking.findById(ctx.bookingId);
  const blockBooked = await api().patch(`/api/slots/${booked.slot}`).set(auth(ctx.ownerToken)).send({ isActive: false });
  assert.equal(blockBooked.status, 409);

  const analytics = await api().get('/api/owner/analytics').set(auth(ctx.ownerToken));
  assert.equal(analytics.status, 200);
  assert.ok(analytics.body.analytics.revenue.net >= 80);
  assert.equal(analytics.body.analytics.series.length, 30);
});

// ------------------------------------------------------------------ 13 cancellation & refunds
test('13. customer views and cancels eligible bookings with automatic refund', async () => {
  const upcoming = await api().get('/api/bookings/mine').set(auth(ctx.customerToken)).query({ scope: 'upcoming' });
  assert.ok(upcoming.body.bookings.some((b) => b._id === ctx.bookingId));

  const cancel = await api().post(`/api/bookings/${ctx.bookingId}/cancel`).set(auth(ctx.customerToken)).send({ reason: 'Plans changed' });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  assert.equal(cancel.body.booking.status, 'cancelled');
  assert.equal(cancel.body.booking.paymentStatus, 'refunded');
  const payment = await Payment.findOne({ booking: ctx.bookingId });
  assert.equal(payment.status, 'refunded');
  assert.equal(payment.refund.amount, 80);
  const slot = await ParkingSlot.findById((await Booking.findById(ctx.bookingId)).slot);
  assert.ok(!slot.reservations.some((r) => String(r.booking) === ctx.bookingId), 'slot released');

  // Inside the cancellation window -> refused.
  const soon = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.parkingId, startTime: hoursFromNow(0.5).toISOString(), endTime: hoursFromNow(1.5).toISOString(), vehicleType: 'Car', vehicleNumber: 'MH12 CD 4321',
  });
  await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(soon.body.checkout.orderId)).expect(200);
  const late = await api().post(`/api/bookings/${soon.body.booking._id}/cancel`).set(auth(ctx.customerToken)).send({});
  assert.equal(late.status, 400);
  assert.equal(late.body.code, 'CANCELLATION_WINDOW_CLOSED');

  // Other customers cannot see or cancel it.
  const stranger = await registerAndVerify({ name: 'Stranger Danger', email: 'stranger@example.com' });
  assert.equal((await api().get(`/api/bookings/${soon.body.booking._id}`).set(auth(stranger.token))).status, 404);
  assert.equal((await api().post(`/api/bookings/${soon.body.booking._id}/cancel`).set(auth(stranger.token)).send({})).status, 403);

  const payments = await api().get('/api/payments/mine').set(auth(ctx.customerToken));
  assert.ok(payments.body.payments.some((p) => p.status === 'refunded'));

  const notes = await api().get('/api/notifications').set(auth(ctx.customerToken));
  const types = new Set(notes.body.notifications.map((n) => n.type));
  ['registration', 'booking_confirmed', 'payment_success', 'booking_cancelled', 'refund'].forEach((type) => assert.ok(types.has(type), `notification ${type}`));
  await api().patch('/api/notifications/read-all').set(auth(ctx.customerToken)).expect(200);
  assert.equal((await api().get('/api/notifications').set(auth(ctx.customerToken))).body.unreadCount, 0);
});

test('reminders are sent once for upcoming reservations', async () => {
  const sent = await bookingService.sendReminders();
  assert.ok(sent >= 1);
  assert.equal(await bookingService.sendReminders(), 0, 'not sent twice');
  await settle();
  assert.ok(outbox.some((m) => /Reminder: parking/.test(m.subject)));
});

test('Razorpay webhook requires a valid signature', async () => {
  const body = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_none' } } } });
  const bad = await api().post('/api/payments/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', 'nope').send(body);
  assert.equal(bad.status, 400);
  const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
  const good = await api().post('/api/payments/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', signature).send(body);
  assert.equal(good.status, 200);
});

// ------------------------------------------------------------------ 14 admin
test('14. admin manages the platform', async () => {
  const stats = await api().get('/api/admin/stats').set(auth(ctx.adminToken));
  assert.equal(stats.status, 200);
  assert.ok(stats.body.stats.customers >= 8);
  assert.equal(stats.body.stats.owners, 2);
  assert.equal(stats.body.stats.totalParkings, 2);
  assert.ok(stats.body.stats.totalBookings >= 4);
  assert.ok(stats.body.stats.revenue.gross > 0);

  const users = await api().get('/api/admin/users').set(auth(ctx.adminToken)).query({ q: 'stranger' });
  assert.equal(users.body.total, 1);
  const strangerId = users.body.users[0]._id;
  const strangerLogin = await api().post('/api/auth/login').send({ email: 'stranger@example.com', password: 'Secret123' });
  await api().patch(`/api/admin/users/${strangerId}/status`).set(auth(ctx.adminToken)).send({ status: 'suspended' }).expect(200);
  assert.equal((await api().get('/api/auth/me').set(auth(strangerLogin.body.token))).status, 401);
  assert.equal((await api().post('/api/auth/login').send({ email: 'stranger@example.com', password: 'Secret123' })).status, 403);

  const suspend = await api().patch(`/api/admin/parkings/${ctx.singleParkingId}/status`).set(auth(ctx.adminToken)).send({ status: 'suspended' });
  assert.equal(suspend.status, 400, 'reason required');
  await api().patch(`/api/admin/parkings/${ctx.singleParkingId}/status`).set(auth(ctx.adminToken)).send({ status: 'suspended', reason: 'Safety inspection' }).expect(200);
  assert.equal((await api().get('/api/parkings').query({ q: 'Single Bay' })).body.total, 0);

  const bookings = await api().get('/api/admin/bookings').set(auth(ctx.adminToken));
  assert.ok(bookings.body.total >= 4);
  const payments = await api().get('/api/admin/payments').set(auth(ctx.adminToken)).query({ status: 'refunded' });
  assert.ok(payments.body.total >= 2);
  const csv = await api().get('/api/admin/reports/bookings.csv').set(auth(ctx.adminToken));
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.text, /Booking ID/);
  const analytics = await api().get('/api/admin/analytics').set(auth(ctx.adminToken)).query({ days: 7 });
  assert.equal(analytics.body.analytics.series.length, 7);
  const audit = await Admin.findOne({}).lean();
  assert.ok(audit.auditLog.length >= 3, 'admin actions are audited');
});

test('security: NoSQL operator injection and unknown routes are rejected', async () => {
  const injection = await api().post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
  assert.equal(injection.status, 400);
  const notFound = await api().get('/api/does-not-exist');
  assert.equal(notFound.status, 404);
  const noAuth = await api().get('/api/bookings/mine');
  assert.equal(noAuth.status, 401);
});

test('opening hours are enforced for non-24h parkings', async () => {
  const res = await api().post('/api/parkings').set(auth(ctx.adminToken)).send(parkingPayload({ name: 'Day Lot', isOpen24Hours: false, openingTime: '09:00', closingTime: '18:00', latitude: 18.6, longitude: 73.8 }));
  assert.equal(res.status, 201);
  // 03:00-04:00 IST tomorrow is outside 09:00-18:00.
  const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10);
  const quote = await api().get(`/api/parkings/${res.body.parking._id}/quote`).query({ start: `${tomorrow}T03:00:00+05:30`, end: `${tomorrow}T04:00:00+05:30` });
  assert.equal(quote.status, 400);
  assert.match(quote.body.message, /open 09:00–18:00/);
  const ok = await api().get(`/api/parkings/${res.body.parking._id}/quote`).query({ start: `${tomorrow}T10:00:00+05:30`, end: `${tomorrow}T12:00:00+05:30` });
  assert.equal(ok.status, 200);
  const slots = await api().get(`/api/parkings/${res.body.parking._id}/timeslots`).query({ date: tomorrow });
  assert.equal(slots.body.timeslots.length, 9);
  assert.equal(slots.body.timeslots[0].label, '09:00');
});

// ------------------------------------------------------------------ remaining endpoints
test('public config and health expose no secrets', async () => {
  const config = await api().get('/api/config');
  assert.equal(config.status, 200);
  assert.equal(config.body.config.paymentsEnabled, true);
  assert.equal(config.body.config.razorpayKeyId, 'rzp_test_localfake');
  const raw = JSON.stringify(config.body);
  [process.env.RAZORPAY_KEY_SECRET, process.env.RAZORPAY_WEBHOOK_SECRET, process.env.SENSOR_API_KEY].forEach((secret) => {
    assert.ok(!raw.includes(secret), 'server secrets are never sent to the browser');
  });
  const health = await api().get('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.service, 'parkbay-api');
  assert.equal(health.body.database, 'connected');
});

test('resend OTP honours the cooldown and issues a working new code', async () => {
  phoneSeq += 1;
  await api().post('/api/auth/register').send({
    name: 'Resend Person', email: 'resend@example.com', phone: `+91 ${phoneSeq}`, role: 'customer', password: 'Secret123', confirmPassword: 'Secret123',
  }).expect(201);
  const firstOtp = latestOtp('resend@example.com');

  const tooSoon = await api().post('/api/auth/resend-otp').send({ email: 'resend@example.com' });
  assert.equal(tooSoon.status, 429);
  assert.equal(tooSoon.body.code, 'OTP_COOLDOWN');

  await User.updateOne({ email: 'resend@example.com' }, { $set: { emailOtpSentAt: new Date(Date.now() - 120_000) } });
  await api().post('/api/auth/resend-otp').send({ email: 'resend@example.com' }).expect(200);
  const secondOtp = latestOtp('resend@example.com');
  const sentCodes = outbox.filter((m) => m.to === 'resend@example.com' && /verification code/.test(m.subject));
  assert.equal(sentCodes.length, 2, 'a second code was emailed');

  if (firstOtp !== secondOtp) {
    const stale = await api().post('/api/auth/verify-otp').send({ email: 'resend@example.com', otp: firstOtp });
    assert.equal(stale.status, 400, 'the replaced code no longer works');
  }
  await api().post('/api/auth/verify-otp').send({ email: 'resend@example.com', otp: secondOtp }).expect(200);

  // Same answer for unknown or already-verified emails (no account enumeration).
  const unknown = await api().post('/api/auth/resend-otp').send({ email: 'nobody@example.com' });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.message, (await api().post('/api/auth/resend-otp').send({ email: 'resend@example.com' })).body.message);
});

test('profile update and password change', async () => {
  const update = await api().patch('/api/users/me').set(auth(ctx.customerToken))
    .send({ name: 'Asha R Rao', defaultVehicleNumber: 'mh12 ab 1234', defaultVehicleType: 'SUV' });
  assert.equal(update.status, 200, JSON.stringify(update.body));
  assert.equal(update.body.user.name, 'Asha R Rao');
  assert.equal(update.body.user.defaultVehicleNumber, 'MH12 AB 1234');
  assert.equal(update.body.user.defaultVehicleType, 'SUV');
  assert.equal(update.body.user.password, undefined);
  assert.equal((await User.findById(ctx.customerId)).name, 'Asha R Rao', 'saved in MongoDB');

  const uploadedPhoto = await api().post('/api/users/me/photo').set(auth(ctx.customerToken))
    .attach('photo', Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5d50000000049454e44ae426082', 'hex'), { filename: 'avatar.png', contentType: 'image/png' });
  assert.equal(uploadedPhoto.status, 200, JSON.stringify(uploadedPhoto.body));
  assert.match(uploadedPhoto.body.user.avatar.url, /\/uploads\/avatars\//);
  assert.equal((await api().get('/api/auth/me').set(auth(ctx.customerToken))).body.user.avatar.url, uploadedPhoto.body.user.avatar.url);
  const removedPhoto = await api().delete('/api/users/me/photo').set(auth(ctx.customerToken));
  assert.equal(removedPhoto.status, 200, JSON.stringify(removedPhoto.body));
  assert.equal(removedPhoto.body.user.avatar, null);

  const takenPhone = await api().patch('/api/users/me').set(auth(ctx.customerToken)).send({ phone: '+91 99999 99999' });
  assert.equal(takenPhone.status, 409, 'phone already used by another account');
  const escalate = await api().patch('/api/users/me').set(auth(ctx.customerToken)).send({ role: 'admin' });
  assert.equal(escalate.status, 400, 'role cannot be changed through the profile API');
  assert.equal((await User.findById(ctx.customerId)).role, 'customer');

  const wrong = await api().patch('/api/users/me/password').set(auth(ctx.customerToken))
    .send({ currentPassword: 'Wrong1234', newPassword: 'Fresh1234', confirmPassword: 'Fresh1234' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'INVALID_PASSWORD');
  const mismatch = await api().patch('/api/users/me/password').set(auth(ctx.customerToken))
    .send({ currentPassword: 'Newpass123', newPassword: 'Fresh1234', confirmPassword: 'Fresh9999' });
  assert.equal(mismatch.status, 400);

  const changed = await api().patch('/api/users/me/password').set(auth(ctx.customerToken))
    .send({ currentPassword: 'Newpass123', newPassword: 'Fresh1234', confirmPassword: 'Fresh1234' });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal((await api().get('/api/auth/me').set(auth(ctx.customerToken))).status, 401, 'old session signed out');
  assert.equal((await api().get('/api/auth/me').set(auth(changed.body.token))).status, 200, 'returned token works');
  assert.equal((await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Newpass123' })).status, 401);
  assert.equal((await api().post('/api/auth/login').send({ email: 'asha@example.com', password: 'Fresh1234' })).status, 200);
  ctx.customerToken = changed.body.token;
});

test('owner parking management: list, reviews, photo delete, slot delete, archive', async () => {
  const mine = await api().get('/api/parkings/mine').set(auth(ctx.ownerToken));
  assert.equal(mine.status, 200);
  const phoenix = mine.body.parkings.find((p) => p._id === ctx.parkingId);
  assert.ok(phoenix, 'owner sees their own parking');
  assert.ok(phoenix.availability, 'with live availability');
  assert.equal((await api().get('/api/parkings/mine').set(auth(ctx.customerToken))).status, 403);

  const reviews = await api().get(`/api/parkings/${ctx.parkingId}/reviews`);
  assert.equal(reviews.status, 200);
  assert.equal(reviews.body.reviews.length, 1);
  assert.equal(reviews.body.reviews[0].rating, 5);
  assert.equal(reviews.body.reviews[0].user.name, 'Asha R Rao');
  assert.equal(reviews.body.reviews[0].user.email, undefined, 'reviewer email is not public');

  const detail = await api().get(`/api/parkings/${ctx.parkingId}`);
  const photoId = detail.body.parking.photos[0]._id;
  const intruder = await api().post('/api/auth/login').send({ email: 'other.owner@example.com', password: 'Secret123' });
  ctx.intruderToken = intruder.body.token;
  assert.equal((await api().delete(`/api/parkings/${ctx.parkingId}/photos/${photoId}`).set(auth(ctx.intruderToken))).status, 403);
  const removedPhoto = await api().delete(`/api/parkings/${ctx.parkingId}/photos/${photoId}`).set(auth(ctx.ownerToken));
  assert.equal(removedPhoto.status, 200, JSON.stringify(removedPhoto.body));
  assert.equal(removedPhoto.body.photos.length, 0);
  assert.equal((await api().delete(`/api/parkings/${ctx.parkingId}/photos/${photoId}`).set(auth(ctx.ownerToken))).status, 404);

  // A slot holding an upcoming booking cannot be deleted; a free one can.
  const slots = await ParkingSlot.find({ parking: ctx.parkingId });
  const isBusy = (s) => s.reservations.some((r) => r.endTime > new Date());
  const busySlot = slots.find(isBusy);
  const freeSlot = slots.find((s) => !isBusy(s));
  assert.ok(busySlot && freeSlot, 'fixture has both a booked and a free slot');
  assert.equal((await api().delete(`/api/slots/${busySlot._id}`).set(auth(ctx.ownerToken))).status, 409);
  assert.equal((await api().delete(`/api/slots/${freeSlot._id}`).set(auth(ctx.intruderToken))).status, 403);
  const removedSlot = await api().delete(`/api/slots/${freeSlot._id}`).set(auth(ctx.ownerToken));
  assert.equal(removedSlot.status, 200, JSON.stringify(removedSlot.body));
  assert.ok(!removedSlot.body.slots.some((s) => s.id === String(freeSlot._id)));
  assert.equal(await ParkingSlot.countDocuments({ parking: ctx.parkingId }), slots.length - 1);
  const parkingAfter = await api().get(`/api/parkings/${ctx.parkingId}`);
  assert.equal(parkingAfter.body.parking.totalSlots, slots.length - 1, 'total slot count kept in sync');

  // Archiving: refused while bookings are open, allowed for an unused location.
  const busy = await api().delete(`/api/parkings/${ctx.parkingId}`).set(auth(ctx.ownerToken));
  assert.equal(busy.status, 409);
  const temp = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload({ name: 'Temporary Lot', latitude: 18.7, longitude: 73.7 }));
  assert.equal((await api().delete(`/api/parkings/${temp.body.parking._id}`).set(auth(ctx.intruderToken))).status, 403);
  await api().delete(`/api/parkings/${temp.body.parking._id}`).set(auth(ctx.ownerToken)).expect(200);
  const after = await api().get('/api/parkings/mine').set(auth(ctx.ownerToken));
  assert.ok(!after.body.parkings.some((p) => p._id === temp.body.parking._id), 'archived parking is hidden');
});

test('checkout reopen, payment failure and retry, owner check-in/out and reject', async () => {
  const book = (vehicleNumber, startHours, endHours) => api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.parkingId, startTime: hoursFromNow(startHours).toISOString(), endTime: hoursFromNow(endHours).toISOString(), vehicleType: 'Car', vehicleNumber,
  });

  const created = await book('MH12 EF 1111', 0.1, 1);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { booking, checkout } = created.body;

  const reopen = await api().get(`/api/bookings/${booking._id}/checkout`).set(auth(ctx.customerToken));
  assert.equal(reopen.status, 200);
  assert.equal(reopen.body.checkout.orderId, checkout.orderId);

  const stranger = await registerAndVerify({ name: 'Nosy Customer', email: 'nosy@example.com' });
  assert.equal((await api().get(`/api/bookings/${booking._id}/checkout`).set(auth(stranger.token))).status, 404);
  assert.equal((await api().post('/api/payments/failure').set(auth(stranger.token)).send({ razorpay_order_id: checkout.orderId })).status, 404);

  const failed = await api().post('/api/payments/failure').set(auth(ctx.customerToken)).send({ razorpay_order_id: checkout.orderId, reason: 'Card declined' });
  assert.equal(failed.status, 200);
  assert.equal((await Payment.findOne({ razorpayOrderId: checkout.orderId })).status, 'failed');
  assert.equal((await Booking.findById(booking._id)).paymentStatus, 'failed');

  // The slot stays on hold, so the customer can retry the same order.
  assert.equal((await api().get(`/api/bookings/${booking._id}/checkout`).set(auth(ctx.customerToken))).status, 200);
  const retry = await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(checkout.orderId));
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(retry.body.booking.status, 'confirmed');
  assert.equal((await api().get(`/api/bookings/${booking._id}/checkout`).set(auth(ctx.customerToken))).status, 400, 'nothing left to pay');

  // Owner check-in / check-out by booking id.
  assert.equal((await api().post(`/api/owner/bookings/${booking._id}/check-in`).set(auth(ctx.intruderToken))).status, 404);
  assert.equal((await api().post(`/api/owner/bookings/${booking._id}/check-out`).set(auth(ctx.ownerToken))).status, 400, 'cannot check out before check-in');
  const checkIn = await api().post(`/api/owner/bookings/${booking._id}/check-in`).set(auth(ctx.ownerToken));
  assert.equal(checkIn.status, 200, JSON.stringify(checkIn.body));
  assert.equal(checkIn.body.booking.status, 'active');
  assert.equal((await api().post(`/api/owner/bookings/${booking._id}/check-in`).set(auth(ctx.ownerToken))).status, 400, 'cannot check in twice');
  const slotInUse = await api().delete(`/api/slots/${booking.slot}`).set(auth(ctx.ownerToken));
  assert.equal(slotInUse.status, 409, 'occupied slot cannot be deleted');
  const checkOut = await api().post(`/api/owner/bookings/${booking._id}/check-out`).set(auth(ctx.ownerToken));
  assert.equal(checkOut.status, 200);
  assert.equal(checkOut.body.booking.status, 'completed');

  // Owner rejects a confirmed booking: customer is refunded in full.
  const toReject = await book('MH12 EF 2222', 5, 6);
  await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(toReject.body.checkout.orderId)).expect(200);
  assert.equal((await api().post(`/api/owner/bookings/${toReject.body.booking._id}/reject`).set(auth(ctx.intruderToken)).send({})).status, 404);
  const rejected = await api().post(`/api/owner/bookings/${toReject.body.booking._id}/reject`).set(auth(ctx.ownerToken)).send({ reason: 'Lot closed for maintenance' });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  assert.equal(rejected.body.booking.status, 'cancelled');
  assert.equal(rejected.body.booking.paymentStatus, 'refunded');
  assert.equal((await Payment.findOne({ booking: toReject.body.booking._id })).status, 'refunded');

  // Mark one notification read without touching the others.
  await settle();
  const unread = await api().get('/api/notifications').set(auth(ctx.customerToken)).query({ unread: 'true' });
  assert.ok(unread.body.unreadCount >= 2, 'new notifications arrived');
  const target = unread.body.notifications[0];
  await api().patch(`/api/notifications/${target._id}/read`).set(auth(stranger.token)).expect(200);
  const stillUnread = await api().get('/api/notifications').set(auth(ctx.customerToken)).query({ unread: 'true' });
  assert.equal(stillUnread.body.unreadCount, unread.body.unreadCount, 'another user cannot mark it read');
  await api().patch(`/api/notifications/${target._id}/read`).set(auth(ctx.customerToken)).expect(200);
  const nowRead = await api().get('/api/notifications').set(auth(ctx.customerToken)).query({ unread: 'true' });
  assert.equal(nowRead.body.unreadCount, unread.body.unreadCount - 1);
  assert.ok(!nowRead.body.notifications.some((n) => n._id === target._id));
});

test('admin parking list, booking cancellation and refund retry', async () => {
  const all = await api().get('/api/admin/parkings').set(auth(ctx.adminToken));
  assert.equal(all.status, 200);
  assert.ok(all.body.total >= 3);
  const phoenix = all.body.parkings.find((p) => p._id === ctx.parkingId);
  assert.equal(phoenix.owner.email, 'ravi.owner@example.com');
  assert.ok(!all.body.parkings.some((p) => p.status === 'archived'), 'archived locations hidden by default');
  const suspended = await api().get('/api/admin/parkings').set(auth(ctx.adminToken)).query({ status: 'suspended' });
  assert.ok(suspended.body.parkings.some((p) => p._id === ctx.singleParkingId));
  const search = await api().get('/api/admin/parkings').set(auth(ctx.adminToken)).query({ q: 'phoenix' });
  assert.equal(search.body.total, 1);
  assert.equal((await api().get('/api/admin/parkings').set(auth(ctx.ownerToken))).status, 403);

  const created = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.parkingId, startTime: hoursFromNow(10).toISOString(), endTime: hoursFromNow(11).toISOString(), vehicleType: 'Car', vehicleNumber: 'MH12 GH 3333',
  });
  await api().post('/api/payments/verify').set(auth(ctx.customerToken)).send(payOrder(created.body.checkout.orderId)).expect(200);

  // The gateway is down when the admin cancels: refund is recorded as failed, not lost.
  gateway.failRefunds = 1;
  assert.equal((await api().post(`/api/admin/bookings/${created.body.booking._id}/cancel`).set(auth(ctx.ownerToken)).send({})).status, 403);
  const cancel = await api().post(`/api/admin/bookings/${created.body.booking._id}/cancel`).set(auth(ctx.adminToken)).send({ reason: 'Duplicate booking' });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  assert.equal(cancel.body.booking.status, 'cancelled');
  assert.equal(cancel.body.booking.cancelledBy, 'admin');
  const payment = await Payment.findOne({ booking: created.body.booking._id });
  assert.equal(payment.status, 'refund_pending');
  assert.equal(payment.refund.status, 'failed');

  const pending = await api().get('/api/admin/payments').set(auth(ctx.adminToken)).query({ status: 'refund_pending' });
  assert.ok(pending.body.payments.some((p) => p._id === String(payment._id)));
  assert.equal((await api().post(`/api/admin/payments/${payment._id}/retry-refund`).set(auth(ctx.customerToken))).status, 403);
  const retry = await api().post(`/api/admin/payments/${payment._id}/retry-refund`).set(auth(ctx.adminToken));
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(retry.body.payment.status, 'refunded');
  assert.equal(retry.body.payment.refund.amount, 40);
  assert.equal((await api().post(`/api/admin/payments/${payment._id}/retry-refund`).set(auth(ctx.adminToken))).status, 400, 'only failed refunds can be retried');
  assert.equal((await Booking.findById(created.body.booking._id)).paymentStatus, 'refunded');
});

test('occupancy sensor endpoint requires the shared key and rejects stale readings', async () => {
  const slot = await ParkingSlot.findOne({ parking: ctx.parkingId, isActive: true });
  const reading = (overrides = {}) => ({ slotId: String(slot._id), isOccupied: true, observedAt: new Date().toISOString(), ...overrides });

  assert.equal((await api().post('/api/slots/sensor-reading').send(reading())).status, 401);
  assert.equal((await api().post('/api/slots/sensor-reading').set('x-sensor-api-key', 'wrong').send(reading())).status, 401);

  const ok = await api().post('/api/slots/sensor-reading').set('x-sensor-api-key', 'test_sensor_key').send(reading());
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.isOccupied, true);
  assert.equal((await ParkingSlot.findById(slot._id)).sensorOccupied, true, 'stored in MongoDB');

  const older = await api().post('/api/slots/sensor-reading').set('x-sensor-api-key', 'test_sensor_key')
    .send(reading({ isOccupied: false, observedAt: new Date(Date.now() - 60_000).toISOString() }));
  assert.equal(older.status, 409, 'out-of-order reading is ignored');
  const ancient = await api().post('/api/slots/sensor-reading').set('x-sensor-api-key', 'test_sensor_key')
    .send(reading({ observedAt: new Date(Date.now() - 10 * 60_000).toISOString() }));
  assert.equal(ancient.status, 400);
  const missing = await api().post('/api/slots/sensor-reading').set('x-sensor-api-key', 'test_sensor_key')
    .send(reading({ slotId: '0123456789abcdef01234567' }));
  assert.equal(missing.status, 404);
});

// ------------------------------------------------------------------ new features
test('slots are named A1, A2…; customers see a live breakdown and can pick a specific slot', async () => {
  const created = await api().post('/api/parkings').set(auth(ctx.ownerToken)).send(parkingPayload({
    name: 'City Mall Parking', totalSlots: 12, latitude: 18.53, longitude: 73.87, hourlyPrice: 40,
  }));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  ctx.mallId = created.body.parking._id;
  assert.equal(created.body.parking.acceptsOfflinePayment, true, 'pay at parking is on by default');
  await api().patch(`/api/admin/parkings/${ctx.mallId}/status`).set(auth(ctx.adminToken)).send({ status: 'approved' }).expect(200);

  const board = await api().get(`/api/parkings/${ctx.mallId}/slots`).set(auth(ctx.ownerToken));
  assert.deepEqual(board.body.slots.slice(0, 3).map((s) => s.slotNumber), ['A1', 'A2', 'A3']);
  assert.equal(board.body.slots[9].slotNumber, 'A10', 'natural order: A10 after A9');
  const more = await api().post(`/api/parkings/${ctx.mallId}/slots`).set(auth(ctx.ownerToken)).send({ count: 2, prefix: 'B' });
  assert.ok(more.body.slots.some((s) => s.slotNumber === 'B1') && more.body.slots.some((s) => s.slotNumber === 'B2'));
  const a12 = board.body.slots.find((s) => s.slotNumber === 'A12');
  await api().patch(`/api/slots/${a12.id}`).set(auth(ctx.ownerToken)).send({ isActive: false }).expect(200);

  const start = hoursFromNow(4).toISOString();
  const end = hoursFromNow(6).toISOString();
  const quote = await api().get(`/api/parkings/${ctx.mallId}/quote`).query({ start, end, vehicleType: 'Car' });
  assert.equal(quote.status, 200);
  assert.equal(quote.body.freeSlots.length, 13, '14 slots minus 1 in maintenance');
  assert.ok(!quote.body.freeSlots.some((s) => s.slotNumber === 'A12'));
  const a7 = quote.body.freeSlots.find((s) => s.slotNumber === 'A7');

  const picked = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.mallId, slotId: a7.id, startTime: start, endTime: end, vehicleType: 'Car', vehicleNumber: 'MH12 SL 0007', paymentMethod: 'offline',
  });
  assert.equal(picked.status, 201, JSON.stringify(picked.body));
  assert.equal(picked.body.booking.slotNumber, 'A7', 'the chosen slot is booked');
  const taken = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.mallId, slotId: a7.id, startTime: start, endTime: end, vehicleType: 'Car', vehicleNumber: 'MH12 SL 0008', paymentMethod: 'offline',
  });
  assert.equal(taken.status, 409, 'the same slot cannot be booked twice');
  const after = await api().get(`/api/parkings/${ctx.mallId}/quote`).query({ start, end, vehicleType: 'Car' });
  assert.ok(!after.body.freeSlots.some((s) => s.slotNumber === 'A7'));
  await api().post(`/api/bookings/${picked.body.booking._id}/cancel`).set(auth(ctx.customerToken)).send({}).expect(200);

  const detail = await api().get(`/api/parkings/${ctx.mallId}`);
  const a = detail.body.parking.availability;
  assert.equal(a.totalSlots, 14);
  assert.equal(a.maintenanceSlots, 1);
  assert.equal(a.availableNow + a.occupiedNow + a.reservedNow + a.maintenanceSlots, a.totalSlots, 'breakdown adds up to total');
});

test('pay at parking: instant reservation, limits, approval, collection, overstay, no-show release', async () => {
  const book = (vehicleNumber, startHours, endHours, extra = {}) => api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.mallId, startTime: hoursFromNow(startHours).toISOString(), endTime: hoursFromNow(endHours).toISOString(),
    vehicleType: 'Car', vehicleNumber, paymentMethod: 'offline', ...extra,
  });

  const first = await book('MH12 OF 0001', 0.1, 1);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.checkout, null, 'no online checkout');
  assert.equal(first.body.booking.status, 'confirmed');
  assert.equal(first.body.booking.paymentMethod, 'offline');
  assert.equal(first.body.booking.paymentStatus, 'unpaid');
  assert.match(first.body.booking.qrValue, /^PARKBAY:[a-f0-9]{48}$/, 'QR ticket issued immediately');
  const slot = await ParkingSlot.findById(first.body.booking.slot);
  assert.equal(slot.reservations.find((r) => String(r.booking) === first.body.booking._id).holdExpiresAt, null, 'firm reservation');
  assert.equal((await api().get(`/api/bookings/${first.body.booking._id}/checkout`).set(auth(ctx.customerToken))).body.code, 'PAY_AT_PARKING');
  await settle();
  assert.ok(outbox.some((m) => /pay at parking/.test(m.subject) && m.attachments?.length), 'confirmation email with QR');

  const clash = await book('MH12 OF 0001', 0.5, 2);
  assert.equal(clash.body.code, 'VEHICLE_OVERLAP');
  await book('MH12 OF 0002', 8, 9).expect(201);
  await book('MH12 OF 0003', 10, 11).expect(201);
  const fourth = await book('MH12 OF 0004', 12, 13);
  assert.equal(fourth.status, 409);
  assert.equal(fourth.body.code, 'OFFLINE_LIMIT', 'at most 3 unpaid pay-at-parking bookings');

  // Unpaid bookings can be cancelled any time before arrival (nothing to refund).
  const mine = await api().get('/api/bookings/mine').set(auth(ctx.customerToken)).query({ scope: 'upcoming' });
  const third = mine.body.bookings.find((b) => b.vehicleNumber === 'MH12 OF 0003');
  const cancelled = await api().post(`/api/bookings/${third._id}/cancel`).set(auth(ctx.customerToken)).send({});
  assert.equal(cancelled.status, 200);
  assert.equal((await Payment.findOne({ booking: third._id })).status, 'cancelled');

  // Owner check-in, then the vehicle overstays.
  const id = first.body.booking._id;
  await api().post(`/api/owner/bookings/${id}/check-in`).set(auth(ctx.ownerToken)).expect(200);
  await Booking.updateOne({ _id: id }, { $set: { startTime: hoursFromNow(-3), endTime: new Date(Date.now() - 70 * 60_000) } });
  const due = await api().get(`/api/owner/bookings/${id}/due`).set(auth(ctx.ownerToken));
  assert.equal(due.status, 200);
  assert.ok(due.body.due.overstayMinutes >= 70);
  assert.equal(due.body.due.overstayCharge, 80, '70 min late = 2 started hours × ₹40');
  assert.equal(due.body.due.total, first.body.booking.amount + 80);

  const blocked = await api().post(`/api/owner/bookings/${id}/check-out`).set(auth(ctx.ownerToken));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'PAYMENT_DUE', 'cannot leave before paying');
  assert.equal(blocked.body.details.bookingId, id, 'gate screen can collect straight from the scan');
  assert.equal(blocked.body.details.total, first.body.booking.amount + 80);
  assert.equal((await api().post(`/api/owner/bookings/${id}/collect-payment`).set(auth(ctx.intruderToken)).send({ method: 'cash' })).status, 404);
  assert.equal((await api().post(`/api/owner/bookings/${id}/collect-payment`).set(auth(ctx.ownerToken)).send({ method: 'cheque' })).status, 400);
  const collected = await api().post(`/api/owner/bookings/${id}/collect-payment`).set(auth(ctx.ownerToken)).send({ method: 'upi' });
  assert.equal(collected.status, 200, JSON.stringify(collected.body));
  assert.equal(collected.body.booking.paymentStatus, 'paid');
  assert.equal(collected.body.booking.overstayCharge, 80);
  const payment = await Payment.findOne({ booking: id });
  assert.equal(payment.status, 'paid');
  assert.equal(payment.provider, 'offline');
  assert.equal(payment.method, 'upi');
  assert.equal(payment.amount, first.body.booking.amount + 80);
  assert.equal((await api().post(`/api/owner/bookings/${id}/collect-payment`).set(auth(ctx.ownerToken)).send({ method: 'cash' })).body.code, 'ALREADY_PAID');
  const out = await api().post(`/api/owner/bookings/${id}/check-out`).set(auth(ctx.ownerToken));
  assert.equal(out.status, 200);
  assert.equal(out.body.booking.status, 'completed');
  const receipt = await api().get(`/api/payments/${payment._id}/receipt`).set(auth(ctx.customerToken));
  assert.match(receipt.text, /Paid at parking · UPI at counter/);
  assert.match(receipt.text, /Overstay/);

  // No-show: unpaid reservation is released after the check-in grace period.
  const second = mine.body.bookings.find((b) => b.vehicleNumber === 'MH12 OF 0002');
  await Booking.updateOne({ _id: second._id }, { $set: { startTime: new Date(Date.now() - 20 * 60_000) } });
  await bookingService.expireNoShows();
  assert.equal((await Booking.findById(second._id)).status, 'expired');
  assert.equal((await Payment.findOne({ booking: second._id })).status, 'cancelled');
  const freed = await ParkingSlot.findById(second.slot);
  assert.ok(!freed.reservations.some((r) => String(r.booking) === second._id), 'slot released');

  // Owner approval also applies to pay-at-parking bookings.
  await api().put(`/api/parkings/${ctx.mallId}`).set(auth(ctx.ownerToken)).send({ autoApproveBookings: false }).expect(200);
  const awaiting = await book('MH12 OF 0005', 20, 21);
  assert.equal(awaiting.body.booking.status, 'pending');
  assert.equal(awaiting.body.booking.approvalStatus, 'awaiting');
  const approved = await api().post(`/api/owner/bookings/${awaiting.body.booking._id}/approve`).set(auth(ctx.ownerToken));
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.booking.status, 'confirmed');
  await api().put(`/api/parkings/${ctx.mallId}`).set(auth(ctx.ownerToken)).send({ autoApproveBookings: true, acceptsOfflinePayment: false }).expect(200);
  const refused = await book('MH12 OF 0006', 22, 23);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.code, 'OFFLINE_NOT_ACCEPTED', 'owners can switch pay-at-parking off');
  await api().put(`/api/parkings/${ctx.mallId}`).set(auth(ctx.ownerToken)).send({ acceptsOfflinePayment: true }).expect(200);

  const analytics = await api().get('/api/owner/analytics').set(auth(ctx.ownerToken));
  assert.ok(analytics.body.analytics.earnings.today.amount >= payment.amount, 'collected cash counts in today\'s earnings');
  assert.ok(analytics.body.analytics.earnings.week.amount >= analytics.body.analytics.earnings.today.amount);
  assert.ok(analytics.body.analytics.earnings.month.amount >= analytics.body.analytics.earnings.today.amount);
  assert.equal(typeof analytics.body.analytics.occupancy.maintenanceSlots, 'number');
});

test('parking-time-ends-soon reminder is sent once to parked vehicles', async () => {
  const created = await api().post('/api/bookings').set(auth(ctx.customerToken)).send({
    parkingId: ctx.mallId, startTime: hoursFromNow(0.05).toISOString(), endTime: hoursFromNow(1).toISOString(), vehicleType: 'Car', vehicleNumber: 'MH12 TL 0001', paymentMethod: 'offline',
  });
  await api().post(`/api/owner/bookings/${created.body.booking._id}/check-in`).set(auth(ctx.ownerToken)).expect(200);
  await Booking.updateOne({ _id: created.body.booking._id }, { $set: { endTime: new Date(Date.now() + 10 * 60_000) } });
  assert.ok(await bookingService.sendEndingSoonReminders() >= 1);
  assert.equal(await bookingService.sendEndingSoonReminders(), 0, 'not sent twice');
  await settle();
  const notes = await api().get('/api/notifications').set(auth(ctx.customerToken));
  assert.ok(notes.body.notifications.some((n) => n.title === 'Parking time ends soon'));
});

test('admin verifies parking owners; customers see the verified badge', async () => {
  const owners = await api().get('/api/admin/users').set(auth(ctx.adminToken)).query({ verified: 'false' });
  const ravi = owners.body.users.find((u) => u.email === 'ravi.owner@example.com');
  assert.ok(ravi, 'unverified owners are listed');
  assert.equal((await api().get('/api/admin/stats').set(auth(ctx.adminToken))).body.stats.unverifiedOwners >= 1, true);

  assert.equal((await api().patch(`/api/admin/users/${ravi._id}/verification`).set(auth(ctx.ownerToken)).send({ verified: true })).status, 403);
  assert.equal((await api().patch(`/api/admin/users/${ctx.customerId}/verification`).set(auth(ctx.adminToken)).send({ verified: true })).status, 400, 'only owners');
  const verified = await api().patch(`/api/admin/users/${ravi._id}/verification`).set(auth(ctx.adminToken)).send({ verified: true });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.user.isOwnerVerified, true);
  assert.equal((await api().get(`/api/parkings/${ctx.mallId}`)).body.parking.owner.isVerified, true);
  assert.equal((await api().get('/api/auth/me').set(auth(ctx.ownerToken))).body.user.isOwnerVerified, true);
  const parkings = await api().get('/api/admin/parkings').set(auth(ctx.adminToken)).query({ q: 'City Mall' });
  assert.equal(parkings.body.parkings[0].owner.isVerified, true);
});

test('complaints: customer raises a ticket, admin replies and resolves, thread is private', async () => {
  const bookingId = (await Booking.findOne({ vehicleNumber: 'MH12 OF 0001' }))._id;
  const invalid = await api().post('/api/complaints').set(auth(ctx.customerToken)).send({ category: 'booking', subject: 'Hi', message: 'short' });
  assert.equal(invalid.status, 400);
  const foreign = await api().post('/api/complaints').set(auth(ctx.intruderToken)).send({ category: 'booking', subject: 'Not mine', message: 'This booking is not mine at all.', bookingId: String(bookingId) });
  assert.equal(foreign.status, 404, 'cannot attach someone else\'s booking');
  assert.equal((await api().post('/api/complaints').set(auth(ctx.adminToken)).send({ category: 'other', subject: 'Admin', message: 'Admins do not raise complaints.' })).status, 403);

  const raised = await api().post('/api/complaints').set(auth(ctx.customerToken)).send({
    category: 'payment', subject: 'Overstay charge seems high', message: 'I was charged ₹80 overstay but left only a little late.', bookingId: String(bookingId),
  });
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  const complaint = raised.body.complaint;
  assert.match(complaint.ticketCode, /^CMP-\d{6}-[A-Z2-9]{8}$/);
  assert.equal(complaint.status, 'open');
  assert.equal(complaint.booking.bookingCode.startsWith('PB-'), true);
  assert.equal(complaint.parking.name, 'City Mall Parking');

  assert.equal((await api().get(`/api/complaints/${complaint._id}`).set(auth(ctx.intruderToken))).status, 404, 'other users cannot read it');
  const mine = await api().get('/api/complaints/mine').set(auth(ctx.customerToken));
  assert.ok(mine.body.complaints.some((c) => c._id === complaint._id));

  const queue = await api().get('/api/admin/complaints').set(auth(ctx.adminToken)).query({ status: 'open' });
  assert.ok(queue.body.complaints.some((c) => c._id === complaint._id));
  assert.equal(queue.body.counts.open >= 1, true);
  assert.equal((await api().get('/api/admin/stats').set(auth(ctx.adminToken))).body.stats.openComplaints >= 1, true);

  const reply = await api().post(`/api/complaints/${complaint._id}/messages`).set(auth(ctx.adminToken)).send({ message: 'Checking with the parking owner now.' });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.complaint.status, 'in_progress', 'admin reply moves it to in progress');
  const resolved = await api().patch(`/api/admin/complaints/${complaint._id}/status`).set(auth(ctx.adminToken)).send({ status: 'resolved', note: 'The charge follows the posted overstay rule.' });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.complaint.status, 'resolved');
  assert.equal(resolved.body.complaint.messages.length, 3);

  const reopen = await api().post(`/api/complaints/${complaint._id}/messages`).set(auth(ctx.customerToken)).send({ message: 'I still disagree.' });
  assert.equal(reopen.body.complaint.status, 'open', 'customer reply reopens a resolved complaint');
  await api().patch(`/api/admin/complaints/${complaint._id}/status`).set(auth(ctx.adminToken)).send({ status: 'closed' }).expect(200);
  const closed = await api().post(`/api/complaints/${complaint._id}/messages`).set(auth(ctx.customerToken)).send({ message: 'Hello?' });
  assert.equal(closed.status, 400);
  assert.equal(closed.body.code, 'COMPLAINT_CLOSED');

  await settle();
  const notes = await api().get('/api/notifications').set(auth(ctx.customerToken));
  assert.ok(notes.body.notifications.filter((n) => n.type === 'complaint').length >= 3, 'customer notified of each update');
  const admin = await Admin.findOne({}).lean();
  assert.ok(admin.auditLog.some((entry) => entry.action === 'complaint_resolved'));
});
