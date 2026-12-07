import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import { PaymentError as TicketPaymentError, isValidSignature, razorpayRequest, requirePaymentConfig } from './razorpay.js';
export { PaymentError as TicketPaymentError } from './razorpay.js';
import {
  findPaymentOrderByBookingScan,
  findPaymentOrderForPassenger,
  insertPaymentOrder,
  markPaymentOrderPaid,
} from '../models/PaymentOrder.js';
import {
  lockActivePassengerBookingScan,
} from '../models/PassengerBookingScan.js';
import { createFareQuote, FareQuoteError } from './fareQuoteService.js';
import { issuePassengerTicket } from './ticketService.js';

function countsMatch(left, right) {
  const normalize = (counts) => [...counts]
    .map(({ category, count }) => `${category}:${count}`)
    .sort()
    .join('|');
  return normalize(left) === normalize(right);
}

function validateScanMatch(scan, quote) {
  if (quote.ticketRecord.busId !== scan.busId
    || quote.bus.registrationNumber !== scan.registrationNumber
    || quote.ticketRecord.tripId !== scan.tripId
    || quote.ticketRecord.routeDirectionId !== scan.routeDirectionId
    || quote.ticketRecord.boardingStopSequence !== scan.boardingStopSequence) {
    throw new FareQuoteError('The bus, trip, or boarding stop changed after your scan. Scan the bus QR again.', 409);
  }
}

export async function createTicketPaymentOrder({ passengerId, request }) {
  const config = requirePaymentConfig();
  const connection = await pool.getConnection();
  let started = false;
  try {
    await connection.beginTransaction();
    started = true;
    const scan = await lockActivePassengerBookingScan(connection, passengerId, request.bookingToken);
    if (!scan) throw new FareQuoteError('This bus QR scan has expired or was already used. Scan the bus QR again.', 409);
    const quote = await createFareQuote({
      passengerId,
      registrationNumber: request.registrationNumber,
      destinationStopSequence: request.destinationStopSequence,
      passengerCounts: request.passengerCounts,
    }, { executor: connection, lockActiveTrip: true });
    validateScanMatch(scan, quote);
    const amountPaise = Math.round(quote.fare.total * 100);
    if (amountPaise < 1) throw new TicketPaymentError('This booking has no fare to pay. Issue the pass-covered ticket directly.', 422);

    const existing = await findPaymentOrderByBookingScan(connection, passengerId, scan.id, true);
    if (existing) {
      const matches = existing.destinationStopSequence === request.destinationStopSequence
        && existing.registrationNumber === request.registrationNumber
        && countsMatch(existing.passengerCounts, request.passengerCounts)
        && existing.amountPaise === amountPaise;
      if (!matches) throw new TicketPaymentError('A payment order already exists for this bus QR scan. Scan the bus QR again to change the booking.', 409);
      if (existing.status === 'created') {
        await connection.commit();
        started = false;
        return { orderId: existing.orderId, amount: existing.amountPaise, currency: existing.currency, keyId: config.keyId };
      }
      throw new TicketPaymentError('This bus QR scan already has a completed payment. Refresh your ticket history.', 409);
    }

    const providerOrder = await razorpayRequest(config, '/orders', {
      method: 'POST',
      body: JSON.stringify({
        amount: amountPaise,
        currency: quote.fare.currency,
        receipt: `BMTC-${randomUUID().replaceAll('-', '').slice(0, 28)}`,
      }),
    });
    if (providerOrder.amount !== amountPaise || providerOrder.currency !== quote.fare.currency || !providerOrder.id) {
      throw new TicketPaymentError('Razorpay returned an unexpected order. No ticket was issued.', 502);
    }
    await insertPaymentOrder(connection, {
      passengerId,
      bookingScanId: scan.id,
      orderId: providerOrder.id,
      destinationStopSequence: request.destinationStopSequence,
      registrationNumber: request.registrationNumber,
      passengerCounts: request.passengerCounts,
      amountPaise,
      currency: quote.fare.currency,
    });
    await connection.commit();
    started = false;
    return { orderId: providerOrder.id, amount: amountPaise, currency: quote.fare.currency, keyId: config.keyId };
  } catch (error) {
    if (started) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      throw new TicketPaymentError('A payment order already exists for this bus QR scan. Continue with that booking or scan the bus QR again.', 409);
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function verifyTicketPayment({ passengerId, orderId, paymentId, signature }) {
  const config = requirePaymentConfig();
  const savedOrder = await findPaymentOrderForPassenger(pool, passengerId, orderId);
  if (!savedOrder) throw new TicketPaymentError('Payment order not found for this passenger.', 404);
  if (savedOrder.status === 'paid') return { publicId: savedOrder.ticketPublicId, alreadyPaid: true };
  if (savedOrder.status !== 'created') throw new TicketPaymentError('This payment order is no longer payable.', 409);
  if (!isValidSignature(config, savedOrder.orderId, paymentId, signature)) {
    throw new TicketPaymentError('Payment signature could not be verified.', 400);
  }

  const payment = await razorpayRequest(config, `/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' });
  if (payment.order_id !== savedOrder.orderId
    || payment.amount !== savedOrder.amountPaise
    || payment.currency !== savedOrder.currency
    || payment.status !== 'captured') {
    throw new TicketPaymentError('The payment is not captured for this exact ticket order. No ticket was issued.', 409);
  }

  const connection = await pool.getConnection();
  let started = false;
  try {
    await connection.beginTransaction();
    started = true;
    const currentOrder = await findPaymentOrderForPassenger(connection, passengerId, orderId, true);
    if (!currentOrder) throw new TicketPaymentError('Payment order not found for this passenger.', 404);
    if (currentOrder.status === 'paid') {
      await connection.commit();
      started = false;
      return { publicId: currentOrder.ticketPublicId, alreadyPaid: true };
    }
    if (currentOrder.status !== 'created') throw new TicketPaymentError('This payment order is no longer payable.', 409);

    const publicId = await issuePassengerTicket({
      passengerId,
      bookingScanId: currentOrder.bookingScanId,
      registrationNumber: currentOrder.registrationNumber,
      destinationStopSequence: currentOrder.destinationStopSequence,
      passengerCounts: currentOrder.passengerCounts,
    }, {
      connection,
      paymentStatus: 'paid',
      expectedAmountPaise: currentOrder.amountPaise,
      allowExpiredBookingScan: true,
    });
    const updated = await markPaymentOrderPaid(connection, {
      passengerId,
      orderId: currentOrder.orderId,
      paymentId,
      ticketPublicId: publicId,
    });
    if (!updated) throw new TicketPaymentError('Payment was verified but the order could not be finalized. Refresh ticket history before retrying.', 409);
    await connection.commit();
    started = false;
    return { publicId, alreadyPaid: false };
  } catch (error) {
    if (started) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
