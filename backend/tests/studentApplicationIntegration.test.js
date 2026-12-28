import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { pool } from '../config/database.js';
import { adminCredentialVersion } from '../config/adminCredentials.js';
import studentApplications from '../routes/studentApplications.js';
import { determineStudentPassResult } from '../services/studentPassVerificationService.js';
import { findStudentPassForVerification } from '../models/StudentPassVerification.js';

test('student application, annual limit, private documents, approval and scanner rules in MySQL', {
  skip: process.env.BMTC_STUDENT_APPLICATION_DB_TEST !== '1',
}, async t => {
  const db = await pool.getConnection();
  t.after(async () => { t.mock.restoreAll(); db.destroy(); await pool.end(); });
  for (const table of ['passengers', 'routes', 'route_directions', 'stops', 'route_stops',
    'student_passes', 'student_pass_applications']) {
    await db.query('CREATE TEMPORARY TABLE fixture_' + table + ' LIKE ' + table);
    await db.query('CREATE TEMPORARY TABLE ' + table + ' LIKE fixture_' + table);
  }
  t.mock.method(pool, 'getConnection', async () => ({
    execute: db.execute.bind(db), beginTransaction: db.beginTransaction.bind(db),
    commit: db.commit.bind(db), rollback: db.rollback.bind(db), release() {},
  }));
  t.mock.method(pool, 'execute', db.execute.bind(db));
  t.mock.method(pool, 'query', db.query.bind(db));
  await db.query("INSERT INTO passengers (passenger_id,full_name,email,password_hash) VALUES (1,'Example Student','student@example.invalid','unused')");
  await db.query("INSERT INTO routes (route_code,route_name) VALUES ('T1','Test Route')");
  await db.query("INSERT INTO route_directions (route_direction_id,route_code,direction_name,route_description,source_stop_count) VALUES (1,'T1','Outbound','A to C',3)");
  await db.query("INSERT INTO stops (stop_id,stop_name) VALUES (1,'A'),(2,'B'),(3,'C')");
  await db.query("INSERT INTO route_stops (route_direction_id,stop_id,sequence_number) VALUES (1,1,1),(1,2,2),(1,3,3)");

  process.env.JWT_SECRET = 'test-session-key-for-local-integration';
  process.env.ADMIN_ID = 'TEST-ADMIN';
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash('disposable-test-password', 4);
  const passenger = jwt.sign({ role: 'passenger', sub: '1' }, process.env.JWT_SECRET);
  const admin = jwt.sign({
    role: 'admin', sub: process.env.ADMIN_ID,
    credentialVersion: adminCredentialVersion(process.env.ADMIN_PASSWORD_HASH),
  }, process.env.JWT_SECRET);
  const app = express().use(cookieParser()).use(studentApplications);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (path, cookie, body) => fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  const passengerCookie = 'bmtc_session=' + passenger;
  const adminCookie = 'bmtc_admin_session=' + admin;
  const image = Buffer.from([255, 216, 255, 217]).toString('base64');
  const application = {
    institution: 'Example College', studentId: image, collegeDocument: image,
    stopIds: [1, 2, 3],
  };
  const passengerPath = '/api/student-applications';
  const adminPath = '/api/admin/student-applications';
  assert.equal((await request(passengerPath, '', application)).status, 401);
  const submitted = await request(passengerPath, passengerCookie, application);
  assert.equal(submitted.status, 201, await submitted.text());
  assert.equal((await request(passengerPath, passengerCookie, application)).status, 409);
  assert.equal((await request(adminPath, passengerCookie)).status, 401);
  const { applications: [pending] } = await (await request(adminPath, adminCookie)).json();
  assert.equal(pending.status, 'pending');
  const path = adminPath + '/' + pending.application_id;
  assert.equal((await request(path + '/documents/college', passengerCookie)).status, 401);
  const document = await request(path + '/documents/college', adminCookie);
  assert.equal(document.status, 200);
  assert.equal(document.headers.get('cache-control'), 'private, no-store');
  assert.equal((await request(path + '/review', adminCookie, { approve: true })).status, 204);
  assert.equal((await request(path + '/review', adminCookie, { approve: true })).status, 409);
  assert.equal((await request(path + '/documents/college', adminCookie)).status, 404);
  const [[issued]] = await db.query('SELECT pass_public_id FROM student_passes');
  const pass = await findStudentPassForVerification(db, issued.pass_public_id);
  assert.deepEqual(pass.legs, [[1, 2, 3]]);
  const trip = { stopIds: [3, 2, 1], stopSequences: [1, 2, 3], currentStopSequence: 2 };
  assert.equal(determineStudentPassResult(trip, pass, pass.validFrom), 'accepted');
  assert.equal(determineStudentPassResult({ ...trip, stopIds: [3, 1] }, pass, pass.validFrom), 'wrong_starting_point');
});





