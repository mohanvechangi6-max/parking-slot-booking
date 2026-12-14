const express = require('express');
const controller = require('../controllers/paymentController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { payment, idParams } = require('../validators/schemas');

const router = express.Router();

// Note: POST /api/payments/webhook is mounted in app.js with a raw body parser.
router.use(protect);
router.post('/verify', authorize('customer'), validate({ body: payment.verify }), controller.verifyPayment);
router.post('/failure', authorize('customer'), validate({ body: payment.failure }), controller.reportFailure);
router.get('/mine', validate({ query: payment.list }), controller.listMyPayments);
router.get('/:id/receipt', validate({ params: idParams }), controller.getReceipt);

module.exports = router;
