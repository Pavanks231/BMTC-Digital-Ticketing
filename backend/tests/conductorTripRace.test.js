import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { pool } from '../config/database.js';
import { addRoute } from '../controllers/adminCatalogController.js';
import { createAdminRunningTrip } from '../models/AdminTrips.js';

test('simultaneous requests on separate MySQL connections reserve one bus once', {
  skip: process.env.BMTC_BUS_RACE_DB_TEST !== '1',
}, async t => {
  const name = 'bmtc_race_test_' + randomBytes(8).toString('hex');
  const credentials = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  };
  const db = await mysql.createConnection({ ...credentials, multipleStatements: true });
  let testPool;
  let created = false;
  t.after(async () => {
    t.mock.restoreAll();
    if (testPool) await testPool.end();
    try {
      if (created) await db.query('DROP DATABASE ' + name);
    } finally {
      await db.end();
      await pool.end();
    }
  });
  await db.query('CREATE DATABASE ' + name + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
  created = true;
  const schema = await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8');
  await db.query(schema.replaceAll('bmtc_ticketing', name));
  testPool = mysql.createPool({ ...credentials, database: name });
  t.mock.method(pool, 'getConnection', testPool.getConnection.bind(testPool));
  t.mock.method(pool, 'execute', testPool.execute.bind(testPool));
  await db.query("INSERT INTO conductors (conductor_id, employee_number, full_name, email, password_hash) VALUES (1,'RACE1','Test One','one@example.invalid','unused'),(2,'RACE2','Test Two','two@example.invalid','unused')");
  await db.query("INSERT INTO buses (bus_id, registration_number) VALUES (1,'KA-01-F-9001')");
  const response = { status(code) { this.code = code; return this; }, json() {} };
  await addRoute({ body: { routeCode: 'RACE', routeName: 'Test Route', areaScope: 'city', stops: ['First Stop', 'Last Stop'] } }, response, error => { throw error; });
  assert.equal(response.code, 201);
  const [[direction]] = await db.query("SELECT route_direction_id FROM route_directions WHERE direction_name='Outbound'");
  const routeDirectionId = Number(direction.route_direction_id);
  const results = await Promise.all([1, 2].map(conductorId => createAdminRunningTrip({ busId: 1, conductorId, routeDirectionId })));
  assert.deepEqual(results.map(result => result.result).sort(), ['bus_already_running', 'created']);
  const [[running]] = await db.query("SELECT COUNT(*) AS total FROM trips WHERE bus_id=1 AND status='running'");
  assert.equal(Number(running.total), 1);
});
