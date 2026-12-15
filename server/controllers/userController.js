const User = require('../models/User');
const Parking = require('../models/Parking');
const AppError = require('../utils/AppError');
const { normalizePhone } = require('../utils/format');
const { signAuthToken } = require('../utils/tokens');
const { savePhoto, deletePhoto } = require('../services/storageService');

const updateProfile = async (req, res) => {
  const updates = { ...req.body };
  const unset = {};
  if (updates.phone !== undefined) {
    updates.phone = normalizePhone(updates.phone);
    if (!updates.phone) {
      delete updates.phone;
      unset.phone = 1;
    } else {
    const taken = await User.exists({ phone: updates.phone, _id: { $ne: req.user._id } });
    if (taken) throw new AppError(409, 'Another account already uses this phone number.', 'DUPLICATE_PHONE', { field: 'phone' });
    }
  }
  const update = { $set: updates };
  if (Object.keys(unset).length) update.$unset = unset;
  const user = await User.findByIdAndUpdate(req.user._id, update, { returnDocument: 'after', runValidators: true });
  res.json({ success: true, user: user.toSafeJSON(), message: 'Profile updated.' });
};

const updateProfilePhoto = async (req, res) => {
  if (!req.file) throw new AppError(400, 'Choose a profile photo to upload.');
  const user = await User.findById(req.user._id);
  const previousPhoto = user.avatar;
  user.avatar = await savePhoto(req.file, 'avatars');
  await user.save();
  if (previousPhoto?.publicId) await deletePhoto(previousPhoto);
  res.json({ success: true, user: user.toSafeJSON(), message: 'Profile photo updated.' });
};

const removeProfilePhoto = async (req, res) => {
  const user = await User.findById(req.user._id);
  const previousPhoto = user.avatar;
  user.avatar = null;
  await user.save();
  if (previousPhoto?.publicId) await deletePhoto(previousPhoto);
  res.json({ success: true, user: user.toSafeJSON(), message: 'Profile photo removed.' });
};

const changePassword = async (req, res) => {
  const user = await User.findById(req.user._id).select('+password +tokenVersion');
  if (!(await user.comparePassword(req.body.currentPassword))) {
    throw new AppError(400, 'Your current password is incorrect.', 'INVALID_PASSWORD', { field: 'currentPassword' });
  }
  user.password = req.body.newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  // Other sessions are signed out; this one receives a fresh token.
  res.json({ success: true, token: signAuthToken(user), message: 'Password changed. Other sessions have been signed out.' });
};

const listFavoriteParkings = async (req, res) => {
  const user = await User.findById(req.user._id).select('favoriteParkings').lean();
  res.json({ success: true, favoriteParkingIds: (user?.favoriteParkings || []).map(String) });
};

const addFavoriteParking = async (req, res) => {
  const parking = await Parking.findOne({ _id: req.params.id, status: 'approved' }).select('_id').lean();
  if (!parking) throw new AppError(404, 'Parking location not found.');
  await User.updateOne({ _id: req.user._id }, { $addToSet: { favoriteParkings: parking._id } });
  res.json({ success: true, favorite: true, parkingId: String(parking._id) });
};

const removeFavoriteParking = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $pull: { favoriteParkings: req.params.id } });
  res.json({ success: true, favorite: false, parkingId: req.params.id });
};

module.exports = { updateProfile, updateProfilePhoto, removeProfilePhoto, changePassword, listFavoriteParkings, addFavoriteParking, removeFavoriteParking };
