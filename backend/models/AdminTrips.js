import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';

function toPublicTrip(row) {
  return {
    id: Number(row.trip_id),
    code: row.trip_code,
    busId: Number(row.bus_id),
    busRegistrationNumber: row.registration_number,
    conductorId: Number(row.conductor_id),
    conductorEmployeeNumber: row.employee_number,
    conductorName: row.conductor_name,
    routeDirectionId: Number(row.route_direction_id),
    routeCode: row.route_code,
    routeName: row.route_name,
    direction: row.direction_name,
    currentStopSequence: row.current_stop_sequence === null
      ? null
      : Number(row.current_stop_sequence),
    currentStop: row.current_stop_name,
    startedAt: row.started_at,
    staticQrValue: `bmtc://bus/${encodeURIComponent(row.registration_number)}`,
  };
}

const tripSummarySelect = `
  SELECT t.trip_id, t.trip_code, t.bus_id, t.conductor_id,
         t.route_direction_id, t.current_stop_sequence, t.started_at,
         b.registration_number,
         c.employee_number, c.full_name AS conductor_name,
         rd.route_code, r.route_name, rd.direction_name,
         s.stop_name AS current_stop_name
    FROM trips t
    JOIN buses b ON b.bus_id = t.bus_id
    JOIN conductors c ON c.conductor_id = t.conductor_id
    JOIN route_directions rd ON rd.route_direction_id = t.route_direction_id
    JOIN routes r ON r.route_code = rd.route_code
    LEFT JOIN route_stops current_rs
      ON current_rs.route_direction_id = t.route_direction_id
     AND current_rs.sequence_number = t.current_stop_sequence
    LEFT JOIN stops s ON s.stop_id = current_rs.stop_id`;

export async function getAdminTripOptions() {
  const [busRows, conductorRows, routeRows, runningRows] = await Promise.all([
    pool.execute(
      `SELECT bus_id, registration_number, service_type
         FROM buses
        WHERE is_active = TRUE
        ORDER BY registration_number ASC`,
    ).then(([rows]) => rows),
    pool.execute(
      `SELECT conductor_id, employee_number, full_name
         FROM conductors
        WHERE is_active = TRUE
        ORDER BY full_name ASC, employee_number ASC`,
    ).then(([rows]) => rows),
    pool.execute(
      `SELECT rd.route_direction_id, rd.route_code, rd.direction_name,
              rd.route_description, r.route_name,
              (SELECT COUNT(*)
                 FROM route_stops rs
                WHERE rs.route_direction_id = rd.route_direction_id) AS stop_count
         FROM route_directions rd
         JOIN routes r ON r.route_code = rd.route_code
        WHERE r.is_active = TRUE
          AND EXISTS (
            SELECT 1 FROM route_stops rs
             WHERE rs.route_direction_id = rd.route_direction_id
          )
        ORDER BY rd.route_code ASC, rd.direction_name ASC`,
    ).then(([rows]) => rows),
    pool.execute(
      `SELECT bus_id, conductor_id, trip_code
         FROM trips
        WHERE status = 'running'`,
    ).then(([rows]) => rows),
  ]);

  const runningByBus = new Map();
  const runningByConductor = new Map();
  for (const trip of runningRows) {
    runningByBus.set(Number(trip.bus_id), trip.trip_code);
    runningByConductor.set(Number(trip.conductor_id), trip.trip_code);
  }

  return {
    buses: busRows.map((bus) => {
      const activeTripCode = runningByBus.get(Number(bus.bus_id)) || null;
      return {
        id: Number(bus.bus_id),
        registrationNumber: bus.registration_number,
        serviceType: bus.service_type,
        available: !activeTripCode,
        activeTripCode,
      };
    }),
    conductors: conductorRows.map((conductor) => {
      const activeTripCode = runningByConductor.get(Number(conductor.conductor_id)) || null;
      return {
        id: Number(conductor.conductor_id),
        employeeNumber: conductor.employee_number,
        fullName: conductor.full_name,
        available: !activeTripCode,
        activeTripCode,
      };
    }),
    routeDirections: routeRows.map((route) => ({
      id: Number(route.route_direction_id),
      routeCode: route.route_code,
      routeName: route.route_name,
      direction: route.direction_name,
      description: route.route_description,
      stopCount: Number(route.stop_count),
    })),
  };
}

