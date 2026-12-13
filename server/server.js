const cors = require('cors');
const dotenv = require('dotenv');
const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const path = require('path');
const User = require('./models/User');
const authRoutes = require('./routes/authRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const sensorRoutes = require('./routes/sensorRoutes');
const slotRoutes = require('./routes/slotRoutes');
const Booking = require('./models/Booking');
const ParkingSlot = require('./models/ParkingSlot');
const { publishParkingChangesToIo } = require('./utils/parkingEvents');

dotenv.config({ path: path.resolve(__dirname, '.env') });

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
});
io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'development-secret');
    const user = await User.findById(decoded.id).select('role');
    if (!user) {
      return next(new Error('Invalid authentication token.'));
    }
    socket.data.user = user;
    return next();
  } catch {
    return next(new Error('Invalid authentication token.'));
  }
});
io.on('connection', (socket) => {
  if (socket.data.user?.role === 'admin') {
    socket.join('admins');
  }
});
app.set('io', io);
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
app.use('/api/sensors', sensorRoutes);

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

  const expirePendingPayments = async () => {
    const now = new Date();
    const expiryFilter = {
      status: { $in: ['pending', 'confirmed'] },
      paymentStatus: 'pending',
      $or: [
        { paymentExpiresAt: { $lte: now } },
        { paymentExpiresAt: null, createdAt: { $lte: new Date(now.getTime() - 15 * 60 * 1000) } },
      ],
    };
    const expiredCandidates = await Booking.find(expiryFilter).select('_id').lean();

    for (const candidate of expiredCandidates) {
      const booking = await Booking.findOneAndUpdate(
        { _id: candidate._id, ...expiryFilter },
        { $set: { status: 'expired' } },
        { returnDocument: 'after' },
      ).populate('slot', 'location');

      if (!booking) continue;
      await ParkingSlot.updateOne(
        { _id: booking.slot?._id || booking.slot },
        { $pull: { reservations: { booking: booking._id } } },
      );
      publishParkingChangesToIo(io, booking, booking.slot?.location);
    }
  };

  await expirePendingPayments();
  const paymentExpiryTimer = setInterval(() => {
    expirePendingPayments().catch((error) => {
      console.error('Unable to expire unpaid bookings:', error.message);
    });
  }, 15_000);
  paymentExpiryTimer.unref();

  httpServer.listen(port, () => {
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
