import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getAdminSession,
  loginAdmin,
  logoutAdmin,
} from '../controllers/adminController.js';
import { addConductor, addRoute, addBus, listBusQrs } from '../controllers/adminCatalogController.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { listPendingConcessionRequests, reviewConcessionRequest } from '../models/ConcessionRequest.js';

const router = Router();
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many admin sign-in attempts. Wait a few minutes and try again.' },
});

router.post('/auth/login', adminLoginLimiter, loginAdmin);
router.post('/auth/logout', logoutAdmin);
router.get('/session', requireAdmin, getAdminSession);

router.post('/conductors', requireAdmin, addConductor);
router.post('/routes', requireAdmin, addRoute);
router.post('/buses', requireAdmin, addBus);
router.get('/bus-qrs', requireAdmin, listBusQrs);
router.get('/concession-requests', requireAdmin, async (_req, res, next) => {
  try { return res.json({ requests: await listPendingConcessionRequests() }); }
  catch (error) { return next(error); }
});
router.post('/concession-requests/:id/review', requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || typeof req.body?.approve !== 'boolean') {
    return res.status(400).json({ message: 'Choose a valid request and review decision.' });
  }
  if (req.body.approve && req.body.evidenceReviewed !== true) {
    return res.status(400).json({ message: 'Confirm the synthetic evidence was reviewed before approval.' });
  }
  try {
    const result = await reviewConcessionRequest(id, req.body.approve);
    if (result === 'not_found') return res.status(409).json({ message: 'This request was already reviewed.' });
    if (result === 'too_young') return res.status(422).json({ message: 'Passenger must be at least 60 years old.' });
    if (result === 'claimed') return res.status(409).json({ message: 'This demo identity is linked to another account.' });
    return res.json({ status: result });
  } catch (error) { return next(error); }
});

export default router;
