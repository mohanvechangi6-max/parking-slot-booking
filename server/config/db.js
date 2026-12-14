const mongoose = require('mongoose');
const env = require('./env');

const connectDatabase = async (uri = env.mongoUri) => {
  if (!uri) {
    throw new Error('MONGO_URI must be configured.');
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  // Build declared indexes (unique email/phone, geo index, slot-number uniqueness, ...).
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
  return mongoose.connection;
};

module.exports = { connectDatabase };
