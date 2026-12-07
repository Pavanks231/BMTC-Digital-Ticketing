import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getCurrentPassenger,
  confirmPassengerPasswordReset,
  loginPassenger,
  loginPassengerWithOtp,
  logoutPassenger,
  requestPassengerOtp,
  requestPassengerPasswordReset,
  requestRegistrationOtp,
  registerPassenger,
  verifyRegistrationOtp,
} from '../controllers/authController.js';
import { requirePassenger } from '../middleware/requirePassenger.js';

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});
const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many code requests. Wait 10 minutes and try again.' },
});
const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many code attempts. Wait 10 minutes and try again.' },
});

router.post('/register', authLimiter, registerPassenger);
router.post('/login', authLimiter, loginPassenger);
router.post('/otp/request', otpRequestLimiter, requestPassengerOtp);
router.post('/otp/verify', otpVerifyLimiter, loginPassengerWithOtp);
router.post('/otp/registration/request', otpRequestLimiter, requestRegistrationOtp);
router.post('/otp/registration/verify', otpVerifyLimiter, verifyRegistrationOtp);
router.post('/password-reset/request', otpRequestLimiter, requestPassengerPasswordReset);
router.post('/password-reset/confirm', otpVerifyLimiter, confirmPassengerPasswordReset);
router.post('/logout', logoutPassenger);
router.get('/me', requirePassenger, getCurrentPassenger);

export default router;
