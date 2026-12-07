import test from 'node:test';
import assert from 'node:assert/strict';
import { assertOtpDeliveryReady, deliverOtpCode } from '../services/otpDelivery.js';

test('demo mode returns local mobile OTP without sending SMS', async () => {
  const original = process.env.OTP_PROVIDER;
  process.env.OTP_PROVIDER = 'demo';
  try {
    assert.doesNotThrow(() => assertOtpDeliveryReady('mobile'));
    assert.deepEqual(await deliverOtpCode({ code: '123456', destination: '9876543210', channel: 'mobile', purpose: 'login' }), { demoCode: '123456' });
  } finally {
    if (original === undefined) delete process.env.OTP_PROVIDER;
    else process.env.OTP_PROVIDER = original;
  }
});
