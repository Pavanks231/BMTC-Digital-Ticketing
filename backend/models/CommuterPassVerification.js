import { pool } from '../config/database.js';

export async function findCommuterPassForUpdate(connection, publicId) {
  const [rows] = await connection.execute(
    `SELECT commuter_pass_id, public_id, service_code, requires_extended_route,
            period_label, service_label, coverage_label, status,
            DATE_FORMAT(valid_from, '%Y-%m-%d') AS valid_from,
            DATE_FORMAT(valid_until, '%Y-%m-%d') AS valid_until
       FROM commuter_passes
      WHERE public_id = ?
      LIMIT 1
      FOR UPDATE`,
    [publicId],
  );
  const row = rows[0];
  return row ? {
    id: Number(row.commuter_pass_id),
    publicId: row.public_id,
    serviceCode: row.service_code,
    requiresExtendedRoute: Boolean(row.requires_extended_route),
    period: row.period_label,
    service: row.service_label,
    coverage: row.coverage_label,
    status: row.status,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
  } : null;
}

export async function recordCommuterPassVerification(connection, { publicId, passId, conductorId, tripId, result }) {
  const [insertResult] = await connection.execute(
    `INSERT INTO commuter_pass_verifications
       (scanned_public_id, commuter_pass_id, conductor_id, trip_id, result)
     VALUES (?, ?, ?, ?, ?)`,
    [publicId, passId, conductorId, tripId, result],
  );
  return Number(insertResult.insertId);
}

export async function listConductorCommuterPassVerifications(conductorId) {
  const [rows] = await pool.execute(
    `SELECT v.scanned_public_id, v.result, v.verified_at,
            p.period_label, p.service_label, p.coverage_label,
            tr.trip_code, b.registration_number, r.route_code
       FROM commuter_pass_verifications v
       LEFT JOIN commuter_passes p ON p.commuter_pass_id = v.commuter_pass_id
       LEFT JOIN trips tr ON tr.trip_id = v.trip_id
       LEFT JOIN buses b ON b.bus_id = tr.bus_id
       LEFT JOIN route_directions rd ON rd.route_direction_id = tr.route_direction_id
       LEFT JOIN routes r ON r.route_code = rd.route_code
      WHERE v.conductor_id = ?
      ORDER BY v.verified_at DESC, v.verification_id DESC
      LIMIT 50`,
    [conductorId],
  );
  return rows.map((row) => ({
    reference: row.scanned_public_id.slice(0, 8).toUpperCase(),
    result: row.result,
    verifiedAt: row.verified_at,
    period: row.period_label,
    service: row.service_label,
    coverage: row.coverage_label,
    tripCode: row.trip_code,
    registrationNumber: row.registration_number,
    routeCode: row.route_code,
  }));
}
