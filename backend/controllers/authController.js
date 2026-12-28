import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomInt } from 'node:crypto';
import { sessionCookieOptions } from '../config/sessionCookie.js';
import { assertOtpDeliveryReady, deliverOtpCode, OtpDeliveryError } from '../services/otpDelivery.js';
import {
  consumePassengerLoginOtp,
  completePassengerPasswordReset,
  createPassengerLoginOtp,
  createPassenger,
  findPassengerByEmail,
  findPassengerByMobile,
  findLatestPassengerLoginOtp,
  incrementPassengerLoginOtpAttempts,
  findPublicPassengerById,
} from '../models/Passenger.js';
import {
  normalizeOtpRequest,
  normalizeOtpVerification,
  normalizePasswordReset,
  normalizePassengerLogin,
  normalizeRegistrationOtpRequest,
  normalizeRegistrationOtpVerification,
  normalizeRegistration,
} from '../validators/authValidation.js';

const COOKIE_NAME = 'bmtc_session';
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
async function createAndDeliverOtp({ identifierType, identifierValue, purpose = 'login' }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const codeHash = await bcrypt.hash(code, 10);
  await createPassengerLoginOtp({
    identifierType,
    identifierValue,
    codeHash,
    purpose,
  });
  const delivery = await deliverOtpCode({
    code,
    destination: identifierValue,
    channel: identifierType,
    purpose,
  });
  return delivery;
}

function handleOtpDeliveryError(error, res) {
  if (!(error instanceof OtpDeliveryError)) return false;
  res.status(error.status).json({ message: error.message });
  return true;
}

function isValidContactVerificationToken(token, identifierType, identifierValue) {
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    return claims.purpose === 'passenger_contact_verification'
      && claims.identifierType === identifierType
      && claims.identifierValue === identifierValue;
  } catch {
    return false;
  }
}

function setSessionCookie(res, passengerId) {
  const token = jwt.sign(
    { role: 'passenger' },
    process.env.JWT_SECRET,
    { subject: String(passengerId), expiresIn: process.env.JWT_EXPIRES_IN || '12h' },
  );

  res.cookie(COOKIE_NAME, token, sessionCookieOptions('/api', SESSION_MAX_AGE_MS));
}

export async function registerPassenger(req, res, next) {
  const { value, errors } = normalizeRegistration(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  if (value.password !== value.confirmPassword) {
    return res.status(400).json({ message: 'Passwords do not match.' });
  }
  if (!isValidContactVerificationToken(value.emailVerificationToken, 'email', value.email)) {
    return res.status(400).json({ message: 'Verify this email address with its one-time code before creating the account.' });
  }

  try {
    const passwordHash = await bcrypt.hash(value.password, 12);
    const passengerId = await createPassenger({
      fullName: value.fullName,
      email: value.email,
      mobileNumber: value.mobileNumber,
      passwordHash,
    });
    const passenger = await findPublicPassengerById(passengerId);

    setSessionCookie(res, passengerId);
    return res.status(201).json({ passenger });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'An account with this email or mobile number already exists.' });
    }
    return next(error);
  }
}

export async function loginPassenger(req, res, next) {
  const { value, errors } = normalizePassengerLogin(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });

  try {
    const passenger = value.email
      ? await findPassengerByEmail(value.email)
      : await findPassengerByMobile(value.mobileNumber);
    const passwordMatches = passenger
      ? await bcrypt.compare(value.password, passenger.password_hash)
      : false;

    if (!passenger || !passenger.is_active || !passwordMatches) {
      return res.status(401).json({ message: 'Email or mobile number and password are incorrect.' });
    }

    const publicPassenger = await findPublicPassengerById(passenger.passenger_id);
    setSessionCookie(res, passenger.passenger_id);
    return res.json({ passenger: publicPassenger });
  } catch (error) {
    return next(error);
  }
}

export async function requestPassengerOtp(req, res, next) {
  const { value, errors } = normalizeOtpRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  if (value.identifierType !== 'email') return res.status(400).json({ message: 'Use your verified email address to receive a code.' });
  try {
    const passenger = value.identifierType === 'email'
      ? await findPassengerByEmail(value.identifierValue)
      : await findPassengerByMobile(value.identifierValue);
    if (!passenger?.is_active) {
      return res.status(404).json({
        message: 'No passenger account was found for that email or mobile number. Sign up first, then sign in.',
      });
    }

    assertOtpDeliveryReady(value.identifierType);
    const delivery = await createAndDeliverOtp({
      identifierType: value.identifierType,
      identifierValue: value.identifierValue,
    });
    const response = { message: 'Sign-in code sent.' };
    if (delivery.demoCode) response.demoCode = delivery.demoCode;
    return res.status(202).json(response);
  } catch (error) {
    if (handleOtpDeliveryError(error, res)) return;
    return next(error);
  }
}

