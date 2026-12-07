import { readFile } from 'node:fs/promises';
import { issueCommuterPass, listCommuterPasses, PassIssueError } from '../models/CommuterPass.js';
import { submitSeniorVerification } from '../models/SeniorVerification.js';
import { normalizeSeniorVerificationRequest } from '../validators/seniorVerificationValidation.js';
import { isOnlinePaymentRequired } from '../config/payment.js';
import { PaymentError } from '../services/razorpay.js';
import { startPassCheckout, verifyPassCheckout } from '../services/passPaymentService.js';
import { readPaymentProof } from '../validators/paymentValidation.js';

const catalogUrl = new URL('../database/data/ordinary_pass_options.json', import.meta.url);
const passCatalog = JSON.parse(await readFile(catalogUrl, 'utf8'));

export function getPassOptions(_req, res) {
  return res.json({ catalog: passCatalog });
}

export async function getMyPasses(req, res, next) {
  try {
    const passes = await listCommuterPasses(req.auth.passengerId);
    return res.json({ passes });
  } catch (error) {
    return next(error);
  }
}

function passOption(body) {
  const optionCode = typeof body?.optionCode === 'string' ? body.optionCode.trim() : '';
  if (!/^[a-z0-9_]{3,50}$/.test(optionCode)) {
    throw new PassIssueError('Choose a valid pass option.', 400);
  }

  const option = passCatalog.options.find((item) => item.code === optionCode);
  if (!option) throw new PassIssueError('That pass option is not available.', 400);
  if (option.issueable === false) {
    throw new PassIssueError(option.issueBlockMessage || 'Eligibility must be verified before issuing this pass.', 403);
  }
  return { ...option, currency: passCatalog.currency };
}

export async function issuePass(req, res, next) {
  try {
    const option = passOption(req.body);
    if (isOnlinePaymentRequired()) return res.status(402).json({ message: 'Complete checkout before issuing this pass.' });
    const pass = await issueCommuterPass(req.auth.passengerId, option);
    return res.status(201).json({ pass, message: 'Demo pass issued. No payment was taken.' });
  } catch (error) {
    if (error instanceof PassIssueError) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
}

export async function createPassOrder(req, res, next) {
  try {
    const option = passOption(req.body);
    const resume = req.body.resumeOrderId;
    if (resume != null && (typeof resume !== 'string' || !/^order_[A-Za-z0-9]{1,58}$/.test(resume))) {
      return res.status(400).json({ message: 'Invalid pass order reference.' });
    }
    return res.json(await startPassCheckout(req.auth.passengerId, option, resume));
  } catch (error) {
    if (error instanceof PaymentError || error instanceof PassIssueError) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
}

export async function verifyPassOrder(req, res, next) {
  const proof = readPaymentProof(req.body);
  if (!proof) return res.status(400).json({ message: 'Payment verification details are invalid.' });
  try {
    const pass = await verifyPassCheckout(req.auth.passengerId, proof);
    return res.json({ pass });
  } catch (error) {
    if (error instanceof PaymentError || error instanceof PassIssueError) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
}

export async function requestSeniorVerification(req, res, next) {
  const { value, errors } = normalizeSeniorVerificationRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const outcome = await submitSeniorVerification(req.auth.passengerId, value.dateOfBirth);
    if (outcome.result === 'already_verified') {
      return res.status(409).json({ message: 'Your senior-citizen eligibility is already verified.' });
    }
    if (outcome.result !== 'submitted') return res.status(404).json({ message: 'Passenger account not found.' });
    return res.status(202).json({
      message: 'Senior-citizen application submitted for admin review.',
      seniorVerificationStatus: 'pending',
    });
  } catch (error) {
    return next(error);
  }
}
