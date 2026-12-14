const express = require('express');
const { z } = require('zod');
const parkingController = require('../controllers/parkingController');
const sensorController = require('../controllers/sensorController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { slot, objectId } = require('../validators/schemas');

const router = express.Router();
const slotParams = z.object({ slotId: objectId });

// Hardware sensors authenticate with an API key, not a user session.
router.post('/sensor-reading', validate({ body: slot.sensor }), sensorController.updateOccupancy);

router.patch('/:slotId', protect, authorize('owner', 'admin'), validate({ params: slotParams, body: slot.update }), parkingController.updateSlot);
router.delete('/:slotId', protect, authorize('owner', 'admin'), validate({ params: slotParams }), parkingController.deleteSlot);

module.exports = router;
