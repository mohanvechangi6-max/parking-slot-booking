const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const ParkingSlot = require('../models/ParkingSlot');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/parkbay';

const sampleSlots = [
  { slotNumber: 'A-101', location: 'North Garage', pricePerHour: 4.5 },
  { slotNumber: 'A-102', location: 'North Garage', pricePerHour: 5 },
  { slotNumber: 'A-103', location: 'City Center', pricePerHour: 6 },
  { slotNumber: 'A-104', location: 'Riverfront Parking', pricePerHour: 3.75 },
  { slotNumber: 'A-105', location: 'Old Town Garage', pricePerHour: 4.25 },
  { slotNumber: 'A-106', location: 'Central Plaza', pricePerHour: 5.5 },
  { slotNumber: 'A-107', location: 'Zento Mobility Hub', pricePerHour: 7 },
  { slotNumber: 'A-108', location: 'Eastside Garage', pricePerHour: 4 },
  { slotNumber: 'A-109', location: 'Harbor Point', pricePerHour: 6.25 },
];

const seedSlots = async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo slots cannot be seeded when NODE_ENV is production.');
  }

  if (!process.env.MONGO_URI) {
    console.log('MONGO_URI is not configured; seeding local MongoDB at 127.0.0.1:27017/parkbay.');
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  const existingSlots = await ParkingSlot.estimatedDocumentCount();

  if (existingSlots > 0) {
    console.log(`Skipped: the database already contains ${existingSlots} parking slot(s).`);
    return;
  }

  await ParkingSlot.insertMany(sampleSlots);
  console.log(`Seeded ${sampleSlots.length} demo parking slots.`);
};

seedSlots()
  .catch((error) => {
    console.error('Unable to seed demo parking slots:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
