import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { sessionCookieOptions } from '../config/sessionCookie.js';
import {
  adminCredentialVersion,
  getConfiguredAdminCredentials,
  isValidAdminId,
  normalizeAdminId,
} from '../config/adminCredentials.js';
import {
  completeAdminRunningTrip,
  createAdminRunningTrip,
  getAdminTripOptions as loadAdminTripOptions,
  listAdminRunningTrips,
} from '../models/AdminTrips.js';
import { listPendingSeniorApplications, reviewSeniorApplication } from '../models/SeniorVerification.js';
import {
  normalizeAdminTripAssignment,
  normalizeAdminTripId,
} from '../validators/adminTripValidation.js';
import { normalizeSeniorReviewRequest } from '../validators/seniorVerificationValidation.js';

const COOKIE_NAME = 'bmtc_admin_session';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export async function loginAdmin(req, res, next) {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const id = normalizeAdminId(body.id);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isValidAdminId(id) || password.length < 1 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ message: 'Enter the configured admin ID and password.' });
  }

  const credentials = getConfiguredAdminCredentials();
  if (!credentials) {
    return res.status(503).json({ message: 'Admin sign-in is not configured. Set ADMIN_ID and ADMIN_PASSWORD_HASH in backend/.env.' });
  }

  try {
    const passwordMatches = await bcrypt.compare(password, credentials.passwordHash);
    if (id !== credentials.id || !passwordMatches) {
      return res.status(401).json({ message: 'Admin ID or password is incorrect.' });
    }

    const token = jwt.sign(
      { role: 'admin', credentialVersion: adminCredentialVersion(credentials.passwordHash) },
      process.env.JWT_SECRET,
      { subject: credentials.id, expiresIn: '8h' },
    );
    res.cookie(COOKIE_NAME, token, sessionCookieOptions('/api/admin', SESSION_MAX_AGE_MS));
    return res.json({ admin: { id: credentials.id } });
  } catch (error) {
    return next(error);
  }
}

export function getAdminSession(req, res) {
  return res.json({ admin: { id: req.auth.adminId } });
}

export function logoutAdmin(_req, res) {
  res.clearCookie(COOKIE_NAME, sessionCookieOptions('/api/admin'));
  return res.status(204).end();
}

export async function getAdminTripOptions(_req, res, next) {
  try {
    const options = await loadAdminTripOptions();
    return res.json(options);
  } catch (error) {
    return next(error);
  }
}

export async function getAdminRunningTrips(_req, res, next) {
  try {
    const trips = await listAdminRunningTrips();
    return res.json({ trips });
  } catch (error) {
    return next(error);
  }
}

export async function createAdminTrip(req, res, next) {
  const { value, errors } = normalizeAdminTripAssignment(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });

  try {
    const outcome = await createAdminRunningTrip(value);
    if (outcome.result === 'created') {
      return res.status(201).json({ message: 'Trip created and activated.', trip: outcome.trip });
    }

    const responses = {
      bus_not_available: [409, 'The selected bus is unavailable. Refresh the trip assignment form.'],
      conductor_not_available: [409, 'The selected conductor is unavailable. Refresh the trip assignment form.'],
      bus_already_running: [409, 'This bus already has a running trip. Complete it before assigning another.'],
      conductor_already_running: [409, 'This conductor already has a running trip. Complete it before assigning another.'],
      route_not_available: [409, 'The selected route direction is unavailable. Refresh the trip assignment form.'],
      route_has_no_stops: [409, 'The selected route direction has no stops and cannot be started.'],
    };
    const [status, message] = responses[outcome.result] || [409, 'The trip could not be created.'];
    return res.status(status).json({ message, tripCode: outcome.tripCode });
  } catch (error) {
    return next(error);
  }
}

export async function completeAdminTrip(req, res, next) {
  const { value: tripId, errors } = normalizeAdminTripId(req.params.tripId);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });

  try {
    const outcome = await completeAdminRunningTrip(tripId);
    if (outcome.result === 'completed') return res.json({ message: 'Trip marked as completed.' });
    if (outcome.result === 'trip_not_found') return res.status(404).json({ message: 'The trip was not found.' });
    return res.status(409).json({ message: 'Only a running trip can be completed.' });
  } catch (error) {
    return next(error);
  }
}

export async function getSeniorApplications(_req, res, next) {
  try {
    const applications = await listPendingSeniorApplications();
    return res.json({ applications });
  } catch (error) {
    return next(error);
  }
}

export async function reviewSeniorApplicationRequest(req, res, next) {
  const { value, errors } = normalizeSeniorReviewRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const reviewed = await reviewSeniorApplication(value.passengerId, value.status);
    if (!reviewed) return res.status(409).json({ message: 'This application is no longer pending. Refresh the review list.' });
    return res.json({ message: `Senior-citizen application ${value.status}.`, status: value.status });
  } catch (error) {
    return next(error);
  }
}
