const express = require('express');
const controller = require('../controllers/parkingController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');
const { uploadParkingPhotos } = require('../middleware/upload');
const validate = require('../middleware/validate');
const { parking, slot, idParams } = require('../validators/schemas');

const router = express.Router();
const manager = [protect, authorize('owner', 'admin')];

router.get('/filters', controller.getSearchFilters);
router.get('/', optionalAuth, validate({ query: parking.search }), controller.searchParkings);
router.get('/mine', ...manager, controller.listOwnerParkings);
router.post('/', ...manager, validate({ body: parking.create }), controller.createParking);

router.get('/:id', optionalAuth, validate({ params: idParams }), controller.getParking);
router.put('/:id', ...manager, validate({ params: idParams, body: parking.update }), controller.updateParking);
router.delete('/:id', ...manager, validate({ params: idParams }), controller.archiveParking);

router.get('/:id/quote', validate({ params: idParams, query: parking.quote }), controller.getQuote);
router.get('/:id/timeslots', validate({ params: idParams, query: parking.timeslots }), controller.getTimeSlots);
router.get('/:id/reviews', validate({ params: idParams }), controller.getReviews);
router.post('/:id/reviews', protect, authorize('customer'), validate({ params: idParams, body: parking.review }), controller.createReview);

router.post('/:id/photos', ...manager, validate({ params: idParams }), uploadParkingPhotos, controller.uploadPhotos);
router.delete('/:id/photos/:photoId', ...manager, validate({ params: parking.photoParams }), controller.deleteParkingPhoto);

router.get('/:id/slots', ...manager, validate({ params: idParams }), controller.listSlots);
router.post('/:id/slots', ...manager, validate({ params: idParams, body: slot.add }), controller.addSlots);

module.exports = router;
