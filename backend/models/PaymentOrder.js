import { pool } from '../config/database.js';

function decodePassengerCounts(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

function serialize(row) {
  if (!row) return null;
  return {
    id: Number(row.payment_order_id),
    passengerId: Number(row.passenger_id),
    bookingScanId: Number(row.booking_scan_id),
    orderId: row.provider_order_id,
    paymentId: row.provider_payment_id,
    destinationStopSequence: Number(row.destination_stop_sequence),
    registrationNumber: row.registration_number,
    passengerCounts: decodePassengerCounts(row.passenger_counts),
    amountPaise: Number(row.amount_paise),
    currency: row.currency,
    status: row.status,
    ticketPublicId: row.ticket_public_id,
  };
}

export async function findPaymentOrderByBookingScan(executor, passengerId, bookingScanId, lock = false) {
  const lockSql = lock ? ' FOR UPDATE' : '';
  const [rows] = await executor.execute(
    `SELECT * FROM payment_orders
      WHERE passenger_id = ? AND booking_scan_id = ? LIMIT 1${lockSql}`,
    [passengerId, bookingScanId],
  );
  return serialize(rows[0]);
}

export async function insertPaymentOrder(executor, order) {
  const [result] = await executor.execute(
    `INSERT INTO payment_orders
       (passenger_id, booking_scan_id, provider_order_id, destination_stop_sequence,
        registration_number, passenger_counts, amount_paise, currency, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created')`,
    [order.passengerId, order.bookingScanId, order.orderId, order.destinationStopSequence,
      order.registrationNumber, JSON.stringify(order.passengerCounts), order.amountPaise, order.currency],
  );
  return Number(result.insertId);
}

export async function findPaymentOrderForPassenger(executor = pool, passengerId, orderId, lock = false) {
  const lockSql = lock ? ' FOR UPDATE' : '';
  const [rows] = await executor.execute(
    `SELECT * FROM payment_orders
      WHERE passenger_id = ? AND provider_order_id = ? LIMIT 1${lockSql}`,
    [passengerId, orderId],
  );
  return serialize(rows[0]);
}

export async function markPaymentOrderPaid(executor, { passengerId, orderId, paymentId, ticketPublicId }) {
  const [result] = await executor.execute(
    `UPDATE payment_orders
        SET provider_payment_id = ?, ticket_public_id = ?, status = 'paid', paid_at = UTC_TIMESTAMP()
      WHERE passenger_id = ? AND provider_order_id = ? AND status = 'created'`,
    [paymentId, ticketPublicId, passengerId, orderId],
  );
  return result.affectedRows === 1;
}
