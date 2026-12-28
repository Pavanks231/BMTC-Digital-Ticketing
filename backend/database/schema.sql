CREATE DATABASE IF NOT EXISTS bmtc_ticketing
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE bmtc_ticketing;

CREATE TABLE IF NOT EXISTS passengers (
  passenger_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  mobile_number VARCHAR(20) NULL,
  password_hash VARCHAR(255) NOT NULL,
  date_of_birth DATE NULL,
  senior_verification_status ENUM('unverified', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'unverified',
  senior_verification_updated_at DATETIME NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (passenger_id),
  UNIQUE KEY uq_passengers_email (email),
  UNIQUE KEY uq_passengers_mobile_number (mobile_number)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS passenger_login_otps (
  otp_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile_number VARCHAR(20) NULL,
  email VARCHAR(254) NULL,
  purpose ENUM('login', 'email_verification', 'mobile_verification', 'password_reset') NOT NULL DEFAULT 'login',
  code_hash VARCHAR(255) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (otp_id),
  KEY idx_passenger_login_otps_mobile_created (mobile_number, created_at),
  KEY idx_passenger_login_otps_email_created (email, created_at),
  KEY idx_passenger_login_otps_mobile_purpose_created (mobile_number, purpose, created_at),
  KEY idx_passenger_login_otps_email_purpose_created (email, purpose, created_at),
  CONSTRAINT chk_passenger_login_otps_attempts CHECK (attempts <= 5),
  CONSTRAINT chk_passenger_login_otps_identifier CHECK ((mobile_number IS NULL) <> (email IS NULL))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS student_passes (
  student_pass_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  passenger_id BIGINT UNSIGNED NOT NULL,
  pass_public_id CHAR(36) NOT NULL,
  route_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  route_direction_id BIGINT UNSIGNED NULL,
  boarding_stop_sequence SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  pass_number VARCHAR(40) NOT NULL,
  institution_name VARCHAR(150) NOT NULL,
  valid_from DATE NOT NULL,
  valid_until DATE NOT NULL,
  status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  verification_source VARCHAR(30) NOT NULL DEFAULT 'manual_review',
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_pass_id),
  UNIQUE KEY uq_student_passes_public_id (pass_public_id),
  UNIQUE KEY uq_student_passes_number (pass_number),
  KEY idx_student_passes_route_code (route_code),
  KEY idx_student_passes_route_direction (route_direction_id),
  KEY idx_student_passes_passenger_status (passenger_id, status, valid_until),
  CONSTRAINT fk_student_passes_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_student_passes_validity CHECK (valid_until >= valid_from)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS conductors (
  conductor_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_number VARCHAR(40) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (conductor_id),
  UNIQUE KEY uq_conductors_employee_number (employee_number),
  UNIQUE KEY uq_conductors_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS buses (
  bus_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  registration_number VARCHAR(32) NOT NULL,
  service_type ENUM('ordinary', 'express', 'ac', 'vayu_vajra') NOT NULL DEFAULT 'ordinary',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (bus_id),
  UNIQUE KEY uq_buses_registration_number (registration_number)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS routes (
  route_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  route_name VARCHAR(100) NOT NULL,
  shakti_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  area_scope ENUM('city', 'extended') NOT NULL DEFAULT 'city',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source_name VARCHAR(100) NOT NULL DEFAULT 'provided_workbook',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (route_code),
  KEY idx_routes_name (route_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS student_pass_activation_keys (
  activation_key_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pass_number VARCHAR(40) NOT NULL,
  activation_key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  route_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  route_direction_id BIGINT UNSIGNED NULL,
  boarding_stop_sequence SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  institution_name VARCHAR(150) NOT NULL,
  valid_from DATE NOT NULL,
  valid_until DATE NOT NULL,
  status ENUM('available', 'claimed', 'revoked') NOT NULL DEFAULT 'available',
  claimed_passenger_id BIGINT UNSIGNED NULL,
  claimed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (activation_key_id),
  UNIQUE KEY uq_student_pass_activation_pass_number (pass_number),
  UNIQUE KEY uq_student_pass_activation_key_hash (activation_key_hash),
  KEY idx_student_pass_activation_status_route (status, route_code, valid_until),
  KEY idx_student_pass_activation_direction (route_direction_id),
  CONSTRAINT fk_student_pass_activation_route
    FOREIGN KEY (route_code) REFERENCES routes (route_code)
    ON DELETE RESTRICT,
  CONSTRAINT fk_student_pass_activation_passenger
    FOREIGN KEY (claimed_passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_student_pass_activation_validity CHECK (valid_until >= valid_from)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS commuter_passes (
  commuter_pass_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  passenger_id BIGINT UNSIGNED NOT NULL,
  option_code VARCHAR(50) NOT NULL,
  service_code ENUM('ordinary', 'ordinary_extended', 'express_extended', 'ac') NOT NULL,
  requires_extended_route BOOLEAN NOT NULL DEFAULT FALSE,
  period_label VARCHAR(20) NOT NULL,
  service_label VARCHAR(80) NOT NULL,
  coverage_label VARCHAR(150) NOT NULL,
  fare_amount DECIMAL(8,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  valid_from DATE NOT NULL,
  valid_until DATE NOT NULL,
  payment_status ENUM('not_integrated', 'paid') NOT NULL DEFAULT 'not_integrated',
  status ENUM('active', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (commuter_pass_id),
  UNIQUE KEY uq_commuter_passes_public_id (public_id),
  KEY idx_commuter_passes_passenger_validity (passenger_id, status, valid_until),
  CONSTRAINT fk_commuter_passes_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_commuter_passes_validity CHECK (valid_until >= valid_from),
  CONSTRAINT chk_commuter_passes_fare CHECK (fare_amount >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pass_payment_orders (
  provider_order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  passenger_id BIGINT UNSIGNED NOT NULL,
  option_code VARCHAR(50) NOT NULL,
  option_snapshot JSON NOT NULL,
  amount_paise INT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL,
  provider_payment_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
  commuter_pass_id BIGINT UNSIGNED UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_pass_payment_pending (passenger_id, option_code, commuter_pass_id),
  FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id),
  FOREIGN KEY (commuter_pass_id) REFERENCES commuter_passes (commuter_pass_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stops (
  stop_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stop_name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (stop_id),
  UNIQUE KEY uq_stops_name (stop_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS route_directions (
  route_direction_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  route_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  direction_name VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  route_description TEXT NOT NULL,
  trip_count INT UNSIGNED NOT NULL DEFAULT 0,
  first_trip TIME NULL,
  last_trip TIME NULL,
  source_stop_count SMALLINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (route_direction_id),
  UNIQUE KEY uq_route_directions_route_direction (route_code, direction_name),
  CONSTRAINT fk_route_directions_route
    FOREIGN KEY (route_code) REFERENCES routes (route_code)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS route_stops (
  route_direction_id BIGINT UNSIGNED NOT NULL,
  stop_id BIGINT UNSIGNED NOT NULL,
  sequence_number SMALLINT UNSIGNED NOT NULL,
  distance_from_previous_km DECIMAL(7,3) NULL,
  distance_from_start_km DECIMAL(8,3) NULL,
  PRIMARY KEY (route_direction_id, sequence_number),
  KEY idx_route_stops_stop (stop_id),
  CONSTRAINT fk_route_stops_direction
    FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_route_stops_stop
    FOREIGN KEY (stop_id) REFERENCES stops (stop_id)
    ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS trips (
  trip_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  trip_code VARCHAR(40) NOT NULL,
  bus_id BIGINT UNSIGNED NOT NULL,
  conductor_id BIGINT UNSIGNED NOT NULL,
  route_direction_id BIGINT UNSIGNED NOT NULL,
  current_stop_sequence SMALLINT UNSIGNED NULL,
  status ENUM('scheduled', 'running', 'completed', 'cancelled') NOT NULL DEFAULT 'scheduled',
  started_at DATETIME NULL,
  current_stop_updated_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (trip_id),
  UNIQUE KEY uq_trips_code (trip_code),
  KEY idx_trips_bus_status (bus_id, status),
  KEY idx_trips_conductor_status (conductor_id, status),
  CONSTRAINT fk_trips_bus
    FOREIGN KEY (bus_id) REFERENCES buses (bus_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_trips_conductor
    FOREIGN KEY (conductor_id) REFERENCES conductors (conductor_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_trips_route_direction
    FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_trips_current_route_stop
    FOREIGN KEY (route_direction_id, current_stop_sequence)
    REFERENCES route_stops (route_direction_id, sequence_number)
    ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fare_schedules (
  fare_schedule_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  schedule_code VARCHAR(64) NOT NULL,
  service_type VARCHAR(50) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  source_label VARCHAR(200) NOT NULL,
  effective_date_text VARCHAR(80) NULL,
  stage_basis_text VARCHAR(200) NOT NULL,
  source_status ENUM('user_provided', 'verified_official', 'demo') NOT NULL DEFAULT 'user_provided',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (fare_schedule_id),
  UNIQUE KEY uq_fare_schedules_code (schedule_code),
  KEY idx_fare_schedules_service_active (service_type, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fare_rates (
  fare_schedule_id BIGINT UNSIGNED NOT NULL,
  chargeable_stages SMALLINT UNSIGNED NOT NULL,
  distance_km DECIMAL(5,1) NOT NULL,
  adult_fare DECIMAL(7,2) NOT NULL,
  child_fare DECIMAL(7,2) NOT NULL,
  senior_fare DECIMAL(7,2) NOT NULL,
  PRIMARY KEY (fare_schedule_id, chargeable_stages),
  CONSTRAINT fk_fare_rates_schedule
    FOREIGN KEY (fare_schedule_id) REFERENCES fare_schedules (fare_schedule_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_fare_rates_stage CHECK (chargeable_stages BETWEEN 1 AND 30),
  CONSTRAINT chk_fare_rates_amounts CHECK (adult_fare >= 0 AND child_fare >= 0 AND senior_fare >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tickets (
  ticket_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  passenger_id BIGINT UNSIGNED NOT NULL,
  trip_id BIGINT UNSIGNED NOT NULL,
  route_direction_id BIGINT UNSIGNED NOT NULL,
  boarding_stop_sequence SMALLINT UNSIGNED NOT NULL,
  destination_stop_sequence SMALLINT UNSIGNED NOT NULL,
  fare_schedule_id BIGINT UNSIGNED NOT NULL,
  student_pass_id BIGINT UNSIGNED NULL,
  passenger_total SMALLINT UNSIGNED NOT NULL,
  fare_total DECIMAL(8,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  payment_status ENUM('not_required', 'not_integrated', 'pending', 'paid', 'failed') NOT NULL DEFAULT 'not_integrated',
  status ENUM('valid', 'used', 'expired', 'cancelled') NOT NULL DEFAULT 'valid',
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  used_at DATETIME NULL,
  PRIMARY KEY (ticket_id),
  UNIQUE KEY uq_tickets_public_id (public_id),
  KEY idx_tickets_passenger_issued (passenger_id, issued_at),
  KEY idx_tickets_trip_status (trip_id, status),
  UNIQUE KEY uq_tickets_trip_student_pass (trip_id, student_pass_id),
  CONSTRAINT fk_tickets_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_route_direction
    FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_boarding_stop
    FOREIGN KEY (route_direction_id, boarding_stop_sequence)
    REFERENCES route_stops (route_direction_id, sequence_number)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_destination_stop
    FOREIGN KEY (route_direction_id, destination_stop_sequence)
    REFERENCES route_stops (route_direction_id, sequence_number)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_fare_schedule
    FOREIGN KEY (fare_schedule_id) REFERENCES fare_schedules (fare_schedule_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tickets_student_pass
    FOREIGN KEY (student_pass_id) REFERENCES student_passes (student_pass_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_tickets_sequence_order CHECK (destination_stop_sequence > boarding_stop_sequence),
  CONSTRAINT chk_tickets_passenger_total CHECK (passenger_total BETWEEN 1 AND 50),
  CONSTRAINT chk_tickets_fare_total CHECK (fare_total >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS passenger_booking_scans (
  booking_scan_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  passenger_id BIGINT UNSIGNED NOT NULL,
  bus_id BIGINT UNSIGNED NOT NULL,
  trip_id BIGINT UNSIGNED NOT NULL,
  route_direction_id BIGINT UNSIGNED NOT NULL,
  boarding_stop_sequence SMALLINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (booking_scan_id),
  UNIQUE KEY uq_passenger_booking_scans_token_hash (token_hash),
  KEY idx_passenger_booking_scans_passenger_expiry (passenger_id, expires_at, consumed_at),
  CONSTRAINT fk_passenger_booking_scans_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_passenger_booking_scans_bus
    FOREIGN KEY (bus_id) REFERENCES buses (bus_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_passenger_booking_scans_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_passenger_booking_scans_route_direction
    FOREIGN KEY (route_direction_id) REFERENCES route_directions (route_direction_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_passenger_booking_scans_boarding_stop
    FOREIGN KEY (route_direction_id, boarding_stop_sequence)
    REFERENCES route_stops (route_direction_id, sequence_number)
    ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payment_orders (
  payment_order_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  passenger_id BIGINT UNSIGNED NOT NULL,
  booking_scan_id BIGINT UNSIGNED NOT NULL,
  provider_order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider_payment_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  destination_stop_sequence SMALLINT UNSIGNED NOT NULL,
  registration_number VARCHAR(32) NOT NULL,
  passenger_counts JSON NOT NULL,
  amount_paise INT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status ENUM('created', 'paid', 'failed') NOT NULL DEFAULT 'created',
  ticket_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  PRIMARY KEY (payment_order_id),
  UNIQUE KEY uq_payment_orders_provider_order (provider_order_id),
  UNIQUE KEY uq_payment_orders_provider_payment (provider_payment_id),
  UNIQUE KEY uq_payment_orders_booking_scan (booking_scan_id),
  UNIQUE KEY uq_payment_orders_ticket (ticket_public_id),
  KEY idx_payment_orders_passenger_created (passenger_id, created_at),
  CONSTRAINT fk_payment_orders_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id) ON DELETE RESTRICT,
  CONSTRAINT fk_payment_orders_booking_scan
    FOREIGN KEY (booking_scan_id) REFERENCES passenger_booking_scans (booking_scan_id) ON DELETE RESTRICT,
  CONSTRAINT fk_payment_orders_ticket
    FOREIGN KEY (ticket_public_id) REFERENCES tickets (public_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS passenger_concessions (
  passenger_id BIGINT UNSIGNED NOT NULL,
  concession ENUM('senior_citizen','shakti') NOT NULL,
  verified_until DATE NOT NULL,
  PRIMARY KEY (passenger_id, concession),
  FOREIGN KEY (passenger_id) REFERENCES passengers(passenger_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS concession_requests (
  request_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  passenger_id BIGINT UNSIGNED NOT NULL,
  concession ENUM('senior_citizen','shakti') NOT NULL,
  demo_reference VARCHAR(64) NOT NULL,
  date_of_birth DATE NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL,
  KEY idx_concession_requests_status (status, created_at),
  FOREIGN KEY (passenger_id) REFERENCES passengers(passenger_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS demo_identity_claims (
  demo_reference VARCHAR(64) NOT NULL PRIMARY KEY,
  passenger_id BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (passenger_id) REFERENCES passengers(passenger_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ticket_passenger_counts (
  ticket_id BIGINT UNSIGNED NOT NULL,
  category ENUM('general', 'child', 'senior_citizen', 'student', 'shakti') NOT NULL,
  passenger_count SMALLINT UNSIGNED NOT NULL,
  verified_pass_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  subtotal DECIMAL(8,2) NOT NULL,
  PRIMARY KEY (ticket_id, category),
  CONSTRAINT fk_ticket_passenger_counts_ticket
    FOREIGN KEY (ticket_id) REFERENCES tickets (ticket_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_ticket_passenger_counts_count CHECK (passenger_count BETWEEN 1 AND 50),
  CONSTRAINT chk_ticket_passenger_counts_verified CHECK (verified_pass_count <= passenger_count),
  CONSTRAINT chk_ticket_passenger_counts_subtotal CHECK (subtotal >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ticket_verifications (
  verification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scanned_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ticket_id BIGINT UNSIGNED NULL,
  conductor_id BIGINT UNSIGNED NOT NULL,
  trip_id BIGINT UNSIGNED NULL,
  result ENUM('accepted', 'already_used', 'wrong_trip', 'not_valid', 'not_found', 'no_active_trip') NOT NULL,
  verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (verification_id),
  KEY idx_ticket_verifications_conductor_date (conductor_id, verified_at),
  KEY idx_ticket_verifications_ticket (ticket_id, verified_at),
  CONSTRAINT fk_ticket_verifications_ticket
    FOREIGN KEY (ticket_id) REFERENCES tickets (ticket_id)
    ON DELETE SET NULL,
  CONSTRAINT fk_ticket_verifications_conductor
    FOREIGN KEY (conductor_id) REFERENCES conductors (conductor_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_ticket_verifications_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS commuter_pass_verifications (
  verification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scanned_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  commuter_pass_id BIGINT UNSIGNED NULL,
  conductor_id BIGINT UNSIGNED NOT NULL,
  trip_id BIGINT UNSIGNED NULL,
  result ENUM('accepted', 'expired', 'not_yet_valid', 'wrong_service', 'wrong_area', 'not_valid', 'not_found', 'no_active_trip') NOT NULL,
  verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (verification_id),
  KEY idx_commuter_pass_verifications_conductor_date (conductor_id, verified_at),
  KEY idx_commuter_pass_verifications_pass_date (commuter_pass_id, verified_at),
  CONSTRAINT fk_commuter_pass_verifications_pass
    FOREIGN KEY (commuter_pass_id) REFERENCES commuter_passes (commuter_pass_id)
    ON DELETE SET NULL,
  CONSTRAINT fk_commuter_pass_verifications_conductor
    FOREIGN KEY (conductor_id) REFERENCES conductors (conductor_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_commuter_pass_verifications_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS student_pass_verifications (
  verification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scanned_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  student_pass_id BIGINT UNSIGNED NULL,
  conductor_id BIGINT UNSIGNED NOT NULL,
  trip_id BIGINT UNSIGNED NULL,
  scanned_stop_sequence SMALLINT UNSIGNED NULL,
  expected_stop_sequence SMALLINT UNSIGNED NULL,
  result ENUM('accepted', 'expired', 'not_yet_valid', 'wrong_route', 'wrong_starting_point', 'not_valid', 'not_found', 'no_active_trip', 'no_current_stop') NOT NULL,
  verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (verification_id),
  KEY idx_student_pass_verifications_conductor_date (conductor_id, verified_at),
  KEY idx_student_pass_verifications_pass_date (student_pass_id, verified_at),
  CONSTRAINT fk_student_pass_verifications_pass
    FOREIGN KEY (student_pass_id) REFERENCES student_passes (student_pass_id)
    ON DELETE SET NULL,
  CONSTRAINT fk_student_pass_verifications_conductor
    FOREIGN KEY (conductor_id) REFERENCES conductors (conductor_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_student_pass_verifications_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS student_pass_applications (
  application_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  passenger_id BIGINT UNSIGNED NOT NULL,
  application_year SMALLINT UNSIGNED NOT NULL,
  institution_name VARCHAR(150) NOT NULL,
  legs JSON NOT NULL,
  student_id_image MEDIUMBLOB NULL,
  aadhaar_image MEDIUMBLOB NULL,
  college_document_image MEDIUMBLOB NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  pass_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_student_application_year (passenger_id, application_year),
  FOREIGN KEY (passenger_id) REFERENCES passengers(passenger_id) ON DELETE CASCADE,
  FOREIGN KEY (pass_id) REFERENCES student_passes(student_pass_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS concession_evidence (
  request_id BIGINT UNSIGNED PRIMARY KEY,
  evidence_name VARCHAR(100) NOT NULL,
  document_image MEDIUMBLOB NOT NULL,
  selfie_image MEDIUMBLOB NULL,
  FOREIGN KEY (request_id) REFERENCES concession_requests(request_id) ON DELETE CASCADE
) ENGINE=InnoDB;

