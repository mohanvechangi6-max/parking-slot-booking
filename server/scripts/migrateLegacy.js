/* One-time migration from the previous ParkBay data model.
 *  - role "user" becomes "customer";
 *  - accounts created before email OTP existed are marked as verified;
 *  - the old flat "parkingslots" collection (slots with a free-text location and
 *    no owner) is renamed to "legacy_parkingslots" so no data is lost. Owners
 *    re-create those locations from the Owner dashboard, where they go through
 *    admin verification like every other parking.
 * Usage: npm run migrate
 */
const mongoose = require('mongoose');
const env = require('../config/env');

const run = async () => {
  await mongoose.connect(env.mongoUri);
  const db = mongoose.connection.db;

  const roles = await db.collection('users').updateMany({ role: 'user' }, { $set: { role: 'customer' } });
  const verified = await db.collection('users').updateMany(
    { isEmailVerified: { $exists: false } },
    { $set: { isEmailVerified: true, status: 'active', tokenVersion: 0 } },
  );
  console.log(`Users: ${roles.modifiedCount} role(s) renamed, ${verified.modifiedCount} legacy account(s) marked verified.`);

  const collections = (await db.listCollections().toArray()).map((c) => c.name);
  if (collections.includes('parkingslots')) {
    if (collections.includes('legacy_parkingslots')) {
      console.log('legacy_parkingslots already exists; leaving parkingslots untouched.');
    } else {
      await db.collection('parkingslots').rename('legacy_parkingslots');
      console.log('Renamed old "parkingslots" collection to "legacy_parkingslots".');
    }
  }
  const legacyBookings = await db.collection('bookings').countDocuments({ bookingCode: { $exists: false } });
  if (legacyBookings) {
    await db.collection('bookings').updateMany({ bookingCode: { $exists: false } }, [{ $set: { bookingCode: { $concat: ['LEGACY-', { $toString: '$_id' }] } } }]);
    console.log(`Tagged ${legacyBookings} legacy booking(s) with LEGACY- codes.`);
  }
  await mongoose.disconnect();
  console.log('Migration complete.');
};

run().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exit(1);
});
