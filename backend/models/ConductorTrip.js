import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';

export async function finishConductorTrip(conductorId, tripId, reverse) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[reference]] = await db.execute('SELECT bus_id FROM trips WHERE trip_id = ? AND conductor_id = ?', [tripId, conductorId]);
    if (!reference) throw Object.assign(new Error('Trip not found.'), { status: 404 });
    // Match the start-trip lock order so a bus stays reserved during direction changes.
    await db.execute('SELECT bus_id FROM buses WHERE bus_id = ? FOR UPDATE', [reference.bus_id]);
    const [[conductor]] = await db.execute('SELECT conductor_id FROM conductors WHERE conductor_id = ? AND is_active = TRUE FOR UPDATE', [conductorId]);
    if (!conductor) throw Object.assign(new Error('This conductor account is inactive.'), { status: 403 });
    const [[trip]] = await db.execute(`SELECT t.*, rd.route_code, rd.direction_name
      FROM trips t JOIN route_directions rd USING (route_direction_id)
      WHERE t.trip_id = ? AND t.conductor_id = ? FOR UPDATE`, [tripId, conductorId]);
    if (trip.status !== 'running') throw Object.assign(new Error('This trip has already ended. Refresh the dashboard.'), { status: 409 });
    const [[last]] = await db.execute('SELECT sequence_number, stop_id FROM route_stops WHERE route_direction_id = ? ORDER BY sequence_number DESC LIMIT 1', [trip.route_direction_id]);
    if (!last || Number(trip.current_stop_sequence) !== Number(last.sequence_number)) {
      throw Object.assign(new Error('Reach the last stop before ending or reversing this trip.'), { status: 409 });
    }
    let returnRoute;
    if (reverse) {
      const direction = trip.direction_name === 'Outbound' ? 'Inbound' : 'Outbound';
      const [[route]] = await db.execute(`SELECT rd.route_direction_id FROM route_directions rd
        JOIN routes r USING (route_code) WHERE rd.route_code = ? AND rd.direction_name = ? AND r.is_active = TRUE`, [trip.route_code, direction]);
      if (route) {
        const [[first]] = await db.execute('SELECT stop_id, sequence_number FROM route_stops WHERE route_direction_id = ? ORDER BY sequence_number LIMIT 1', [route.route_direction_id]);
        if (first && Number(first.stop_id) === Number(last.stop_id)) returnRoute = { id: route.route_direction_id, first: first.sequence_number };
      }
      if (!returnRoute) throw Object.assign(new Error('A return route starting at this stop is unavailable.'), { status: 409 });
    }
    await db.execute("UPDATE trips SET status = 'completed', current_stop_updated_at = CURRENT_TIMESTAMP WHERE trip_id = ?", [tripId]);
    if (returnRoute) {
      await db.execute(`INSERT INTO trips (trip_code, bus_id, conductor_id, route_direction_id, current_stop_sequence, status, started_at, current_stop_updated_at)
        VALUES (?, ?, ?, ?, ?, 'running', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      ['TRIP-' + randomUUID().replaceAll('-', ''), trip.bus_id, conductorId, returnRoute.id, returnRoute.first]);
    }
    await db.commit();
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}
