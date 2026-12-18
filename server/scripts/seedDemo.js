const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');
const Parking = require('../models/Parking');
const ParkingSlot = require('../models/ParkingSlot');

const demoOwner = {
  name: 'ParkBay Demo Owner',
  email: 'demo.owner@parkbay.local',
  phone: '+919876543210',
  password: 'DemoOwner123',
  role: 'owner',
  status: 'active',
  isEmailVerified: true,
  isOwnerVerified: true,
};

const locations = [
  {
    name: 'City Mall Parking',
    address: { line1: 'City Mall, Main Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    coordinates: [73.8567, 18.5204],
    hourlyPrice: 40,
    dailyPrice: 280,
    parkingType: 'covered',
    totalSlots: 12,
    amenities: ['CCTV', 'Covered', 'EV charging', 'Accessible'],
  },
  {
    name: 'Phoenix Central Parking',
    address: { line1: 'Phoenix Marketcity, Nagar Road', city: 'Pune', state: 'Maharashtra', postalCode: '411014' },
    coordinates: [73.9161, 18.5613],
    hourlyPrice: 55,
    dailyPrice: 360,
    parkingType: 'multi_storey',
    totalSlots: 16,
    amenities: ['CCTV', 'Covered', 'Valet', 'Lift'],
  },
  {
    name: 'Koregaon Park Garage',
    address: { line1: 'North Main Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    coordinates: [73.8954, 18.5362],
    hourlyPrice: 35,
    dailyPrice: 250,
    parkingType: 'open_air',
    totalSlots: 10,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Hitech City Parking',
    address: { line1: 'Hitech City Main Road', city: 'Hyderabad', state: 'Telangana', postalCode: '500081' },
    coordinates: [78.3811, 17.4435],
    hourlyPrice: 50,
    dailyPrice: 320,
    parkingType: 'covered',
    totalSlots: 14,
    amenities: ['CCTV', 'EV charging', 'Covered'],
  },
  {
    name: 'Connaught Place Parking',
    address: { line1: 'Inner Circle', city: 'New Delhi', state: 'Delhi', postalCode: '110001' },
    coordinates: [77.2167, 28.6328],
    hourlyPrice: 60,
    dailyPrice: 420,
    parkingType: 'covered',
    totalSlots: 18,
    amenities: ['CCTV', 'Lift', 'Accessible', 'Valet'],
  },
  {
    name: 'Bengaluru Central Parking',
    address: { line1: 'Mahatma Gandhi Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' },
    coordinates: [77.6051, 12.9756],
    hourlyPrice: 45,
    dailyPrice: 300,
    parkingType: 'multi_storey',
    totalSlots: 20,
    amenities: ['CCTV', 'Covered', 'Lift', 'Accessible'],
  },
  {
    name: 'Andheri Metro Parking',
    address: { line1: 'Andheri Station Road', city: 'Mumbai', state: 'Maharashtra', postalCode: '400058' },
    coordinates: [72.8464, 19.1197],
    hourlyPrice: 65,
    dailyPrice: 450,
    parkingType: 'covered',
    totalSlots: 22,
    amenities: ['CCTV', 'Covered', 'EV charging'],
  },
  {
    name: 'Marina Beach Parking',
    address: { line1: 'Marina Beach Road', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600005' },
    coordinates: [80.2824, 13.0500],
    hourlyPrice: 30,
    dailyPrice: 220,
    parkingType: 'open_air',
    totalSlots: 15,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Gateway of India Parking',
    address: { line1: 'Apollo Bandar', city: 'Mumbai', state: 'Maharashtra', postalCode: '400001' },
    coordinates: [72.8347, 18.9220],
    hourlyPrice: 70,
    dailyPrice: 480,
    parkingType: 'multi_storey',
    totalSlots: 24,
    amenities: ['CCTV', 'Covered', 'Valet', 'Accessible'],
  },
  {
    name: 'Park Street Parking',
    address: { line1: 'Park Street', city: 'Kolkata', state: 'West Bengal', postalCode: '700016' },
    coordinates: [88.3537, 22.5535],
    hourlyPrice: 40,
    dailyPrice: 280,
    parkingType: 'covered',
    totalSlots: 18,
    amenities: ['CCTV', 'Covered', 'Well lit'],
  },
  {
    name: 'Hawa Mahal Parking',
    address: { line1: 'Badi Chaupar', city: 'Jaipur', state: 'Rajasthan', postalCode: '302002' },
    coordinates: [75.8267, 26.9239],
    hourlyPrice: 35,
    dailyPrice: 240,
    parkingType: 'open_air',
    totalSlots: 16,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Marine Drive Parking',
    address: { line1: 'Marine Drive', city: 'Kochi', state: 'Kerala', postalCode: '682011' },
    coordinates: [76.2673, 9.9816],
    hourlyPrice: 30,
    dailyPrice: 210,
    parkingType: 'open_air',
    totalSlots: 14,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Secunderabad Railway Parking',
    address: { line1: 'Railway Station Road', city: 'Secunderabad', state: 'Telangana', postalCode: '500003' },
    coordinates: [78.5013, 17.4399],
    hourlyPrice: 45,
    dailyPrice: 300,
    parkingType: 'open_air',
    totalSlots: 20,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Indiranagar Parking',
    address: { line1: '100 Feet Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560038' },
    coordinates: [77.6408, 12.9784],
    hourlyPrice: 55,
    dailyPrice: 350,
    parkingType: 'covered',
    totalSlots: 18,
    amenities: ['CCTV', 'Covered', 'EV charging'],
  },
  {
    name: 'Baner Hill Parking',
    address: { line1: 'Baner Road', city: 'Pune', state: 'Maharashtra', postalCode: '411045' },
    coordinates: [73.7866, 18.5590],
    hourlyPrice: 38,
    dailyPrice: 260,
    parkingType: 'open_air',
    totalSlots: 16,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Sector 17 Parking',
    address: { line1: 'Sector 17 Plaza', city: 'Chandigarh', state: 'Chandigarh', postalCode: '160017' },
    coordinates: [76.7794, 30.7418],
    hourlyPrice: 42,
    dailyPrice: 290,
    parkingType: 'multi_storey',
    totalSlots: 22,
    amenities: ['CCTV', 'Lift', 'Accessible'],
  },
  {
    name: 'MG Road Parking',
    address: { line1: 'Mahatma Gandhi Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' },
    coordinates: [77.6101, 12.9752],
    hourlyPrice: 50,
    dailyPrice: 330,
    parkingType: 'covered',
    totalSlots: 20,
    amenities: ['CCTV', 'Covered', 'Valet'],
  },
  {
    name: 'Salt Lake Parking',
    address: { line1: 'Salt Lake Sector V', city: 'Kolkata', state: 'West Bengal', postalCode: '700091' },
    coordinates: [88.4331, 22.5726],
    hourlyPrice: 36,
    dailyPrice: 250,
    parkingType: 'multi_storey',
    totalSlots: 19,
    amenities: ['CCTV', 'Lift', 'EV charging'],
  },
  {
    name: 'Anna Nagar Parking',
    address: { line1: 'Anna Nagar Second Avenue', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600040' },
    coordinates: [80.2048, 13.0850],
    hourlyPrice: 32,
    dailyPrice: 225,
    parkingType: 'open_air',
    totalSlots: 17,
    amenities: ['CCTV', 'Well lit', 'Accessible'],
  },
  {
    name: 'Gomti Nagar Parking',
    address: { line1: 'Vibhuti Khand', city: 'Lucknow', state: 'Uttar Pradesh', postalCode: '226010' },
    coordinates: [81.0193, 26.8467],
    hourlyPrice: 34,
    dailyPrice: 235,
    parkingType: 'covered',
    totalSlots: 18,
    amenities: ['CCTV', 'Covered', 'Accessible'],
  },
];

const run = async () => {
  await mongoose.connect(env.mongoUri);

  let owner = await User.findOne({ email: demoOwner.email });
  if (!owner) {
    owner = await User.create(demoOwner);
  } else {
    owner.role = 'owner';
    owner.status = 'active';
    owner.isEmailVerified = true;
    owner.isOwnerVerified = true;
    await owner.save();
  }

  let created = 0;
  let updated = 0;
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
      parking.status = 'approved';
      parking.isAcceptingBookings = true;
      parking.address = location.address;
      parking.location = { type: 'Point', coordinates: location.coordinates };
      parking.parkingType = location.parkingType;
      parking.hourlyPrice = location.hourlyPrice;
      parking.dailyPrice = location.dailyPrice;
      parking.totalSlots = location.totalSlots;
      parking.vehicleTypes = ['Car', 'SUV', 'Bike', 'EV'];
      parking.amenities = location.amenities;
      parking.isOpen24Hours = true;
      await parking.save();
      updated += 1;
    }

    const existingCount = await ParkingSlot.countDocuments({ parking: parking._id });
    if (existingCount < location.totalSlots) {
      const existingNumbers = new Set(
        (await ParkingSlot.find({ parking: parking._id }).select('slotNumber').lean())
          .map((slot) => slot.slotNumber),
      );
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
      if (missingSlots.length) await ParkingSlot.insertMany(missingSlots);
    }
  }

  console.log(`Demo parking seed complete: ${created} created, ${updated} updated.`);
  await mongoose.disconnect();
};

if (require.main === module) {
  run().catch(async (error) => {
    console.error(error.message);
    await mongoose.disconnect();
    process.exit(1);
  });
}

module.exports = { locations };
