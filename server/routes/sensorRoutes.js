const express = require('express');
const { updateOccupancy } = require('../controllers/sensorController');

const router = express.Router();

router.post('/occupancy', updateOccupancy);

module.exports = router;
