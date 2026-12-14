process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_IN_TESTS = 'true';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.MONGO_URI = process.env.TEST_MONGO_URI_RL || 'mongodb://127.0.0.1:27017/parkbay_test_ratelimit';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { connectDatabase } = require('../config/db');
const { createApp } = require('../app');

let app;
before(async () => { await connectDatabase(process.env.MONGO_URI); app = createApp(); });
after(async () => { await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });

test('authentication endpoints are rate limited', async () => {
  const statuses = [];
  for (let attempt = 0; attempt < 22; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    const res = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'Wrong1234' });
    statuses.push(res.status);
  }
  assert.equal(statuses.slice(0, 20).every((status) => status === 401), true);
  assert.equal(statuses[21], 429);
});
