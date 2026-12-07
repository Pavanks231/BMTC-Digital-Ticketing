import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConductorLogin, normalizeConductorRegistration } from '../validators/conductorAuthValidation.js';

test('conductor login normalizes an employee ID and preserves password case', () => {
  const result = normalizeConductorLogin({ identifier: 'demo-con-001', password: ' CaseSensitive ' });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, { identifier: 'DEMO-CON-001', password: ' CaseSensitive ' });
});

test('conductor login remains compatible with email-based demo sign-in', () => {
  const result = normalizeConductorLogin({ email: ' CONDUCTOR@example.test ', password: 'DemoPass!123' });
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.identifier, 'conductor@example.test');
});

test('conductor registration validates ID, email, and password', () => {
  const result = normalizeConductorRegistration({
    employeeNumber: ' new-con-42 ',
    fullName: '  New   Conductor ',
    email: ' NEW@example.test ',
    password: 'SafePass!123',
    confirmPassword: 'SafePass!123',
  });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, {
    employeeNumber: 'NEW-CON-42',
    fullName: 'New Conductor',
    email: 'new@example.test',
    password: 'SafePass!123',
    confirmPassword: 'SafePass!123',
  });
});

test('conductor registration rejects malformed employee IDs', () => {
  const result = normalizeConductorRegistration({ employeeNumber: '#', fullName: 'Rider', email: 'rider@example.test', password: 'SafePass!123' });
  assert.match(result.errors.join(' '), /conductor ID/);
});
