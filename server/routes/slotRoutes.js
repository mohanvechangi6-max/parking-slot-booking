const express = require('express');
const {
  createSlot,
  deleteSlot,
  getAvailableSlots,
  getSlotById,
  getSlotQuote,
  getSlots,
  getSlotStats,
  updateLocationPricing,
  updateSlot,
} = require('../controllers/slotController');
const { getAvailabilityForecast, getDemandHeatmap } = require('../controllers/forecastController');
const { adminOnly, protect } = require('../middleware/auth');

const router = express.Router();

router.route('/')
  .post(protect, adminOnly, createSlot)
  .get(getSlots);

router.get('/available', getAvailableSlots);
router.get('/forecast', getAvailabilityForecast);
router.get('/demand-heatmap', getDemandHeatmap);
router.get('/stats', getSlotStats);
router.put('/pricing', protect, adminOnly, updateLocationPricing);
router.get('/:id/quote', getSlotQuote);

router.route('/:id')
  .get(getSlotById)
  .put(protect, adminOnly, updateSlot)
  .delete(protect, adminOnly, deleteSlot);

module.exports = router;
