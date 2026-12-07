import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLogin,
  normalizeMobileNumber,
  normalizeOtpVerification,
  normalizePassengerLogin,
  normalizeRegistration,
} from '../validators/authValidation.js';

test('registration trims the name and normalizes email', () => {
  const result = normalizeRegistration({
    fullName: '  Demo   Rider  ',
    email: ' RIDER@example.test ',
    password: 'SafePass!123',
  });

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.fullName, 'Demo Rider');
  assert.equal(result.value.email, 'rider@example.test');
});

test('registration rejects a short password and malformed email', () => {
  const result = normalizeRegistration({ fullName: 'Rider', email: 'not-an-email', password: 'short' });
  assert.equal(result.errors.length, 2);
});

test('registration enforces bcrypt UTF-8 input limits', () => {
  const result = normalizeRegistration({ fullName: 'Rider', email: 'rider@example.test', password: 'a'.repeat(73) });
  assert.match(result.errors.join(' '), /72 UTF-8 bytes/);
});

test('login normalizes the email and leaves the password unchanged', () => {
  const result = normalizeLogin({ email: ' USER@example.test ', password: ' case-sensitive ' });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, { email: 'user@example.test', password: ' case-sensitive ' });
});

test('passenger registration normalizes a local Indian mobile number', () => {
  const result = normalizeRegistration({
    fullName: 'Demo Rider',
    email: 'rider@example.test',
    mobileNumber: '98765 43210',
    password: 'SafePass!123',
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.mobileNumber, '+919876543210');
});

test('passenger login accepts email or normalized mobile identifiers', () => {
  assert.deepEqual(normalizePassengerLogin({ identifier: 'Rider@example.test', password: 'secret' }).value, {
    identifierType: 'email', identifierValue: 'rider@example.test', email: 'rider@example.test', mobileNumber: '', password: 'secret',
  });
  assert.equal(normalizePassengerLogin({ identifier: '+91 98765 43210', password: 'secret' }).value.mobileNumber, '+919876543210');
});

test('OTP verification accepts email or mobile identifiers and rejects invalid codes', () => {
  assert.equal(normalizeOtpVerification({ identifier: 'rider@example.test', otp: '123456' }).value.identifierType, 'email');
  assert.equal(normalizeOtpVerification({ identifier: '9876543210', otp: '123456' }).value.identifierType, 'mobile');
  assert.ok(normalizeMobileNumber('12345').errors.length);
  assert.ok(normalizeOtpVerification({ mobileNumber: '9876543210', otp: '123' }).errors.some((error) => /6-digit/.test(error)));
});
