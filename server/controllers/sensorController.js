const env = require('../config/env');
const ParkingSlot = require('../models/ParkingSlot');
const AppError = require('../utils/AppError');
const { safeEqual } = require('../utils/tokens');
const { broadcastAvailability } = require('../services/availabilityService');

// Optional hardware integration: occupancy sensors report whether a bay is
// physically occupied. Authenticated with the SENSOR_API_KEY shared secret.
const updateOccupancy = async (req, res) => {
  if (!env.sensorApiKey) throw new AppError(503, 'Sensor integration is not configured.');
  if (!safeEqual(req.get('x-sensor-api-key') || '', env.sensorApiKey)) throw new AppError(401, 'Invalid sensor credentials.');

  const { slotId, isOccupied, observedAt } = req.body;
  const observed = new Date(observedAt);
  const now = Date.now();
  if (observed.getTime() > now + 60_000 || observed.getTime() < now - 5 * 60_000) {
    throw new AppError(400, 'observedAt must be within five minutes of server time.');
  }
  const slot = await ParkingSlot.findOneAndUpdate(
    { _id: slotId, $or: [{ sensorUpdatedAt: null }, { sensorUpdatedAt: { $lt: observed } }] },
    { $set: { sensorOccupied: isOccupied, sensorUpdatedAt: observed } },
    { returnDocument: 'after' },
  );
  if (!slot) {
    if (await ParkingSlot.exists({ _id: slotId })) throw new AppError(409, 'A newer sensor reading is already recorded.');
    throw new AppError(404, 'Parking slot not found.');
  }
  broadcastAvailability(slot.parking);
  res.json({ success: true, slotId: slot._id, isOccupied: slot.sensorOccupied, observedAt: slot.sensorUpdatedAt });
};

module.exports = { updateOccupancy };
