const mongoose = require('mongoose');
const User = require('../models/User');
const Parking = require('../models/Parking');
const ParkingSlot = require('../models/ParkingSlot');
const { locations } = require('./seedDemo');

const targetUri = process.env.ATLAS_MONGO_URI;
const ownerEmail = process.env.PARKBAY_SEED_OWNER_EMAIL?.trim().toLowerCase();

const run = async () => {
  if (!targetUri || !/^mongodb(?:\+srv)?:\/\//.test(targetUri)) {
    throw new Error('Set ATLAS_MONGO_URI in server/.env to the Atlas URI used by the deployed backend.');
  }
  if (!ownerEmail) {
    throw new Error('Set PARKBAY_SEED_OWNER_EMAIL to an active, verified owner account in Atlas.');
  }

  await mongoose.connect(targetUri, { serverSelectionTimeoutMS: 10000 });
  const owner = await User.findOne({ email: ownerEmail }).select('_id role status isOwnerVerified').lean();
  if (!owner || owner.role !== 'owner' || owner.status !== 'active' || !owner.isOwnerVerified) {
    throw new Error('The target account must exist in Atlas and be an active, verified owner. No parking data was added.');
  }

  const names = locations.map((location) => location.name);
  const existingNames = await Parking.find({ name: { $in: names } }).select('_id owner name address.city').lean();
  const mismatchedOwner = existingNames.find((parking) => String(parking.owner) !== String(owner._id));
  if (mismatchedOwner) {
    throw new Error(`A location named "${mismatchedOwner.name}" already belongs to another account. No parking data was added.`);
  }

  let created = 0;
  let updated = 0;
  let slotsAdded = 0;
  for (const location of locations) {
    let parking = await Parking.findOne({ owner: owner._id, name: location.name });
    if (!parking) {
      parking = await Parking.create({
        owner: owner._id,
        name: location.name,
        description: `Convenient and live-managed parking at ${location.address.line1}.`,
        address: location.address,
        location: { type: 'Point', coordinates: location.coordinates },
        parkingType: location.parkingType,
        hourlyPrice: location.hourlyPrice,
        dailyPrice: location.dailyPrice,
        isOpen24Hours: true,
        openingTime: '00:00',
        closingTime: '23:59',
        totalSlots: location.totalSlots,
        vehicleTypes: ['Car', 'SUV', 'Bike', 'EV'],
        amenities: location.amenities,
        status: 'approved',
        isAcceptingBookings: true,
        autoApproveBookings: true,
        acceptsOfflinePayment: true,
        ratingAverage: 4.2,
        ratingCount: 12,
      });
      created += 1;
    } else {
      parking.address = location.address;
      parking.location = { type: 'Point', coordinates: location.coordinates };
      parking.parkingType = location.parkingType;
      parking.hourlyPrice = location.hourlyPrice;
      parking.dailyPrice = location.dailyPrice;
      parking.totalSlots = location.totalSlots;
      parking.vehicleTypes = ['Car', 'SUV', 'Bike', 'EV'];
      parking.amenities = location.amenities;
      parking.isOpen24Hours = true;
      parking.isAcceptingBookings = true;
      parking.status = 'approved';
      await parking.save();
      updated += 1;
    }

    const existingSlots = await ParkingSlot.find({ parking: parking._id }).select('slotNumber').lean();
    const existingNumbers = new Set(existingSlots.map((slot) => slot.slotNumber));
    const missingSlots = [];
    for (let index = 1; index <= location.totalSlots; index += 1) {
      const slotNumber = `A${index}`;
      if (!existingNumbers.has(slotNumber)) {
        missingSlots.push({
          parking: parking._id,
          slotNumber,
          vehicleType: index % 8 === 0 ? 'EV' : 'Any',
          isActive: true,
        });
      }
    }
    if (missingSlots.length) {
      await ParkingSlot.insertMany(missingSlots);
      slotsAdded += missingSlots.length;
    }
    await Parking.updateOne({ _id: parking._id }, { $set: { totalSlots: await ParkingSlot.countDocuments({ parking: parking._id }) } });
  }

  const approvedCount = await Parking.countDocuments({ owner: owner._id, status: 'approved', name: { $in: names } });
  const slotCount = await ParkingSlot.countDocuments({ parking: { $in: (await Parking.find({ owner: owner._id, name: { $in: names } }).distinct('_id')) } });
  console.log(JSON.stringify({ created, updated, slotsAdded, approvedLocations: approvedCount, slots: slotCount, targetDatabase: mongoose.connection.name }));
};

run()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
