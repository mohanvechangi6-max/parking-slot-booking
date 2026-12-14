const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    parking: { type: mongoose.Schema.Types.ObjectId, ref: 'Parking', required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  { timestamps: true },
);

reviewSchema.index({ parking: 1, createdAt: -1 });

reviewSchema.statics.recalculate = async function recalculate(parkingId) {
  const [result] = await this.aggregate([
    { $match: { parking: new mongoose.Types.ObjectId(String(parkingId)) } },
    { $group: { _id: '$parking', average: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  await mongoose.model('Parking').updateOne(
    { _id: parkingId },
    {
      $set: {
        ratingAverage: result ? Math.round(result.average * 10) / 10 : 0,
        ratingCount: result ? result.count : 0,
      },
    },
  );
};

module.exports = mongoose.models.Review || mongoose.model('Review', reviewSchema);
