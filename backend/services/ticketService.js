import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import { isOnlinePaymentRequired } from '../config/payment.js';
import { insertPassengerTicket } from '../models/Ticket.js';
import { createFareQuote, FareQuoteError } from './fareQuoteService.js';
import {
  consumePassengerBookingScan,
  lockActivePassengerBookingScan,
  lockActivePassengerBookingScanById,
} from '../models/PassengerBookingScan.js';

export async function persistQuotedTicket(connection, { passengerId, quote, paymentStatus }, dependencies = {}) {
  const saveTicket = dependencies.insertPassengerTicket ?? insertPassengerTicket;
  const publicId = randomUUID();
  await saveTicket(connection, {
    passengerId,
    publicId,
    quote,
    paymentStatus: paymentStatus || (quote.fare.total === 0 ? 'not_required' : 'not_integrated'),
  });
  return publicId;
}

export async function issuePassengerTicket(
  { passengerId, registrationNumber, destinationStopSequence, passengerCounts, bookingToken, bookingScanId },
  dependencies = {},
) {
  const databasePool = dependencies.pool ?? pool;
  const buildQuote = dependencies.createFareQuote ?? createFareQuote;
  const lockBookingScan = dependencies.lockActivePassengerBookingScan ?? lockActivePassengerBookingScan;
  const consumeBookingScan = dependencies.consumePassengerBookingScan ?? consumePassengerBookingScan;
  const ownsConnection = !dependencies.connection;
  const connection = dependencies.connection ?? await databasePool.getConnection();
  let transactionStarted = false;
  try {
    if (ownsConnection) {
      await connection.beginTransaction();
      transactionStarted = true;
    }
    const bookingScan = bookingScanId
      ? await lockActivePassengerBookingScanById(
        connection,
        passengerId,
        Number(bookingScanId),
        Boolean(dependencies.allowExpiredBookingScan),
      )
      : await lockBookingScan(connection, passengerId, bookingToken);
    if (!bookingScan) {
      throw new FareQuoteError('This bus QR scan has expired or was already used. Scan the bus QR again before booking.', 409);
    }
    const quote = await buildQuote({
      passengerId,
      registrationNumber,
      destinationStopSequence,
      passengerCounts,
    }, {
      executor: connection,
      lockActiveTrip: true,
    });
    if (quote.ticketRecord.busId !== bookingScan.busId
      || quote.bus.registrationNumber !== bookingScan.registrationNumber
      || quote.ticketRecord.tripId !== bookingScan.tripId
      || quote.ticketRecord.routeDirectionId !== bookingScan.routeDirectionId
      || quote.ticketRecord.boardingStopSequence !== bookingScan.boardingStopSequence) {
      throw new FareQuoteError('The bus, trip, or boarding stop changed after your scan. Scan the bus QR again.', 409);
    }
    if (quote.fare.total > 0 && isOnlinePaymentRequired() && dependencies.paymentStatus !== 'paid') {
      throw new FareQuoteError('Complete the secure test payment before issuing this ticket.', 402);
    }
    if (dependencies.expectedAmountPaise !== undefined
      && Math.round(quote.fare.total * 100) !== dependencies.expectedAmountPaise) {
      throw new FareQuoteError('The fare changed after payment was started. Request a new fare estimate.', 409);
    }
    const publicId = await persistQuotedTicket(connection, {
      passengerId,
      quote,
      paymentStatus: dependencies.paymentStatus,
    }, dependencies);
    const consumed = await consumeBookingScan(
      connection,
      bookingScan.id,
      Boolean(dependencies.allowExpiredBookingScan),
    );
    if (consumed !== 1) {
      throw new FareQuoteError('This bus QR scan was already used. Scan the bus QR again to book another ticket.', 409);
    }
    if (ownsConnection) await connection.commit();
    return publicId;
  } catch (error) {
    if (ownsConnection && transactionStarted) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      throw new FareQuoteError('This verified student pass already has a ticket for this trip.', 409);
    }
    throw error;
  } finally {
    if (ownsConnection) connection.release();
  }
}
