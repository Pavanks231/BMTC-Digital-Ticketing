import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/database.js';
import { createAdminRunningTrip } from '../models/AdminTrips.js';
import { finishConductorTrip } from '../models/ConductorTrip.js';
import { findConductorDashboard } from '../models/Conductor.js';
import { addRoute } from '../controllers/adminCatalogController.js';

test('conductor bus reservation and return trips', { skip: process.env.BMTC_TRIP_DB_TEST !== '1' }, async (t) => {
  const db = await pool.getConnection();
  t.after(async () => { t.mock.restoreAll(); db.destroy(); await pool.end(); });
  for (const name of ['conductors', 'routes', 'route_directions', 'stops', 'route_stops', 'buses', 'trips']) {
    await db.query(`CREATE TEMPORARY TABLE trip_test_${name} LIKE ${name}`);
    await db.query(`CREATE TEMPORARY TABLE ${name} LIKE trip_test_${name}`);
  }
  t.mock.method(pool, 'execute', db.execute.bind(db));
  t.mock.method(pool, 'getConnection', async () => ({
    execute: db.execute.bind(db), beginTransaction: db.beginTransaction.bind(db),
    commit: db.commit.bind(db), rollback: db.rollback.bind(db), release() {},
  }));
  await db.query("INSERT INTO conductors (conductor_id, employee_number, full_name, email, password_hash) VALUES (1, 'TEST1', 'First', 'one@example.invalid', 'unused'), (2, 'TEST2', 'Second', 'two@example.invalid', 'unused')");
  await db.query("INSERT INTO buses (bus_id, registration_number) VALUES (1, 'KA-01-F-9001'), (2, 'KA-01-F-9002')");
  const response = { status(code) { this.code = code; return this; }, json() {} };
  await addRoute({ body: { routeCode: 'TEST', routeName: 'Temporary route', areaScope: 'city', stops: ['First stop', 'Last stop'] } }, response, error => { throw error; });
  assert.equal(response.code, 201);
  const [[direction]] = await db.query("SELECT route_direction_id FROM route_directions WHERE direction_name = 'Outbound'");
  const assignment = { busId: 1, conductorId: 1, routeDirectionId: Number(direction.route_direction_id) };
  const first = await createAdminRunningTrip(assignment);
  assert.equal(first.result, 'created');
  assert.equal((await createAdminRunningTrip({ ...assignment, conductorId: 2 })).result, 'bus_already_running');
  assert.equal((await createAdminRunningTrip({ ...assignment, busId: 2 })).result, 'conductor_already_running');
  assert.equal((await createAdminRunningTrip({ ...assignment, busId: 2, conductorId: 2 })).result, 'created');
  await assert.rejects(finishConductorTrip(1, first.trip.id, true), { status: 409 });
  await assert.rejects(finishConductorTrip(2, first.trip.id, true), { status: 404 });
  await db.execute('UPDATE trips SET current_stop_sequence = 2 WHERE trip_id = ?', [first.trip.id]);
  await finishConductorTrip(1, first.trip.id, true);
  const returning = await findConductorDashboard(1);
  assert.equal(returning.trip.direction, 'Inbound');
  assert.equal(returning.trip.currentStop, 'Last stop');
  assert.equal(returning.trip.busRegistrationNumber, first.trip.busRegistrationNumber);
  assert.notEqual(returning.trip.id, first.trip.id);
  await assert.rejects(finishConductorTrip(1, first.trip.id, true), { status: 409 });
  assert.equal((await createAdminRunningTrip({ ...assignment, conductorId: 2 })).result, 'bus_already_running');
  await db.execute('UPDATE trips SET current_stop_sequence = 2 WHERE trip_id = ?', [returning.trip.id]);
  await finishConductorTrip(1, returning.trip.id, false);
  assert.equal((await findConductorDashboard(1)).trip, null);
  assert.equal((await createAdminRunningTrip(assignment)).result, 'created');
});
