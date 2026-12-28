import { getVerifiedConcessions } from './Passenger.js';
import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';

function indiaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

function dateText({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return dateText({ year: result.getUTCFullYear(), month: result.getUTCMonth() + 1, day: result.getUTCDate() });
}

function addCalendarMonth(date) {
  const [year, month, day] = date.split('-').map(Number);
  const targetFirst = new Date(Date.UTC(year, month, 1));
  const targetYear = targetFirst.getUTCFullYear();
  const targetMonth = targetFirst.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const nextMonthDate = dateText({ year: targetYear, month: targetMonth, day: Math.min(day, lastDay) });
  return addDays(nextMonthDate, -1);
}

function validityFor(period) {
  const validFrom = dateText(indiaDateParts());
  const validUntil = period === 'Daily'
    ? validFrom
    : period === 'Weekly'
      ? addDays(validFrom, 6)
      : addCalendarMonth(validFrom);
  return { validFrom, validUntil };
}

function dateOnly(value) {
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return dateText(indiaDateParts(value));
  return String(value).slice(0, 10);
}

function serializePass(row) {
  return {
    id: Number(row.commuter_pass_id),
    publicId: row.public_id,
    optionCode: row.option_code,
    serviceCode: row.service_code,
    requiresExtendedRoute: Boolean(row.requires_extended_route),
    period: row.period_label,
    service: row.service_label,
    coverage: row.coverage_label,
    fare: { amount: Number(row.fare_amount), currency: row.currency },
    validFrom: dateOnly(row.valid_from),
    validUntil: dateOnly(row.valid_until),
    paymentStatus: row.payment_status,
    status: row.effective_status || row.status,
    issuedAt: row.issued_at,
    qrValue: `bmtc://commuter-pass/${row.public_id}`,
  };
}

export async function withPassTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const value = await work(connection);
    await connection.commit();
    return value;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function checkPassEligibility(connection, passengerId, option) {
  const [passengerRows] = await connection.execute(
    `SELECT senior_verification_status FROM passengers
      WHERE passenger_id = ? AND is_active = TRUE LIMIT 1 FOR UPDATE`,
    [passengerId],
  );
  if (!passengerRows.length) throw new PassIssueError('Passenger account is inactive.', 404);
  if (option.requiresSeniorVerification && !(await getVerifiedConcessions(passengerId, connection)).includes('senior_citizen')) {
    throw new PassIssueError('Verify your senior eligibility before purchasing this pass.', 403);
  }
}

export async function insertCommuterPass(connection, passengerId, option, paymentStatus) {
  const { validFrom, validUntil } = validityFor(option.period);
  const publicId = randomUUID();
  const [result] = await connection.execute(
    `INSERT INTO commuter_passes
       (public_id, passenger_id, option_code, service_code, requires_extended_route,
        period_label, service_label, coverage_label,
        fare_amount, currency, valid_from, valid_until, payment_status, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    [publicId, passengerId, option.code, option.serviceCode, option.requiresExtendedRoute,
      option.period, option.service, option.coverage,
      option.price, option.currency, validFrom, validUntil, paymentStatus],
  );
  const [rows] = await connection.execute(
    'SELECT * FROM commuter_passes WHERE commuter_pass_id = ? AND passenger_id = ? LIMIT 1',
    [result.insertId, passengerId],
  );
  return serializePass(rows[0]);
}

export async function findIssuedPass(connection, passengerId, id) {
  const [rows] = await connection.execute(
    `SELECT *, CASE WHEN status = 'active' AND valid_until < DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))
              THEN 'expired' ELSE status END AS effective_status
       FROM commuter_passes WHERE passenger_id = ? AND commuter_pass_id = ?`,
    [passengerId, id],
  );
  return rows.length ? serializePass(rows[0]) : null;
}

export function issueCommuterPass(passengerId, option) {
  return withPassTransaction(async (connection) => {
    await checkPassEligibility(connection, passengerId, option);
    return insertCommuterPass(connection, passengerId, option, 'not_integrated');
  });
}

export class PassIssueError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'PassIssueError';
    this.status = status;
  }
}

export async function listCommuterPasses(passengerId) {
  const [rows] = await pool.execute(
    `SELECT *,
            CASE WHEN status = 'active' AND valid_until < DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))
                 THEN 'expired' ELSE status END AS effective_status
       FROM commuter_passes
      WHERE passenger_id = ?
      ORDER BY issued_at DESC, commuter_pass_id DESC
      LIMIT 50`,
    [passengerId],
  );
  return rows.map(serializePass);
}
