const express = require('express');
const controller = require('../controllers/complaintController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { complaint, idParams } = require('../validators/schemas');

const router = express.Router();

router.use(protect);
router.post('/', authorize('customer', 'owner'), validate({ body: complaint.create }), controller.create);
router.get('/mine', validate({ query: complaint.list }), controller.listMine);
router.get('/:id', validate({ params: idParams }), controller.getOne);
router.post('/:id/messages', validate({ params: idParams, body: complaint.message }), controller.addMessage);

module.exports = router;
