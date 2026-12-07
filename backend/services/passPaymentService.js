import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import { checkPassEligibility, findIssuedPass, insertCommuterPass, withPassTransaction } from '../models/CommuterPass.js';
import { PaymentError, isValidSignature, razorpayRequest, requirePaymentConfig } from './razorpay.js';

async function passengerOrder(db, passengerId, orderId, lock = false) {
  const [rows] = await db.execute(
    `SELECT * FROM pass_payment_orders WHERE passenger_id = ? AND provider_order_id = ?${lock ? ' FOR UPDATE' : ''}`,
    [passengerId, orderId],
  );
  if (!rows.length) throw new PaymentError('Pass payment order not found.', 404);
  return rows[0];
}

function validateCapture(order, payment) {
  if (payment.order_id !== order.provider_order_id || payment.amount !== Number(order.amount_paise)
    || payment.currency !== order.currency || payment.status !== 'captured' || payment.amount_refunded > 0
    || !/^pay_[A-Za-z0-9]+$/.test(payment.id)) {
    throw new PaymentError('Payment has not been confirmed for this pass. Check again before paying.', 409);
  }
}

async function finalizePass(passengerId, order, payment) {
  validateCapture(order, payment);
  return withPassTransaction(async (db) => {
    const saved = await passengerOrder(db, passengerId, order.provider_order_id, true);
    if (saved.commuter_pass_id) return findIssuedPass(db, passengerId, saved.commuter_pass_id);
    const option = typeof saved.option_snapshot === 'string' ? JSON.parse(saved.option_snapshot) : saved.option_snapshot;
    await checkPassEligibility(db, passengerId, option);
    const pass = await insertCommuterPass(db, passengerId, option, 'paid');
    await db.execute(
      'UPDATE pass_payment_orders SET provider_payment_id = ?, commuter_pass_id = ? WHERE provider_order_id = ?',
      [payment.id, pass.id, saved.provider_order_id],
    );
    return pass;
  });
}

export async function startPassCheckout(passengerId, option, resumeOrderId) {
  const config = requirePaymentConfig();
  // Serialize checkout creation per passenger so repeated clicks reuse the unpaid order.
  const result = await withPassTransaction(async (db) => {
    await checkPassEligibility(db, passengerId, option);
    if (resumeOrderId) {
      const saved = await passengerOrder(db, passengerId, resumeOrderId);
      if (saved.option_code !== option.code) throw new PaymentError('This order belongs to another pass.', 409);
      return { saved };
    }
    const [pending] = await db.execute(
      'SELECT * FROM pass_payment_orders WHERE passenger_id = ? AND option_code = ? AND commuter_pass_id IS NULL LIMIT 1',
      [passengerId, option.code],
    );
    if (pending.length) return { saved: pending[0] };
    const amount = Math.round(option.price * 100);
    if (!Number.isSafeInteger(amount) || amount < 1) throw new PaymentError('Invalid pass price.', 422);
    const created = await razorpayRequest(config, '/orders', {
      method: 'POST',
      body: JSON.stringify({ amount, currency: option.currency, receipt: 'PASS-' + randomUUID().replaceAll('-', '') }),
    });
    if (!/^order_[A-Za-z0-9]+$/.test(created.id) || created.amount !== amount || created.currency !== option.currency) {
      throw new PaymentError('Could not confirm the pass order with Razorpay.', 502);
    }
    await db.execute(
      `INSERT INTO pass_payment_orders (provider_order_id, passenger_id, option_code, option_snapshot, amount_paise, currency)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [created.id, passengerId, option.code, JSON.stringify(option), amount, option.currency],
    );
    return { order: { orderId: created.id, amount, currency: option.currency, keyId: config.keyId } };
  });
  if (result.order) return result;
  const { saved } = result;
  if (saved.commuter_pass_id) return { pass: await findIssuedPass(pool, passengerId, saved.commuter_pass_id) };
  // Recover a checkout that succeeded after the passenger closed or refreshed the page.
  const payments = await razorpayRequest(config, '/orders/' + saved.provider_order_id + '/payments');
  if (!Array.isArray(payments.items)) throw new PaymentError('Could not check this pass payment.', 502);
  const captured = payments.items.find((payment) => payment.status === 'captured');
  if (captured) return { pass: await finalizePass(passengerId, saved, captured) };
  if (payments.items.some((payment) => payment.status === 'authorized')) {
    throw new PaymentError('Payment is awaiting capture. Check again before paying.', 409);
  }
  return { order: { orderId: saved.provider_order_id, amount: Number(saved.amount_paise), currency: saved.currency, keyId: config.keyId } };
}

export async function verifyPassCheckout(passengerId, { orderId, paymentId, signature }) {
  const config = requirePaymentConfig();
  const saved = await passengerOrder(pool, passengerId, orderId);
  if (!isValidSignature(config, saved.provider_order_id, paymentId, signature)) {
    throw new PaymentError('Payment signature could not be verified.', 400);
  }
  if (saved.commuter_pass_id && saved.provider_payment_id === paymentId) {
    return findIssuedPass(pool, passengerId, saved.commuter_pass_id);
  }
  const payment = await razorpayRequest(config, '/payments/' + encodeURIComponent(paymentId));
  if (payment.id !== paymentId) throw new PaymentError('Unexpected payment reference.', 409);
  return finalizePass(passengerId, saved, payment);
}
