import { createHmac, timingSafeEqual } from 'node:crypto';
import { getRazorpayTestConfig } from '../config/payment.js';

export class PaymentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'PaymentError';
    this.status = status;
  }
}

export function requirePaymentConfig() {
  const config = getRazorpayTestConfig();
  if (!config.requested) throw new PaymentError('Online test payments are not enabled for this demo.', 503);
  if (!config.configured) throw new PaymentError('Razorpay test keys are missing. Configure RZP_KEY_ID and RZP_KEY_SECRET in backend/.env.', 503);
  return config;
}

export async function razorpayRequest(config, path, options = {}) {
  let response;
  try {
    response = await fetch(`https://api.razorpay.com/v1${path}`, {
      ...options,
      signal: AbortSignal.timeout(12_000),
      redirect: 'error',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  } catch {
    throw new PaymentError('Could not connect to Razorpay. Check your internet connection and retry.', 502);
  }
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) {
    throw new PaymentError('Razorpay could not complete the test payment request. Check the test keys and try again.', 502);
  }
  return data;
}

export function isValidSignature(config, orderId, paymentId, suppliedSignature) {
  if (!/^[a-f0-9]{64}$/i.test(suppliedSignature)) return false;
  const expected = createHmac('sha256', config.keySecret).update(`${orderId}|${paymentId}`).digest();
  const supplied = Buffer.from(suppliedSignature, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
