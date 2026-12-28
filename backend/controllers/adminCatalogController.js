import bcrypt from 'bcryptjs';
import { pool } from '../config/database.js';
import { createConductor } from '../models/Conductor.js';
import { normalizeConductorRegistration } from '../validators/conductorAuthValidation.js';
import { normalizeRouteCode } from '../validators/transitValidation.js';

function failure(error, res, next) {
  if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'This ID, email, route code or bus number already exists.' });
  return next(error);
}

export async function addConductor(req, res, next) {
  const { value, errors } = normalizeConductorRegistration(req.body || {});
  if (typeof req.body?.confirmPassword !== 'string') errors.push('Confirm your password.');
  if (errors.length) return res.status(400).json({ message: errors[0] });
  try {
    const passwordHash = await bcrypt.hash(value.password, 12);
    const id = await createConductor({ ...value, passwordHash });
    return res.status(201).json({ id, message: 'Conductor added successfully.' });
  } catch (error) { return failure(error, res, next); }
}

export function validateNewRoute(body = {}) {
  const { value, errors } = normalizeRouteCode(body.routeCode);
  const routeName = typeof body.routeName === 'string' ? body.routeName.trim() : '';
  const stops = Array.isArray(body.stops) ? body.stops.map(stop => typeof stop === 'string' ? stop.trim() : '') : [];
  if (!routeName || routeName.length > 100 || /[\u0000-\u001f]/.test(routeName)) errors.push('Enter a route name up to 100 characters.');
  if (stops.length < 2 || stops.length > 200 || stops.some(stop => !stop || stop.length > 255 || /[\u0000-\u001f]/.test(stop))) errors.push('Enter 2 to 200 stops, one per line.');
  if (!['city', 'extended'].includes(body.areaScope)) errors.push('Choose a route area.');
  if (body.shaktiEligible !== undefined && typeof body.shaktiEligible !== 'boolean') errors.push('Invalid Shakti route eligibility.');
  return { value: { ...value, routeName, stops, areaScope: body.areaScope, shaktiEligible: body.shaktiEligible === true }, errors };
}

export async function addRoute(req, res, next) {
  const { value, errors } = validateNewRoute(req.body || {});
  if (errors.length) return res.status(400).json({ message: errors[0] });
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    await connection.execute('INSERT INTO routes (route_code, route_name, area_scope, shakti_eligible, source_name) VALUES (?, ?, ?, ?, ?)', [value.routeCode, value.routeName, value.areaScope, value.shaktiEligible, 'admin']);
    for (const direction of ['Outbound', 'Inbound']) {
      const stops = direction === 'Outbound' ? value.stops : [...value.stops].reverse();
      const [result] = await connection.execute(
        'INSERT INTO route_directions (route_code, direction_name, route_description, source_stop_count) VALUES (?, ?, ?, ?)',
        [value.routeCode, direction, value.routeName, stops.length],
      );
      for (const [index, stop] of stops.entries()) {
        await connection.execute('INSERT INTO stops (stop_name) VALUES (?) ON DUPLICATE KEY UPDATE stop_name = VALUES(stop_name)', [stop]);
        const [[row]] = await connection.execute('SELECT stop_id FROM stops WHERE stop_name = ?', [stop]);
        await connection.execute('INSERT INTO route_stops (route_direction_id, stop_id, sequence_number) VALUES (?, ?, ?)', [result.insertId, row.stop_id, index + 1]);
      }
    }
    await connection.commit();
    return res.status(201).json({ message: 'Route added with outbound and inbound stops.' });
  } catch (error) {
    if (connection) await connection.rollback();
    return failure(error, res, next);
  } finally { connection?.release(); }
}

export async function addBus(req, res, next) {
  const registration = typeof req.body?.registrationNumber === 'string' ? req.body.registrationNumber.trim().toUpperCase() : '';
  const service = req.body?.serviceType;
  if (!/^KA-\d{2}-[A-Z]{1,3}-\d{4}$/.test(registration)) return res.status(400).json({ message: 'Enter a bus number such as KA-01-F-0000.' });
  if (!['ordinary', 'express', 'ac', 'vayu_vajra'].includes(service)) return res.status(400).json({ message: 'Choose a valid service type.' });
  try {
    const [result] = await pool.execute('INSERT INTO buses (registration_number, service_type) VALUES (?, ?)', [registration, service]);
    return res.status(201).json({ id: Number(result.insertId), message: 'Bus added successfully.' });
  } catch (error) { return failure(error, res, next); }
}

export async function listBusQrs(_req, res, next) {
  try {
    const [rows] = await pool.execute('SELECT registration_number FROM buses WHERE is_active = TRUE ORDER BY registration_number');
    return res.json({ buses: rows.map(row => ({ registrationNumber: row.registration_number, qrValue: `bmtc://bus/${encodeURIComponent(row.registration_number)}` })) });
  } catch (error) { return next(error); }
}