export async function listAdminRunningTrips() {
  const [rows] = await pool.execute(
    `${tripSummarySelect}
      WHERE t.status = 'running'
      ORDER BY t.started_at DESC, t.trip_id DESC`,
  );
  return rows.map(toPublicTrip);
}

async function findTripSummary(executor, tripId) {
  const [rows] = await executor.execute(
    `${tripSummarySelect}
      WHERE t.trip_id = ?
      LIMIT 1`,
    [tripId],
  );
  return rows[0] ? toPublicTrip(rows[0]) : null;
}

export async function createAdminRunningTrip({ busId, conductorId, routeDirectionId }) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [busRows] = await connection.execute(
      `SELECT bus_id, registration_number
         FROM buses
        WHERE bus_id = ? AND is_active = TRUE
        LIMIT 1 FOR UPDATE`,
      [busId],
    );
    if (!busRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'bus_not_available' };
    }

    const [conductorRows] = await connection.execute(
      `SELECT conductor_id, employee_number, full_name
         FROM conductors
        WHERE conductor_id = ? AND is_active = TRUE
        LIMIT 1 FOR UPDATE`,
      [conductorId],
    );
    if (!conductorRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'conductor_not_available' };
    }

    const [runningRows] = await connection.execute(
      `SELECT trip_id, trip_code, bus_id, conductor_id
         FROM trips
        WHERE status = 'running' AND (bus_id = ? OR conductor_id = ?)
        LIMIT 2 FOR UPDATE`,
      [busId, conductorId],
    );
    const busTrip = runningRows.find((trip) => Number(trip.bus_id) === busId);
    if (busTrip) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'bus_already_running', tripCode: busTrip.trip_code };
    }
    const conductorTrip = runningRows.find((trip) => Number(trip.conductor_id) === conductorId);
    if (conductorTrip) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'conductor_already_running', tripCode: conductorTrip.trip_code };
    }

    const [routeRows] = await connection.execute(
      `SELECT rd.route_direction_id, rd.route_code, rd.direction_name,
              r.route_name
         FROM route_directions rd
         JOIN routes r ON r.route_code = rd.route_code
        WHERE rd.route_direction_id = ? AND r.is_active = TRUE
        LIMIT 1 FOR UPDATE`,
      [routeDirectionId],
    );
    if (!routeRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'route_not_available' };
    }

    const [stopRows] = await connection.execute(
      `SELECT rs.sequence_number, s.stop_name
         FROM route_stops rs
         JOIN stops s ON s.stop_id = rs.stop_id
        WHERE rs.route_direction_id = ?
        ORDER BY rs.sequence_number ASC
        LIMIT 1 FOR UPDATE`,
      [routeDirectionId],
    );
    if (!stopRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'route_has_no_stops' };
    }

    const tripCode = `TRIP-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const [insertResult] = await connection.execute(
      `INSERT INTO trips
         (trip_code, bus_id, conductor_id, route_direction_id,
          current_stop_sequence, status, started_at, current_stop_updated_at)
       VALUES (?, ?, ?, ?, ?, 'running', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [tripCode, busId, conductorId, routeDirectionId, Number(stopRows[0].sequence_number)],
    );
    const trip = await findTripSummary(connection, Number(insertResult.insertId));

    await connection.commit();
    transactionStarted = false;
    return { result: 'created', trip };
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch { /* Preserve the original database error. */ }
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function completeAdminRunningTrip(tripId) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [tripRows] = await connection.execute(
      `SELECT trip_id, status
         FROM trips
        WHERE trip_id = ?
        LIMIT 1 FOR UPDATE`,
      [tripId],
    );
    if (!tripRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'trip_not_found' };
    }
    if (tripRows[0].status !== 'running') {
      await connection.rollback();
      transactionStarted = false;
      return { result: 'trip_not_running' };
    }

    await connection.execute(
      `UPDATE trips
          SET status = 'completed', current_stop_updated_at = CURRENT_TIMESTAMP
        WHERE trip_id = ? AND status = 'running'`,
      [tripId],
    );
    await connection.commit();
    transactionStarted = false;
    return { result: 'completed' };
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch { /* Preserve the original database error. */ }
    }
    throw error;
  } finally {
    connection.release();
  }
}
