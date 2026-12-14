const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { v2: cloudinary } = require('cloudinary');
const env = require('../config/env');

// UPLOADS_DIR lets tests (or a deployment with a mounted volume) store photos elsewhere.
const uploadsRoot = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads'));
const useCloudinary = () => Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);

if (useCloudinary()) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

const extensionFor = (mimetype) => ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[mimetype] || '.img');

// Stores an uploaded image in Cloudinary when configured, otherwise on the
// server's local disk (served from /uploads). Returns a photo sub-document.
const savePhoto = async (file, folder = 'parkings') => {
  if (useCloudinary()) {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `parkbay/${folder}`, resource_type: 'image', transformation: [{ width: 1600, crop: 'limit', quality: 'auto' }] },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded)),
      );
      stream.end(file.buffer);
    });
    return { url: result.secure_url, publicId: result.public_id, storage: 'cloudinary' };
  }

  const directory = path.join(uploadsRoot, folder);
  await fs.mkdir(directory, { recursive: true });
  const fileName = `${crypto.randomBytes(16).toString('hex')}${extensionFor(file.mimetype)}`;
  await fs.writeFile(path.join(directory, fileName), file.buffer);
  return { url: `${env.publicServerUrl}/uploads/${folder}/${fileName}`, publicId: `${folder}/${fileName}`, storage: 'local' };
};

const deletePhoto = async (photo) => {
  try {
    if (photo.storage === 'cloudinary' && useCloudinary()) {
      await cloudinary.uploader.destroy(photo.publicId);
    } else if (photo.storage === 'local' && photo.publicId) {
      const target = path.resolve(uploadsRoot, photo.publicId);
      if (target.startsWith(uploadsRoot)) await fs.rm(target, { force: true });
    }
  } catch (error) {
    console.error('Unable to delete stored photo:', error.message);
  }
};

module.exports = { savePhoto, deletePhoto, uploadsRoot, useCloudinary };
