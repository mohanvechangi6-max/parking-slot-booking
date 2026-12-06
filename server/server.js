const cors = require('cors');
const dotenv = require('dotenv');
const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const authRoutes = require('./routes/authRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const slotRoutes = require('./routes/slotRoutes');

dotenv.config({ path: path.resolve(__dirname, '.env') });

const app = express();
const port = process.env.PORT || 5000;
const localMongoUri = 'mongodb://127.0.0.1:27017/parkbay';
app.use(cors());
app.use(express.json());
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || mongoose.connection.readyState === 1) {
    return next();
  }

  return res.status(503).json({
    success: false,
    message: 'Database is not connected. Set MONGO_URI in server/.env and restart the API.',
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/slots', slotRoutes);

app.get('/api/health', (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, message: 'Database is not connected.' });
  }

  return res.json({ success: true });
});

const startServer = async () => {
  const mongoUri = process.env.MONGO_URI || (
    process.env.NODE_ENV === 'production'
      ? ''
      : localMongoUri
  );

  if (!mongoUri) {
    throw new Error('MONGO_URI must be configured in production.');
  }

  if (!process.env.MONGO_URI) {
    console.warn('MONGO_URI is not configured; using local MongoDB at 127.0.0.1:27017/parkbay.');
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  console.log('Connected to MongoDB');

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
};

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  });
}

module.exports = app;
