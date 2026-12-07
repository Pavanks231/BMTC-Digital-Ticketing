import { Router } from 'express';
import { activateStudentPass, getCurrentStudentPass } from '../controllers/studentPassController.js';
import { requirePassenger } from '../middleware/requirePassenger.js';

const router = Router();

router.get('/current', requirePassenger, getCurrentStudentPass);
router.post('/link', requirePassenger, activateStudentPass);

export default router;
