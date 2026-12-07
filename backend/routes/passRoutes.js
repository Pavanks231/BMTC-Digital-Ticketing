import { Router } from 'express';
import { getMyPasses, getPassOptions, issuePass, requestSeniorVerification } from '../controllers/passController.js';
import { requirePassenger } from '../middleware/requirePassenger.js';

const router = Router();

router.get('/options', getPassOptions);
router.get('/', requirePassenger, getMyPasses);
router.post('/issue', requirePassenger, issuePass);
router.post('/senior-verification', requirePassenger, requestSeniorVerification);

export default router;
