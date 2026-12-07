import { readPaymentProof } from '../validators/paymentValidation.js';
import { getRazorpayTestConfig } from '../config/payment.js';
import { findPassengerTicket } from '../models/Ticket.js';
import { FareQuoteError } from '../services/fareQuoteService.js';
import { createTicketPaymentOrder, TicketPaymentError, verifyTicketPayment } from '../services/ticketPaymentService.js';
import { normalizeTicketRequest } from '../validators/ticketValidation.js';

export function getPaymentConfig(_req, res) {
  const config = getRazorpayTestConfig();
  return res.json({
    required: config.requested,
    enabled: config.enabled,
    keyId: config.enabled ? config.keyId : null,
    message: config.requested && !config.enabled
      ? 'Razorpay test keys must be configured in backend/.env before checkout is available.'
      : null,
  });
}

export async function createTicketOrder(req, res, next) {
  const { value, errors } = normalizeTicketRequest(req.body);
  if (errors.length) return res.status(400).json({ message: errors[0], errors });
  try {
    const order = await createTicketPaymentOrder({ passengerId: req.auth.passengerId, request: value });
    return res.status(201).json({ order });
  } catch (error) {
    if (error instanceof FareQuoteError || error instanceof TicketPaymentError) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
}

export async function verifyTicketOrder(req, res, next) {
  const proof = readPaymentProof(req.body);
  if (!proof) return res.status(400).json({ message: 'Payment verification details are invalid.' });
  try {
    const result = await verifyTicketPayment({
      passengerId: req.auth.passengerId,
      ...proof,
    });
    const ticket = await findPassengerTicket(req.auth.passengerId, result.publicId);
    if (!ticket) return res.status(500).json({ message: 'The paid ticket could not be loaded. Refresh your ticket history.' });
    return res.json({ message: 'Payment verified and ticket issued.', ticket });
  } catch (error) {
    if (error instanceof FareQuoteError || error instanceof TicketPaymentError) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
}
