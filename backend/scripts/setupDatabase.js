import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { pool } from '../config/database.js';
import { seedDatabase } from './seedDatabase.js';

const databaseName = process.env.DB_NAME || 'bmtc_ticketing';
if (!/^[a-zA-Z0-9_]+$/.test(databaseName)) {
  throw new Error('DB_NAME may contain only letters, digits, and underscores.');
}

const schemaUrl = new URL('../database/schema.sql', import.meta.url);
const schema = (await readFile(schemaUrl, 'utf8')).replaceAll('bmtc_ticketing', databaseName);
const demoBusDataUrl = new URL('../database/data/demo_buses.json', import.meta.url);
const demoBusData = JSON.parse(await readFile(demoBusDataUrl, 'utf8'));
if (process.env.NODE_ENV !== 'production'
  && (!Array.isArray(demoBusData.buses)
    || demoBusData.buses.length !== 10
    || new Set(demoBusData.buses).size !== 10
    || demoBusData.buses.some((registrationNumber, index) => registrationNumber !== `KA-01-F-${String(index).padStart(4, '0')}`))) {
  throw new Error('The local demo bus list must contain KA-01-F-0000 through KA-01-F-0009 exactly.');
}
const connection = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  charset: 'utf8mb4',
});

try {
  for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
    await connection.query(statement);
  }

  async function ensureColumn(tableName, columnName, definition) {
    const [columns] = await connection.execute(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [databaseName, tableName, columnName],
    );
    if (!columns.length) {
      await connection.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
    }
  }

  await ensureColumn('student_pass_applications', 'college_document_image', 'MEDIUMBLOB NULL');
  await ensureColumn('buses', 'service_type', "ENUM('ordinary', 'express', 'ac', 'vayu_vajra') NOT NULL DEFAULT 'ordinary' AFTER registration_number");
  if (process.env.NODE_ENV !== 'production') {
    for (const registrationNumber of demoBusData.buses) {
      await connection.execute(
        `INSERT IGNORE INTO buses (registration_number, service_type, is_active)
         VALUES (?, ?, TRUE)`,
        [registrationNumber, demoBusData.serviceType],
      );
    }
  }
  await ensureColumn('routes', 'shakti_eligible', 'BOOLEAN NOT NULL DEFAULT FALSE');
  const [ticketCategories] = await connection.query("SHOW COLUMNS FROM ticket_passenger_counts LIKE 'category'");
  if (!ticketCategories[0].Type.includes("'shakti'")) {
    await connection.query("ALTER TABLE ticket_passenger_counts MODIFY category ENUM('general','child','senior_citizen','student','shakti') NOT NULL");
  }
  await ensureColumn('routes', 'area_scope', "ENUM('city', 'extended') NOT NULL DEFAULT 'city' AFTER route_name");
  await ensureColumn('passengers', 'date_of_birth', 'DATE NULL AFTER password_hash');
  await ensureColumn('passengers', 'senior_verification_status', "ENUM('unverified', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'unverified' AFTER date_of_birth");
  await ensureColumn('passengers', 'senior_verification_updated_at', 'DATETIME NULL AFTER senior_verification_status');
  await ensureColumn('stops', 'latitude', 'DECIMAL(10,7) NULL AFTER stop_name');
  await ensureColumn('stops', 'longitude', 'DECIMAL(10,7) NULL AFTER latitude');
  await ensureColumn('route_stops', 'distance_from_start_km', 'DECIMAL(8,3) NULL AFTER distance_from_previous_km');
  const [passPaymentColumn] = await connection.query("SHOW COLUMNS FROM commuter_passes LIKE 'payment_status'");
  if (!passPaymentColumn[0].Type.includes("'paid'")) {
    await connection.query("ALTER TABLE commuter_passes MODIFY payment_status ENUM('not_integrated', 'paid') NOT NULL DEFAULT 'not_integrated'");
  }
  await ensureColumn('commuter_passes', 'service_code', "ENUM('ordinary', 'ordinary_extended', 'express_extended', 'ac') NOT NULL DEFAULT 'ordinary' AFTER option_code");
  await ensureColumn('commuter_passes', 'requires_extended_route', 'BOOLEAN NOT NULL DEFAULT FALSE AFTER service_code');
  await connection.query(
    "ALTER TABLE tickets MODIFY COLUMN payment_status ENUM('not_required', 'not_integrated', 'pending', 'paid', 'failed') NOT NULL DEFAULT 'not_integrated'",
  );
  await connection.query(
    `UPDATE commuter_passes
        SET service_code = CASE
              WHEN option_code LIKE 'ordinary_extended%' THEN 'ordinary_extended'
              WHEN option_code LIKE 'express_extended%' THEN 'express_extended'
              WHEN option_code LIKE 'ac_%' THEN 'ac'
              ELSE 'ordinary'
            END,
            requires_extended_route = option_code LIKE '%_extended_%'`,
  );

  const [passPublicIdColumns] = await connection.execute(
    `SELECT COLUMN_NAME, IS_NULLABLE
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'student_passes' AND COLUMN_NAME = 'pass_public_id'`,
    [databaseName],
  );
  if (!passPublicIdColumns.length) {
    await connection.query('ALTER TABLE student_passes ADD COLUMN pass_public_id CHAR(36) NULL AFTER passenger_id');
  }
  const [passesMissingPublicIds] = await connection.execute(
    'SELECT student_pass_id FROM student_passes WHERE pass_public_id IS NULL',
  );
  for (const row of passesMissingPublicIds) {
    await connection.execute(
      'UPDATE student_passes SET pass_public_id = ? WHERE student_pass_id = ?',
      [randomUUID(), row.student_pass_id],
    );
  }
  if (!passPublicIdColumns.length || passPublicIdColumns[0].IS_NULLABLE === 'YES') {
    await connection.query('ALTER TABLE student_passes MODIFY COLUMN pass_public_id CHAR(36) NOT NULL');
  }

  const [passPublicIdIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'student_passes' AND INDEX_NAME = 'uq_student_passes_public_id'`,
    [databaseName],
  );
  if (!passPublicIdIndexes.length) {
    await connection.query('ALTER TABLE student_passes ADD UNIQUE KEY uq_student_passes_public_id (pass_public_id)');
  }

  const [passRouteColumns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'student_passes' AND COLUMN_NAME = 'route_code'`,
    [databaseName],
  );
  if (!passRouteColumns.length) {
    await connection.query('ALTER TABLE student_passes ADD COLUMN route_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER pass_public_id');
  }
  const [passRouteIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'student_passes' AND INDEX_NAME = 'idx_student_passes_route_code'`,
    [databaseName],
  );
  if (!passRouteIndexes.length) {
    await connection.query('ALTER TABLE student_passes ADD KEY idx_student_passes_route_code (route_code)');
  }
  const [passRouteForeignKeys] = await connection.execute(
    `SELECT CONSTRAINT_NAME
       FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'student_passes'
        AND CONSTRAINT_NAME = 'fk_student_passes_route'`,
    [databaseName],
  );
  if (!passRouteForeignKeys.length) {
    await connection.query(
      `ALTER TABLE student_passes
         ADD CONSTRAINT fk_student_passes_route
         FOREIGN KEY (route_code) REFERENCES routes (route_code)
         ON DELETE RESTRICT`,
    );
  }

  await ensureColumn('student_passes', 'route_direction_id', 'BIGINT UNSIGNED NULL AFTER route_code');
  await ensureColumn('student_passes', 'boarding_stop_sequence', 'SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER route_direction_id');
  await ensureColumn('student_pass_activation_keys', 'route_direction_id', 'BIGINT UNSIGNED NULL AFTER route_code');
  await ensureColumn('student_pass_activation_keys', 'boarding_stop_sequence', 'SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER route_direction_id');

  await connection.query(
    `UPDATE student_passes sp
       JOIN (
         SELECT route_code, MIN(route_direction_id) AS route_direction_id
           FROM route_directions GROUP BY route_code
       ) rd ON rd.route_code = sp.route_code
        SET sp.route_direction_id = rd.route_direction_id
      WHERE sp.route_direction_id IS NULL`,
  );
  await connection.query(
    `UPDATE student_pass_activation_keys activation
       JOIN (
         SELECT route_code, MIN(route_direction_id) AS route_direction_id
           FROM route_directions GROUP BY route_code
       ) rd ON rd.route_code = activation.route_code
        SET activation.route_direction_id = rd.route_direction_id
      WHERE activation.route_direction_id IS NULL`,
  );

  async function ensureIndex(tableName, indexName, definition) {
    const [indexes] = await connection.execute(
      `SELECT INDEX_NAME FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
      [databaseName, tableName, indexName],
    );
    if (!indexes.length) {
      await connection.query(`ALTER TABLE \`${tableName}\` ADD KEY \`${indexName}\` ${definition}`);
    }
  }

  async function ensureForeignKey(tableName, constraintName, definition) {
    const [constraints] = await connection.execute(
      `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
      [databaseName, tableName, constraintName],
    );
    if (!constraints.length) {
      await connection.query(`ALTER TABLE \`${tableName}\` ADD CONSTRAINT \`${constraintName}\` ${definition}`);
    }
  }

  await ensureIndex('student_passes', 'idx_student_passes_route_direction', '(route_direction_id)');
  await ensureIndex('student_pass_activation_keys', 'idx_student_pass_activation_direction', '(route_direction_id)');
  await ensureForeignKey(
    'student_passes',
    'fk_student_passes_route_direction',
    'FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id) ON DELETE RESTRICT',
  );
  await ensureForeignKey(
    'student_passes',
    'fk_student_passes_start_stop',
    'FOREIGN KEY (route_direction_id, boarding_stop_sequence) REFERENCES route_stops (route_direction_id, sequence_number) ON DELETE RESTRICT',
  );
  await ensureForeignKey(
    'student_pass_activation_keys',
    'fk_student_pass_activation_direction',
    'FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id) ON DELETE RESTRICT',
  );
  await ensureForeignKey(
    'student_pass_activation_keys',
    'fk_student_pass_activation_start_stop',
    'FOREIGN KEY (route_direction_id, boarding_stop_sequence) REFERENCES route_stops (route_direction_id, sequence_number) ON DELETE RESTRICT',
  );

  const [studentPassColumns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'student_pass_id'`,
    [databaseName],
  );
  if (!studentPassColumns.length) {
    await connection.query(
      'ALTER TABLE tickets ADD COLUMN student_pass_id BIGINT UNSIGNED NULL AFTER fare_schedule_id',
    );
  }

  const [studentPassIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tickets' AND INDEX_NAME = 'uq_tickets_trip_student_pass'`,
    [databaseName],
  );
  if (!studentPassIndexes.length) {
    await connection.query(
      'ALTER TABLE tickets ADD UNIQUE KEY uq_tickets_trip_student_pass (trip_id, student_pass_id)',
    );
  }

  const [studentPassForeignKeys] = await connection.execute(
    `SELECT CONSTRAINT_NAME
       FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tickets'
        AND CONSTRAINT_NAME = 'fk_tickets_student_pass'`,
    [databaseName],
  );
  if (!studentPassForeignKeys.length) {
    await connection.query(
      `ALTER TABLE tickets
         ADD CONSTRAINT fk_tickets_student_pass
         FOREIGN KEY (student_pass_id) REFERENCES student_passes (student_pass_id)
         ON DELETE RESTRICT`,
    );
  }

  const [passengerMobileColumns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passengers' AND COLUMN_NAME = 'mobile_number'`,
    [databaseName],
  );
  if (!passengerMobileColumns.length) {
    await connection.query('ALTER TABLE passengers ADD COLUMN mobile_number VARCHAR(20) NULL AFTER email');
  }

  const [passengerMobileIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passengers' AND INDEX_NAME = 'uq_passengers_mobile_number'`,
    [databaseName],
  );
  if (!passengerMobileIndexes.length) {
    await connection.query('ALTER TABLE passengers ADD UNIQUE KEY uq_passengers_mobile_number (mobile_number)');
  }

  const [otpEmailColumns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passenger_login_otps' AND COLUMN_NAME = 'email'`,
    [databaseName],
  );
  if (!otpEmailColumns.length) {
    await connection.query('ALTER TABLE passenger_login_otps ADD COLUMN email VARCHAR(254) NULL AFTER mobile_number');
  }

  const [otpMobileColumns] = await connection.execute(
    `SELECT IS_NULLABLE
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passenger_login_otps' AND COLUMN_NAME = 'mobile_number'`,
    [databaseName],
  );
  if (otpMobileColumns[0]?.IS_NULLABLE === 'NO') {
    await connection.query('ALTER TABLE passenger_login_otps MODIFY COLUMN mobile_number VARCHAR(20) NULL');
  }

  const [otpEmailIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passenger_login_otps' AND INDEX_NAME = 'idx_passenger_login_otps_email_created'`,
    [databaseName],
  );
  if (!otpEmailIndexes.length) {
    await connection.query('ALTER TABLE passenger_login_otps ADD KEY idx_passenger_login_otps_email_created (email, created_at)');
  }

  const [otpPurposeColumns] = await connection.execute(
    `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passenger_login_otps' AND COLUMN_NAME = 'purpose'`,
    [databaseName],
  );
  if (!otpPurposeColumns.length) {
    await connection.query(
      "ALTER TABLE passenger_login_otps ADD COLUMN purpose ENUM('login', 'email_verification', 'mobile_verification', 'password_reset') NOT NULL DEFAULT 'login' AFTER email",
    );
  }

  const [otpPurposeIndexes] = await connection.execute(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'passenger_login_otps'`,
    [databaseName],
  );
  const otpPurposeIndexNames = new Set(otpPurposeIndexes.map((row) => row.INDEX_NAME));
  if (!otpPurposeIndexNames.has('idx_passenger_login_otps_mobile_purpose_created')) {
    await connection.query(
      'ALTER TABLE passenger_login_otps ADD KEY idx_passenger_login_otps_mobile_purpose_created (mobile_number, purpose, created_at)',
    );
  }
  if (!otpPurposeIndexNames.has('idx_passenger_login_otps_email_purpose_created')) {
    await connection.query(
      'ALTER TABLE passenger_login_otps ADD KEY idx_passenger_login_otps_email_purpose_created (email, purpose, created_at)',
    );
  }
} finally {
  await connection.end();
}

try {
  if (!process.argv.includes('--migrate-only')) {
    await seedDatabase();
  }
} finally {
  await pool.end();
}

