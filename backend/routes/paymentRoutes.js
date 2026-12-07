import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { createTicketOrder, getPaymentConfig, verifyTicketOrder } from '../controllers/paymentController.js';
import { requirePassenger } from '../middleware/requirePassenger.js';
import { createPassOrder, verifyPassOrder } from '../controllers/passController.js';

const router = Router();
const paymentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many payment requests. Wait a few minutes and try again.' },
});

router.use(requirePassenger);
router.get('/config', getPaymentConfig);
router.post('/ticket-order', paymentLimiter, createTicketOrder);
router.post('/ticket-order/verify', paymentLimiter, verifyTicketOrder);
router.post('/pass-order', paymentLimiter, createPassOrder);
router.post('/pass-order/verify', paymentLimiter, verifyPassOrder);

export default router;
