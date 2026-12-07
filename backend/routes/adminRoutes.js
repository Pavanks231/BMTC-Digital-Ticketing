import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getAdminSession,
  loginAdmin,
  logoutAdmin,
} from '../controllers/adminController.js';
import { addConductor, addRoute, addBus, listBusQrs } from '../controllers/adminCatalogController.js';
import { requireAdmin } from '../middleware/requireAdmin.js';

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

export default router;
