const multer = require('multer');
const AppError = require('../utils/AppError');

const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);

const imageUpload = (maxFiles) => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: maxFiles },
  fileFilter: (req, file, callback) => {
    if (!allowed.has(file.mimetype)) {
      return callback(new AppError(400, 'Only JPEG, PNG, or WebP images are allowed.'));
    }
    return callback(null, true);
  },
});

const uploadParkingPhotos = imageUpload(6).array('photos', 6);
const uploadProfilePhoto = imageUpload(1).single('photo');

module.exports = { uploadParkingPhotos, uploadProfilePhoto };
