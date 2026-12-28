import { pool } from '../config/database.js';

export async function findStudentPassForVerification(connection, publicId) {
  const [rows] = await connection.execute(
    `SELECT sp.student_pass_id, sp.pass_public_id, sp.route_code,
            sp.route_direction_id, sp.boarding_stop_sequence, sp.status,
            DATE_FORMAT(sp.valid_from, '%Y-%m-%d') AS valid_from,
            DATE_FORMAT(sp.valid_until, '%Y-%m-%d') AS valid_until,
            p.is_active AS passenger_is_active, a.legs,
            r.route_name, rd.direction_name, start_stop.stop_name AS starting_point
       FROM student_passes sp
       JOIN passengers p ON p.passenger_id = sp.passenger_id
       LEFT JOIN student_pass_applications a ON a.pass_id = sp.student_pass_id
       LEFT JOIN routes r ON r.route_code = sp.route_code
       LEFT JOIN route_directions rd ON rd.route_direction_id = sp.route_direction_id
       LEFT JOIN route_stops start_rs
         ON start_rs.route_direction_id = sp.route_direction_id
        AND start_rs.sequence_number = sp.boarding_stop_sequence
       LEFT JOIN stops start_stop ON start_stop.stop_id = start_rs.stop_id
      WHERE sp.pass_public_id = ?
      LIMIT 1
      FOR UPDATE`,
    [publicId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    legs: row.legs ? (typeof row.legs === 'string' ? JSON.parse(row.legs) : row.legs).map(leg => leg.stops.map(stop => stop.id)) : null,
    id: Number(row.student_pass_id),
    publicId: row.pass_public_id,
    routeCode: row.route_code,
    routeName: row.route_name,
    routeDirectionId: row.route_direction_id === null ? null : Number(row.route_direction_id),
    direction: row.direction_name,
    boardingStopSequence: Number(row.boarding_stop_sequence),
    startingPoint: row.starting_point,
    status: row.status,
    passengerActive: Boolean(row.passenger_is_active),
    validFrom: row.valid_from,
    validUntil: row.valid_until,
  };
}

export async function recordStudentPassVerification(connection, {
  publicId,
  passId,
  conductorId,
  tripId,
  scannedStopSequence,
  expectedStopSequence,
  result,
}) {
  const [insertResult] = await connection.execute(
    `INSERT INTO student_pass_verifications
       (scanned_public_id, student_pass_id, conductor_id, trip_id,
        scanned_stop_sequence, expected_stop_sequence, result)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [publicId, passId, conductorId, tripId, scannedStopSequence, expectedStopSequence, result],
  );
  return Number(insertResult.insertId);
}

export async function listConductorStudentPassVerifications(conductorId) {
  const [rows] = await pool.execute(
    `SELECT v.scanned_public_id, v.result, v.verified_at,
            tr.trip_code, r.route_code,
            scanned_stop.stop_name AS scanned_stop,
            expected_stop.stop_name AS expected_stop
       FROM student_pass_verifications v
       LEFT JOIN student_passes sp ON sp.student_pass_id = v.student_pass_id
       LEFT JOIN route_stops expected_rs
         ON expected_rs.route_direction_id = sp.route_direction_id
        AND expected_rs.sequence_number = v.expected_stop_sequence
       LEFT JOIN stops expected_stop ON expected_stop.stop_id = expected_rs.stop_id
       LEFT JOIN trips tr ON tr.trip_id = v.trip_id
       LEFT JOIN route_directions trip_rd ON trip_rd.route_direction_id = tr.route_direction_id
       LEFT JOIN routes r ON r.route_code = trip_rd.route_code
       LEFT JOIN route_stops scanned_rs
         ON scanned_rs.route_direction_id = tr.route_direction_id
        AND scanned_rs.sequence_number = v.scanned_stop_sequence
       LEFT JOIN stops scanned_stop ON scanned_stop.stop_id = scanned_rs.stop_id
      WHERE v.conductor_id = ?
      ORDER BY v.verified_at DESC, v.verification_id DESC
      LIMIT 50`,
    [conductorId],
  );
  return rows.map((row) => ({
    reference: row.scanned_public_id.slice(0, 8).toUpperCase(),
    result: row.result,
    verifiedAt: row.verified_at,
    tripCode: row.trip_code,
    routeCode: row.route_code,
    scannedStop: row.scanned_stop,
    expectedStop: row.expected_stop,
  }));
}