export async function loginPassengerWithOtp(req, res, next) {
  const { value, errors } = normalizeOtpVerification(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  if (value.identifierType !== 'email') return res.status(400).json({ message: 'Use your verified email address to receive a code.' });
  try {
    const passenger = value.identifierType === 'email'
      ? await findPassengerByEmail(value.identifierValue)
      : await findPassengerByMobile(value.identifierValue);
    const activeOtp = passenger?.is_active
      ? await findLatestPassengerLoginOtp({ identifierType: value.identifierType, identifierValue: value.identifierValue })
      : null;
    if (!activeOtp) return res.status(401).json({ message: 'The sign-in code is invalid or expired. Request a new code.' });

    const codeMatches = await bcrypt.compare(value.otp, activeOtp.code_hash);
    if (!codeMatches) {
      await incrementPassengerLoginOtpAttempts(activeOtp.otp_id);
      return res.status(401).json({ message: 'The sign-in code is invalid or expired. Request a new code.' });
    }
    const consumed = await consumePassengerLoginOtp(activeOtp.otp_id);
    if (!consumed) return res.status(401).json({ message: 'The sign-in code is invalid or expired. Request a new code.' });

    setSessionCookie(res, passenger.passenger_id);
    const publicPassenger = await findPublicPassengerById(passenger.passenger_id);
    return res.json({ passenger: publicPassenger });
  } catch (error) {
    return next(error);
  }
}

export async function requestRegistrationOtp(req, res, next) {
  if (req.body?.website) return res.status(400).json({ message: 'Invalid registration request.' });
  const { value, errors } = normalizeRegistrationOtpRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    assertOtpDeliveryReady(value.identifierType);
    const existingPassenger = value.identifierType === 'email'
      ? await findPassengerByEmail(value.identifierValue)
      : await findPassengerByMobile(value.identifierValue);
    const response = { message: 'If this contact is available, a code will be sent or shown in demo mode.' };
    if (!existingPassenger) {
      const delivery = await createAndDeliverOtp({
        identifierType: value.identifierType,
        identifierValue: value.identifierValue,
        purpose: value.purpose,
      });
      if (delivery.demoCode) response.demoCode = delivery.demoCode;
    }
    return res.status(202).json(response);
  } catch (error) {
    if (handleOtpDeliveryError(error, res)) return;
    return next(error);
  }
}

export async function verifyRegistrationOtp(req, res, next) {
  const { value, errors } = normalizeRegistrationOtpVerification(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const activeOtp = await findLatestPassengerLoginOtp({
      identifierType: value.identifierType,
      identifierValue: value.identifierValue,
      purpose: value.purpose,
    });
    if (!activeOtp) return res.status(401).json({ message: 'The verification code is invalid or expired. Request a new code.' });

    const codeMatches = await bcrypt.compare(value.otp, activeOtp.code_hash);
    if (!codeMatches) {
      await incrementPassengerLoginOtpAttempts(activeOtp.otp_id);
      return res.status(401).json({ message: 'The verification code is invalid or expired. Request a new code.' });
    }
    const consumed = await consumePassengerLoginOtp(activeOtp.otp_id);
    if (!consumed) return res.status(401).json({ message: 'The verification code is invalid or expired. Request a new code.' });

    const verificationToken = jwt.sign(
      {
        purpose: 'passenger_contact_verification',
        identifierType: value.identifierType,
        identifierValue: value.identifierValue,
      },
      process.env.JWT_SECRET,
      { expiresIn: '15m' },
    );
    return res.json({ verified: true, verificationToken });
  } catch (error) {
    return next(error);
  }
}

export async function requestPassengerPasswordReset(req, res, next) {
  const { value, errors } = normalizeOtpRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  if (value.identifierType !== 'email') return res.status(400).json({ message: 'Use your verified email address to receive a code.' });
  try {
    assertOtpDeliveryReady(value.identifierType);
    const passenger = value.identifierType === 'email'
      ? await findPassengerByEmail(value.identifierValue)
      : await findPassengerByMobile(value.identifierValue);
    const response = { message: 'If an active passenger account uses that contact, a reset code will be sent or shown in demo mode.' };
    if (passenger?.is_active) {
      const delivery = await createAndDeliverOtp({
        identifierType: value.identifierType,
        identifierValue: value.identifierValue,
        purpose: 'password_reset',
      });
      if (delivery.demoCode) response.demoCode = delivery.demoCode;
    }
    return res.status(202).json(response);
  } catch (error) {
    if (handleOtpDeliveryError(error, res)) return;
    return next(error);
  }
}

export async function confirmPassengerPasswordReset(req, res, next) {
  const { value, errors } = normalizePasswordReset(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  if (value.identifierType !== 'email') return res.status(400).json({ message: 'Use your verified email address to receive a code.' });
  try {
    const passenger = value.identifierType === 'email'
      ? await findPassengerByEmail(value.identifierValue)
      : await findPassengerByMobile(value.identifierValue);
    const activeOtp = passenger?.is_active
      ? await findLatestPassengerLoginOtp({
        identifierType: value.identifierType,
        identifierValue: value.identifierValue,
        purpose: 'password_reset',
      })
      : null;
    if (!activeOtp) return res.status(401).json({ message: 'The reset code is invalid or expired. Request a new code.' });

    const codeMatches = await bcrypt.compare(value.otp, activeOtp.code_hash);
    if (!codeMatches) {
      await incrementPassengerLoginOtpAttempts(activeOtp.otp_id);
      return res.status(401).json({ message: 'The reset code is invalid or expired. Request a new code.' });
    }

    const passwordHash = await bcrypt.hash(value.password, 12);
    const updated = await completePassengerPasswordReset({
      otpId: activeOtp.otp_id,
      passengerId: passenger.passenger_id,
      passwordHash,
    });
    if (!updated) return res.status(401).json({ message: 'The reset code is invalid or expired. Request a new code.' });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}

export async function getCurrentPassenger(req, res, next) {
  try {
    const passenger = await findPublicPassengerById(req.auth.passengerId);
    if (!passenger) {
      res.clearCookie(COOKIE_NAME, sessionCookieOptions('/api'));
      return res.status(401).json({ message: 'This account is no longer active.' });
    }
    return res.json({ passenger });
  } catch (error) {
    return next(error);
  }
}

export function logoutPassenger(req, res) {
  res.clearCookie(COOKIE_NAME, sessionCookieOptions('/api'));
  return res.status(204).end();
}
