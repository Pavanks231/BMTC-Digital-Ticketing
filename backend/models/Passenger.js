import { pool } from '../config/database.js';

export async function findPassengerByEmail(email) {
  const [rows] = await pool.execute(
    `SELECT passenger_id, full_name, email, password_hash, is_active
       FROM passengers
      WHERE email = ?
      LIMIT 1`,
    [email],
  );

  return rows[0] ?? null;
}

export async function findPassengerByMobile(mobileNumber) {
  const [rows] = await pool.execute(
    `SELECT passenger_id, full_name, email, mobile_number, password_hash, is_active
       FROM passengers
      WHERE mobile_number = ?
      LIMIT 1`,
    [mobileNumber],
  );
  return rows[0] ?? null;
}

export async function createPassenger({ fullName, email, mobileNumber = null, passwordHash }) {
  const [result] = await pool.execute(
    `INSERT INTO passengers (full_name, email, mobile_number, password_hash)
     VALUES (?, ?, ?, ?)`,
    [fullName, email, mobileNumber, passwordHash],
  );

  return Number(result.insertId);
}

function otpIdentifierColumn(identifierType) {
  return identifierType === 'email' ? 'email' : 'mobile_number';
}

export async function createPassengerLoginOtp({ identifierType, identifierValue, codeHash, purpose = 'login' }) {
  const column = otpIdentifierColumn(identifierType);
  const mobileNumber = identifierType === 'mobile' ? identifierValue : null;
  const email = identifierType === 'email' ? identifierValue : null;
  await pool.execute(
    `DELETE FROM passenger_login_otps
      WHERE ${column} = ? AND purpose = ? AND (expires_at <= CURRENT_TIMESTAMP OR consumed_at IS NOT NULL)`,
    [identifierValue, purpose],
  );
  const [result] = await pool.execute(
    `INSERT INTO passenger_login_otps (mobile_number, email, purpose, code_hash, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE))`,
    [mobileNumber, email, purpose, codeHash],
  );
  return Number(result.insertId);
}

export async function findLatestPassengerLoginOtp({ identifierType, identifierValue, purpose = 'login' }) {
  const column = otpIdentifierColumn(identifierType);
  const [rows] = await pool.execute(
    `SELECT otp_id, code_hash, attempts
       FROM passenger_login_otps
      WHERE ${column} = ? AND purpose = ? AND consumed_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP AND attempts < 5
      ORDER BY otp_id DESC
      LIMIT 1`,
    [identifierValue, purpose],
  );
  return rows[0] ?? null;
}

export async function incrementPassengerLoginOtpAttempts(otpId) {
  await pool.execute(
    `UPDATE passenger_login_otps
        SET attempts = attempts + 1
      WHERE otp_id = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP AND attempts < 5`,
    [otpId],
  );
}

export async function consumePassengerLoginOtp(otpId) {
  const [result] = await pool.execute(
    `UPDATE passenger_login_otps
        SET consumed_at = CURRENT_TIMESTAMP
      WHERE otp_id = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP AND attempts < 5`,
    [otpId],
  );
  return result.affectedRows === 1;
}

export async function completePassengerPasswordReset({ otpId, passengerId, passwordHash }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [otpResult] = await connection.execute(
      `UPDATE passenger_login_otps
          SET consumed_at = CURRENT_TIMESTAMP
        WHERE otp_id = ? AND purpose = 'password_reset' AND consumed_at IS NULL
          AND expires_at > CURRENT_TIMESTAMP AND attempts < 5`,
      [otpId],
    );
    if (otpResult.affectedRows !== 1) {
      await connection.rollback();
      return false;
    }

    const [passengerResult] = await connection.execute(
      `UPDATE passengers
          SET password_hash = ?
        WHERE passenger_id = ? AND is_active = TRUE`,
      [passwordHash, passengerId],
    );
    if (passengerResult.affectedRows !== 1) {
      await connection.rollback();
      return false;
    }
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getVerifiedConcessions(passengerId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT concession FROM passenger_concessions WHERE passenger_id = ? AND verified_until >= CURRENT_DATE',
    [passengerId],
  );
  return rows.map(row => row.concession);
}

export async function findPublicPassengerById(passengerId) {
  const [rows] = await pool.execute(
    `SELECT p.passenger_id, p.full_name, p.email, p.created_at,
            p.senior_verification_status,
            EXISTS (
              SELECT 1
                FROM student_passes sp
               WHERE sp.passenger_id = p.passenger_id
                 AND sp.status = 'verified'
                 AND CURDATE() BETWEEN sp.valid_from AND sp.valid_until
            ) AS has_valid_student_pass
       FROM passengers p
      WHERE p.passenger_id = ? AND p.is_active = TRUE
      LIMIT 1`,
    [passengerId],
  );

  const passenger = rows[0];
  if (!passenger) return null;

  return {
    id: Number(passenger.passenger_id),
    fullName: passenger.full_name,
    email: passenger.email,
    createdAt: passenger.created_at,
    hasValidStudentPass: Boolean(passenger.has_valid_student_pass),
    seniorVerificationStatus: passenger.senior_verification_status,
    verifiedConcessions: await getVerifiedConcessions(passengerId),
  };
}
