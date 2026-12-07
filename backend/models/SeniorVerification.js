import { pool } from '../config/database.js';

export async function submitSeniorVerification(passengerId, dateOfBirth) {
  const [result] = await pool.execute(
    `UPDATE passengers
        SET date_of_birth = ?, senior_verification_status = 'pending',
            senior_verification_updated_at = CURRENT_TIMESTAMP
      WHERE passenger_id = ? AND is_active = TRUE
        AND senior_verification_status <> 'verified'`,
    [dateOfBirth, passengerId],
  );
  if (!result.affectedRows) {
    const [rows] = await pool.execute(
      'SELECT senior_verification_status FROM passengers WHERE passenger_id = ? AND is_active = TRUE LIMIT 1',
      [passengerId],
    );
    return rows[0] ? { result: 'already_verified' } : { result: 'passenger_not_found' };
  }
  return { result: 'submitted' };
}

export async function listPendingSeniorApplications() {
  const [rows] = await pool.execute(
    `SELECT passenger_id, full_name, email, date_of_birth, senior_verification_status,
            senior_verification_updated_at
       FROM passengers
      WHERE senior_verification_status = 'pending'
      ORDER BY senior_verification_updated_at ASC, passenger_id ASC
      LIMIT 100`,
  );
  return rows.map((row) => ({
    passengerId: Number(row.passenger_id),
    fullName: row.full_name,
    email: row.email,
    dateOfBirth: row.date_of_birth instanceof Date
      ? row.date_of_birth.toISOString().slice(0, 10)
      : String(row.date_of_birth).slice(0, 10),
    status: row.senior_verification_status,
    submittedAt: row.senior_verification_updated_at,
  }));
}

export async function reviewSeniorApplication(passengerId, status) {
  const [result] = await pool.execute(
    `UPDATE passengers
        SET senior_verification_status = ?,
            senior_verification_updated_at = CURRENT_TIMESTAMP
      WHERE passenger_id = ? AND senior_verification_status = 'pending'`,
    [status, passengerId],
  );
  return result.affectedRows === 1;
}
