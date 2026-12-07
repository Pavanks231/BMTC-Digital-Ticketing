import { createHash, randomBytes } from 'node:crypto';

function tokenHash(token) {
  if (typeof token !== 'string' || !token) {
    return null;
  }
  return createHash('sha256').update(token).digest('hex');
}

function serializeBookingScan(row) {
  return row ? {
    busId: Number(row.bus_id),
    registrationNumber: row.registration_number,
    tripId: Number(row.trip_id),
    routeDirectionId: Number(row.route_direction_id),
    boardingStopSequence: Number(row.boarding_stop_sequence),
  } : null;
}

export async function createPassengerBookingScan(executor, passengerId, context) {
  const token = randomBytes(32).toString('base64url');
  await executor.execute(
    `DELETE FROM passenger_booking_scans
      WHERE (expires_at < UTC_TIMESTAMP()
         OR consumed_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY))
        AND NOT EXISTS (
          SELECT 1
            FROM payment_orders payment_order
           WHERE payment_order.booking_scan_id = passenger_booking_scans.booking_scan_id
        )
      LIMIT 1000`,
  );
  await executor.execute(
    `INSERT INTO passenger_booking_scans
       (token_hash, passenger_id, bus_id, trip_id, route_direction_id,
        boarding_stop_sequence, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))`,
    [tokenHash(token), passengerId, context.busId, context.tripId,
      context.routeDirectionId, context.boardingStopSequence],
  );
  return token;
}

export async function findActivePassengerBookingScan(executor, passengerId, token) {
  const hash = tokenHash(token);
  if (!hash) {
    return null;
  }
  const [rows] = await executor.execute(
    `SELECT scan.bus_id, bus.registration_number, scan.trip_id,
            scan.route_direction_id, scan.boarding_stop_sequence
       FROM passenger_booking_scans scan
       JOIN buses bus ON bus.bus_id = scan.bus_id
      WHERE scan.token_hash = ? AND scan.passenger_id = ?
        AND scan.consumed_at IS NULL AND scan.expires_at > UTC_TIMESTAMP()
      LIMIT 1`,
    [hash, passengerId],
  );
  return serializeBookingScan(rows[0]);
}

export async function lockActivePassengerBookingScan(executor, passengerId, token) {
  const hash = tokenHash(token);
  if (!hash) {
    return null;
  }
  const [rows] = await executor.execute(
    `SELECT scan.booking_scan_id, scan.bus_id, bus.registration_number, scan.trip_id,
            scan.route_direction_id, scan.boarding_stop_sequence
       FROM passenger_booking_scans scan
       JOIN buses bus ON bus.bus_id = scan.bus_id
      WHERE scan.token_hash = ? AND scan.passenger_id = ?
        AND scan.consumed_at IS NULL AND scan.expires_at > UTC_TIMESTAMP()
      LIMIT 1
      FOR UPDATE`,
    [hash, passengerId],
  );
  return rows[0] ? {
    ...serializeBookingScan(rows[0]),
    id: Number(rows[0].booking_scan_id),
  } : null;
}

export async function lockActivePassengerBookingScanById(executor, passengerId, bookingScanId, allowExpired = false) {
  if (!Number.isSafeInteger(Number(bookingScanId)) || Number(bookingScanId) < 1) return null;
  const [rows] = await executor.execute(
    `SELECT scan.booking_scan_id, scan.bus_id, bus.registration_number, scan.trip_id,
            scan.route_direction_id, scan.boarding_stop_sequence
       FROM passenger_booking_scans scan
       JOIN buses bus ON bus.bus_id = scan.bus_id
      WHERE scan.booking_scan_id = ? AND scan.passenger_id = ?
        AND scan.consumed_at IS NULL AND (? = TRUE OR scan.expires_at > UTC_TIMESTAMP())
      LIMIT 1 FOR UPDATE`,
    [Number(bookingScanId), passengerId, Boolean(allowExpired)],
  );
  return rows[0] ? {
    ...serializeBookingScan(rows[0]),
    id: Number(rows[0].booking_scan_id),
  } : null;
}

export async function consumePassengerBookingScan(executor, bookingScanId, allowExpired = false) {
  const [result] = await executor.execute(
    `UPDATE passenger_booking_scans
        SET consumed_at = UTC_TIMESTAMP()
      WHERE booking_scan_id = ? AND consumed_at IS NULL
        AND (? = TRUE OR expires_at > UTC_TIMESTAMP())`,
    [bookingScanId, Boolean(allowExpired)],
  );
  return result.affectedRows;
}
