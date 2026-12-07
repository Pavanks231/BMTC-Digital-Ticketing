import { Router } from 'express';
import { getTripChoices, startTrip, endTrip } from '../controllers/conductorTripController.js';
import rateLimit from 'express-rate-limit';
import {
  getConductorDashboard,
  loginConductor,
  logoutConductor,
  updateCurrentStop,
} from '../controllers/conductorController.js';
import { requireConductor } from '../middleware/requireConductor.js';
import { createAssistedStudentTicket } from '../controllers/ticketController.js';
import {
  getConductorTicketVerificationHistory,
  verifyConductorTicket,
  getConductorCommuterPassVerificationHistory,
  verifyConductorCommuterPass,
  getConductorStudentPassVerificationHistory,
  verifyConductorStudentPass,
} from '../controllers/ticketVerificationController.js';

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

router.post('/auth/login', authLimiter, loginConductor);
router.post('/auth/logout', logoutConductor);
router.get('/dashboard', requireConductor, getConductorDashboard);
router.get('/trip-options', requireConductor, getTripChoices);
router.post('/trips', requireConductor, startTrip);
router.post('/trips/:tripId/end', requireConductor, endTrip);
router.patch('/trips/current-stop', requireConductor, updateCurrentStop);
router.post('/tickets/verify', requireConductor, verifyConductorTicket);
router.get('/tickets/verification-history', requireConductor, getConductorTicketVerificationHistory);
router.post('/passes/verify', requireConductor, verifyConductorCommuterPass);
router.get('/passes/verification-history', requireConductor, getConductorCommuterPassVerificationHistory);
router.post('/student-passes/verify', requireConductor, verifyConductorStudentPass);
router.get('/student-passes/verification-history', requireConductor, getConductorStudentPassVerificationHistory);
router.post('/tickets/assisted', requireConductor, createAssistedStudentTicket);

export default router;
