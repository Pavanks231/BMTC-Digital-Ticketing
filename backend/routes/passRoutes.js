import { Router } from 'express';
import { getMyPasses, getPassOptions, issuePass, requestSeniorVerification } from '../controllers/passController.js';
import { requirePassenger } from '../middleware/requirePassenger.js';
import { submitConcessionRequest } from '../models/ConcessionRequest.js';
import { normalizeSeniorVerificationRequest } from '../validators/seniorVerificationValidation.js';

const router = Router();

router.get('/options', getPassOptions);
router.get('/', requirePassenger, getMyPasses);
router.post('/issue', requirePassenger, issuePass);
router.post('/senior-verification', requirePassenger, requestSeniorVerification);
router.post('/concession-requests', requirePassenger, async (req, res, next) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { concession, demoReference, dateOfBirth } = body;
  if (!['senior_citizen', 'shakti'].includes(concession)
    || typeof demoReference !== 'string' || !/^DEMO-[A-Za-z0-9-]{6,50}$/.test(demoReference)
    || (concession === 'senior_citizen' && normalizeSeniorVerificationRequest({ dateOfBirth }).errors.length)) {
    return res.status(400).json({ message: 'Enter a synthetic DEMO reference and valid details.' });
  }
  try {
    const outcome = await submitConcessionRequest(req.auth.passengerId, concession, demoReference, dateOfBirth || null);
    return res.status(202).json({ status: outcome.result });
  } catch (error) { return next(error); }
});

export default router;
