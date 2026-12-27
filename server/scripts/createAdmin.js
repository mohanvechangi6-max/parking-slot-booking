/* Creates (or promotes) the platform administrator.
 * Usage: set ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME and ADMIN_PHONE in server/.env
 * (or the shell), then run:  npm run create-admin
 */
const mongoose = require('mongoose');
const env = require('../config/env');
const Admin = require('../models/Admin');
const User = require('../models/User');
const { normalizePhone } = require('../utils/format');

const run = async () => {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'ParkBay Admin').trim();
  const phone = normalizePhone(process.env.ADMIN_PHONE || '');
  if (!email || !password || !phone) {
    throw new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_PHONE before running this script.');
  }
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters and contain a letter and a number.');
  }

  const targetUri = process.env.ATLAS_MONGO_URI || env.mongoUri;
  await mongoose.connect(targetUri);
  let user = await User.findOne({ email }).select('+password');
  if (user) {
    user.role = 'admin';
    user.isEmailVerified = true;
    user.status = 'active';
    user.password = password;
  } else {
    user = new User({ name, email, phone, password, role: 'admin', isEmailVerified: true });
  }
  await user.save();
  await Admin.updateOne(
    { user: user._id },
    { $setOnInsert: { user: user._id, permissions: Admin.PERMISSIONS, isSuperAdmin: true } },
    { upsert: true },
  );
  console.log(`Admin ready: ${email}`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exit(1);
});
