const crypto = require('crypto');
const mongoose = require('mongoose');
const ParkingSlot = require('../models/ParkingSlot');
const { emitAvailabilityUpdate } = require('../utils/parkingEvents');

const updateOccupancy = async (req, res) => {
  const expectedKey = process.env.SENSOR_API_KEY;
  const providedKey = req.get('x-sensor-api-key');

  if (!expectedKey) {
    return res.status(503).json({ success: false, message: 'Sensor integration is not configured.' });
  }
  if (
    typeof providedKey !== 'string'
    || Buffer.byteLength(providedKey) !== Buffer.byteLength(expectedKey)
    || !crypto.timingSafeEqual(Buffer.from(providedKey), Buffer.from(expectedKey))
  ) {
    return res.status(401).json({ success: false, message: 'Invalid sensor credentials.' });
  }

  const { slotId, isOccupied, observedAt, deviceId } = req.body;
  if (!mongoose.isValidObjectId(slotId) || typeof isOccupied !== 'boolean') {
    return res.status(400).json({ success: false, message: 'A valid slotId and boolean isOccupied value are required.' });
  }
  const observationTime = new Date(observedAt);
  const now = new Date();
  if (
    Number.isNaN(observationTime.getTime())
    || observationTime > new Date(now.getTime() + 60_000)
    || observationTime < new Date(now.getTime() - 5 * 60_000)
  ) {
    return res.status(400).json({ success: false, message: 'observedAt must be within five minutes of server time.' });
  }

  try {
    const slot = await ParkingSlot.findOneAndUpdate(
      {
        _id: slotId,
        $or: [
          { sensorUpdatedAt: { $lt: observationTime } },
          { sensorUpdatedAt: null },
          { sensorUpdatedAt: { $exists: false } },
        ],
      },
      {
        $set: {
          sensorOccupied: isOccupied,
          sensorUpdatedAt: observationTime,
          sensorDeviceId: typeof deviceId === 'string' ? deviceId.slice(0, 100) : null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    );

    if (!slot) {
      const exists = await ParkingSlot.exists({ _id: slotId });
      return exists
        ? res.status(409).json({ success: false, message: 'A newer sensor reading is already recorded.' })
        : res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    emitAvailabilityUpdate(req.app.get('io'), slot.location).catch((error) => {
      console.error('Unable to broadcast sensor availability:', error.message);
    });
    return res.status(200).json({
      success: true,
      slotId: slot._id,
      isOccupied: slot.sensorOccupied,
      observedAt: slot.sensorUpdatedAt,
    });
  } catch (error) {
    console.error('Unable to update sensor occupancy:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to record sensor occupancy.' });
  }
};

module.exports = { updateOccupancy };
