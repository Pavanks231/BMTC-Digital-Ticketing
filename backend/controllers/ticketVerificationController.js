import { listConductorTicketVerifications } from '../models/TicketVerification.js';
import { verifyTicketForConductor } from '../services/ticketVerificationService.js';
import { normalizeTicketVerification } from '../validators/ticketVerificationValidation.js';
import { normalizeCommuterPassVerification } from '../validators/commuterPassVerificationValidation.js';
import { listConductorCommuterPassVerifications } from '../models/CommuterPassVerification.js';
import { verifyCommuterPassForConductor } from '../services/commuterPassVerificationService.js';
import { listConductorStudentPassVerifications } from '../models/StudentPassVerification.js';
import { verifyStudentPassForConductor } from '../services/studentPassVerificationService.js';
import { normalizeStudentPassVerification } from '../validators/studentPassVerificationValidation.js';

export async function verifyConductorTicket(req, res, next) {
  const { value, errors } = normalizeTicketVerification(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });

  try {
    const verification = await verifyTicketForConductor(req.auth.conductorId, value.publicId);
    return res.json({ verification });
  } catch (error) {
    return next(error);
  }
}

export async function getConductorTicketVerificationHistory(req, res, next) {
  try {
    const verifications = await listConductorTicketVerifications(req.auth.conductorId);
    return res.json({ verifications });
  } catch (error) {
    return next(error);
  }
}

export async function verifyConductorCommuterPass(req, res, next) {
  const { value, errors } = normalizeCommuterPassVerification(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const verification = await verifyCommuterPassForConductor(req.auth.conductorId, value.publicId);
    return res.json({ verification });
  } catch (error) {
    return next(error);
  }
}

export async function getConductorCommuterPassVerificationHistory(req, res, next) {
  try {
    const verifications = await listConductorCommuterPassVerifications(req.auth.conductorId);
    return res.json({ verifications });
  } catch (error) {
    return next(error);
  }
}

export async function verifyConductorStudentPass(req, res, next) {
  const { value, errors } = normalizeStudentPassVerification(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const verification = await verifyStudentPassForConductor(req.auth.conductorId, value.publicId);
    return res.json({ verification });
  } catch (error) {
    return next(error);
  }
}

export async function getConductorStudentPassVerificationHistory(req, res, next) {
  try {
    const verifications = await listConductorStudentPassVerifications(req.auth.conductorId);
    return res.json({ verifications });
  } catch (error) {
    return next(error);
  }
}
