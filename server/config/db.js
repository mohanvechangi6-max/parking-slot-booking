const mongoose = require('mongoose');
const env = require('./env');

const connectDatabase = async (uri = env.mongoUri) => {
  if (!uri) {
    throw new Error('MONGO_URI must be configured.');
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });

  // Older records may contain phone: null. Remove them before rebuilding the
  // partial unique index so MongoDB does not treat null as a duplicate phone.
  await mongoose.connection.collection('users').updateMany(
    { $or: [{ phone: null }, { phone: '' }] },
    { $unset: { phone: 1 } },
  );

  // Build declared indexes (unique email, partial unique phone, geo index, slot-number uniqueness, ...).
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
  return mongoose.connection;
};

module.exports = { connectDatabase };
