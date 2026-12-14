const express = require('express');
const userController = require('../controllers/userController');
const notificationController = require('../controllers/notificationController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploadProfilePhoto } = require('../middleware/upload');
const { user, notification, idParams } = require('../validators/schemas');

const users = express.Router();
users.use(protect);
users.get('/me/favorites', authorize('customer'), userController.listFavoriteParkings);
users.put('/me/favorites/:id', authorize('customer'), validate({ params: idParams }), userController.addFavoriteParking);
users.delete('/me/favorites/:id', authorize('customer'), validate({ params: idParams }), userController.removeFavoriteParking);
users.patch('/me', validate({ body: user.updateProfile }), userController.updateProfile);
users.post('/me/photo', uploadProfilePhoto, userController.updateProfilePhoto);
users.delete('/me/photo', userController.removeProfilePhoto);
users.patch('/me/password', validate({ body: user.changePassword }), userController.changePassword);

const notifications = express.Router();
notifications.use(protect);
notifications.get('/', validate({ query: notification.list }), notificationController.list);
notifications.patch('/read-all', notificationController.markAllRead);
notifications.patch('/:id/read', validate({ params: idParams }), notificationController.markRead);

module.exports = { users, notifications };
