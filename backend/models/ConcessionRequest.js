import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';

export async function submitConcessionRequest(passengerId, concession, demoReference, dateOfBirth, evidence) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT passenger_id FROM passengers WHERE passenger_id=? FOR UPDATE", [passengerId]);
    const [existing] = await connection.execute(
      `SELECT request_id FROM concession_requests WHERE passenger_id = ? AND concession = ? AND status = 'pending' LIMIT 1 FOR UPDATE`,
      [passengerId, concession],
    );
    if (existing.length) { await connection.rollback(); return { result: 'pending' }; }
    const [approved] = await connection.execute(
      `SELECT passenger_id FROM passenger_concessions WHERE passenger_id = ? AND concession = ? AND verified_until >= DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))`,
      [passengerId, concession],
    );
    if (approved.length) { await connection.rollback(); return { result: 'approved' }; }
    const [inserted] = await connection.execute(
      'INSERT INTO concession_requests (passenger_id, concession, demo_reference, date_of_birth) VALUES (?, ?, ?, ?)',
      [passengerId, concession, evidence ? 'DOCUMENT-' + randomUUID() : demoReference, dateOfBirth],
    );
    if (evidence) await connection.execute(
      'INSERT INTO concession_evidence VALUES (?,?,?,?)',
      [inserted.insertId, evidence.name, evidence.document, evidence.selfie],
    );
    await connection.commit();
    return { result: 'pending' };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listPendingConcessionRequests() {
  const [rows] = await pool.execute(
    `SELECT cr.request_id, cr.concession, cr.demo_reference, cr.date_of_birth,
            p.full_name, p.email, cr.created_at, e.evidence_name,
            TIMESTAMPDIFF(YEAR, cr.date_of_birth, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))) AS age
       FROM concession_requests cr JOIN passengers p ON p.passenger_id = cr.passenger_id
       LEFT JOIN concession_evidence e ON e.request_id=cr.request_id
      WHERE cr.status = 'pending' ORDER BY cr.created_at, cr.request_id LIMIT 100`,
  );
  return rows.map(row => ({
    id: Number(row.request_id), concession: row.concession, demoReference: row.demo_reference,
    dateOfBirth: row.date_of_birth instanceof Date
      ? row.date_of_birth.toISOString().slice(0, 10)
      : row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : null,
    evidenceName: row.evidence_name, hasEvidence: Boolean(row.evidence_name), age: row.age,
    fullName: row.full_name, email: row.email, createdAt: row.created_at,
  }));
}

export async function reviewConcessionRequest(id, approve) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT passenger_id, concession, demo_reference, date_of_birth, TIMESTAMPDIFF(YEAR, date_of_birth, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))) AS age FROM concession_requests
        WHERE request_id = ? AND status = 'pending' FOR UPDATE`, [id],
    );
    const request = rows[0];
    if (!request) { await connection.rollback(); return 'not_found'; }
    if (approve) {
      if (request.concession === 'senior_citizen' && (!request.date_of_birth || request.age < 60)) {
        await connection.rollback();
        return 'too_young';
      }
      await connection.execute(
        `INSERT INTO demo_identity_claims (demo_reference, passenger_id) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE demo_reference = VALUES(demo_reference)`,
        [request.demo_reference, request.passenger_id],
      );
      const [claimed] = await connection.execute(
        'SELECT passenger_id FROM demo_identity_claims WHERE demo_reference = ? FOR UPDATE',
        [request.demo_reference],
      );
      if (Number(claimed[0].passenger_id) !== Number(request.passenger_id)) { await connection.rollback(); return 'claimed'; }
      await connection.execute(
        `INSERT INTO passenger_concessions (passenger_id, concession, verified_until)
         VALUES (?, ?, DATE_ADD(CURRENT_DATE, INTERVAL 1 YEAR))
         ON DUPLICATE KEY UPDATE verified_until = VALUES(verified_until)`,
        [request.passenger_id, request.concession],
      );
    }
    await connection.execute(
      'UPDATE concession_requests SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE request_id = ?',
      [approve ? 'approved' : 'rejected', id],
    );
    await connection.execute('DELETE FROM concession_evidence WHERE request_id=?', [id]);
    await connection.commit();
    return approve ? 'approved' : 'rejected';
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}


