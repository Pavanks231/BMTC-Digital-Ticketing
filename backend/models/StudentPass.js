import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { pool } from '../config/database.js';

export async function findCurrentStudentPass(passengerId, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT sp.pass_public_id, sp.pass_number, sp.institution_name,
            sp.valid_from, sp.valid_until,
            r.route_code, r.route_name, rd.direction_name,
            sp.boarding_stop_sequence, start_stop.stop_name AS starting_point
       FROM student_passes sp
       JOIN passengers p ON p.passenger_id = sp.passenger_id
       JOIN routes r ON r.route_code = sp.route_code
       LEFT JOIN route_directions rd ON rd.route_direction_id = sp.route_direction_id
       LEFT JOIN route_stops start_rs
         ON start_rs.route_direction_id = sp.route_direction_id
        AND start_rs.sequence_number = sp.boarding_stop_sequence
       LEFT JOIN stops start_stop ON start_stop.stop_id = start_rs.stop_id
      WHERE sp.passenger_id = ? AND p.is_active = TRUE
        AND sp.status = 'verified'
        AND sp.route_direction_id IS NOT NULL
        AND start_stop.stop_name IS NOT NULL
        AND CURDATE() BETWEEN sp.valid_from AND sp.valid_until
        AND r.is_active = TRUE
      ORDER BY sp.valid_until DESC, sp.student_pass_id DESC
      LIMIT 1`,
    [passengerId],
  );

  const row = rows[0];
  return row ? {
    publicId: row.pass_public_id,
    passNumber: row.pass_number,
    institutionName: row.institution_name,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    routeCode: row.route_code,
    routeName: row.route_name,
    direction: row.direction_name,
    startingPoint: row.starting_point,
    boardingStopSequence: Number(row.boarding_stop_sequence),
  } : null;
}

export async function activateStudentPass(passengerId, passNumber, activationKey) {
  const connection = await pool.getConnection();
  const submittedHash = createHash('sha256').update(activationKey, 'utf8').digest();

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT activation_key_id, activation_key_hash, route_code,
              route_direction_id, boarding_stop_sequence,
              pass_number, institution_name, valid_from, valid_until
         FROM student_pass_activation_keys
        WHERE pass_number = ? AND status = 'available'
          AND valid_from <= CURDATE() AND valid_until >= CURDATE()
        FOR UPDATE`,
      [passNumber],
    );
    const record = rows[0];
    if (!record) {
      await connection.rollback();
      return null;
    }

    const storedHash = Buffer.from(record.activation_key_hash, 'hex');
    if (storedHash.length !== submittedHash.length || !timingSafeEqual(storedHash, submittedHash)) {
      await connection.rollback();
      return null;
    }

    const [routes] = await connection.execute(
      `SELECT rd.route_code
         FROM route_directions rd
         JOIN routes r ON r.route_code = rd.route_code AND r.is_active = TRUE
         JOIN route_stops rs
           ON rs.route_direction_id = rd.route_direction_id
          AND rs.sequence_number = ?
        WHERE rd.route_direction_id = ? AND rd.route_code = ?
        LIMIT 1`,
      [record.boarding_stop_sequence, record.route_direction_id, record.route_code],
    );
    if (!routes.length) {
      await connection.rollback();
      return null;
    }

    await connection.execute(
      `INSERT INTO student_passes
         (passenger_id, pass_public_id, route_code, route_direction_id, boarding_stop_sequence,
          pass_number, institution_name, valid_from, valid_until, status, verification_source, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', 'activation_key', CURRENT_TIMESTAMP)`,
      [passengerId, randomUUID(), record.route_code, record.route_direction_id, record.boarding_stop_sequence,
        record.pass_number, record.institution_name,
        record.valid_from, record.valid_until],
    );
    const [claim] = await connection.execute(
      `UPDATE student_pass_activation_keys
          SET status = 'claimed', claimed_passenger_id = ?, claimed_at = CURRENT_TIMESTAMP
        WHERE activation_key_id = ? AND status = 'available'`,
      [passengerId, record.activation_key_id],
    );
    if (claim.affectedRows !== 1) {
      await connection.rollback();
      return null;
    }

    await connection.commit();
    return await findCurrentStudentPass(passengerId);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return null;
    throw error;
  } finally {
    connection.release();
  }
}
