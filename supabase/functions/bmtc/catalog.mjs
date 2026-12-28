function toLikePattern(search) {
  const escaped = search.replace(/[\\%_]/g, (character) => `\\${character}`);
  return `%${escaped}%`;
}

export async function listActiveRoutes(sql, search = '') {
  const pattern = toLikePattern(search);
  const rows = await sql.unsafe(
    `SELECT r.route_code, r.route_name,
            rd.route_direction_id, rd.direction_name, rd.route_description,
            rd.source_stop_count, rd.trip_count, rd.first_trip, rd.last_trip
       FROM bmtc.routes r
       LEFT JOIN bmtc.route_directions rd ON rd.route_code = r.route_code
      WHERE r.is_active = TRUE
        AND ($1::text = '' OR r.route_code ILIKE $2 OR r.route_name ILIKE $2 OR EXISTS (
          SELECT 1
            FROM bmtc.route_directions search_rd
            JOIN bmtc.route_stops search_rs ON search_rs.route_direction_id = search_rd.route_direction_id
            JOIN bmtc.stops search_s ON search_s.stop_id = search_rs.stop_id
           WHERE search_rd.route_code = r.route_code AND search_s.stop_name ILIKE $2
        ))
      ORDER BY r.route_code ASC, rd.direction_name ASC`,
    [search, pattern],
  );

  const routeByCode = new Map();
  for (const row of rows) {
    let route = routeByCode.get(row.route_code);
    if (!route) {
      route = { routeCode: row.route_code, routeName: row.route_name, directions: [] };
      routeByCode.set(row.route_code, route);
    }
    if (row.route_direction_id) {
      route.directions.push({
        name: row.direction_name,
        description: row.route_description,
        stopCount: Number(row.source_stop_count),
        scheduledTrips: Number(row.trip_count),
        firstTrip: row.first_trip,
        lastTrip: row.last_trip,
      });
    }
  }
  return [...routeByCode.values()];
}

export async function findRouteDirection(sql, routeCode, direction) {
  const rows = await sql.unsafe(
    `SELECT r.route_code, r.route_name, r.source_name,
            rd.route_direction_id, rd.direction_name, rd.route_description,
            rd.source_stop_count, rd.trip_count, rd.first_trip, rd.last_trip
       FROM bmtc.routes r
       JOIN bmtc.route_directions rd ON rd.route_code = r.route_code
      WHERE r.route_code = $1 AND rd.direction_name = $2 AND r.is_active = TRUE
      LIMIT 1`,
    [routeCode, direction],
  );
  const row = rows[0];
  if (!row) return null;

  const stopRows = await sql.unsafe(
    `SELECT rs.sequence_number, rs.distance_from_previous_km, s.stop_name
       FROM bmtc.route_stops rs
       JOIN bmtc.stops s ON s.stop_id = rs.stop_id
      WHERE rs.route_direction_id = $1
      ORDER BY rs.sequence_number ASC`,
    [row.route_direction_id],
  );

  return {
    routeCode: row.route_code,
    routeName: row.route_name,
    source: row.source_name,
    direction: row.direction_name,
    description: row.route_description,
    scheduledTrips: Number(row.trip_count),
    firstTrip: row.first_trip,
    lastTrip: row.last_trip,
    stops: stopRows.map((stop) => ({
      sequence: Number(stop.sequence_number),
      name: stop.stop_name,
      distanceFromPreviousKm: stop.distance_from_previous_km === null
        ? null
        : Number(stop.distance_from_previous_km),
    })),
  };
}

export async function listActiveBuses(sql) {
  const rows = await sql.unsafe(
    `SELECT b.bus_id, b.registration_number,
            t.trip_code, t.status AS trip_status, t.current_stop_sequence,
            r.route_code, r.route_name, rd.direction_name,
            current_s.stop_name AS current_stop_name
       FROM bmtc.buses b
       LEFT JOIN bmtc.trips t ON t.trip_id = (
         SELECT assigned_trip.trip_id
           FROM bmtc.trips assigned_trip
          WHERE assigned_trip.bus_id = b.bus_id AND assigned_trip.status = 'running'
          ORDER BY assigned_trip.started_at DESC, assigned_trip.trip_id DESC
          LIMIT 1
       )
       LEFT JOIN bmtc.route_directions rd ON rd.route_direction_id = t.route_direction_id
       LEFT JOIN bmtc.routes r ON r.route_code = rd.route_code
       LEFT JOIN bmtc.route_stops current_rs
         ON current_rs.route_direction_id = t.route_direction_id
        AND current_rs.sequence_number = t.current_stop_sequence
       LEFT JOIN bmtc.stops current_s ON current_s.stop_id = current_rs.stop_id
      WHERE b.is_active = TRUE
      ORDER BY b.registration_number ASC`,
  );

  return rows.map((row) => ({
    id: Number(row.bus_id),
    registrationNumber: row.registration_number,
    staticQrValue: `bmtc://bus/${encodeURIComponent(row.registration_number)}`,
    status: row.trip_code ? 'running' : 'available',
    trip: row.trip_code ? {
      code: row.trip_code,
      routeCode: row.route_code,
      routeName: row.route_name,
      direction: row.direction_name,
      currentStop: row.current_stop_name,
    } : null,
  }));
}


import { normalizeRouteSearch, normalizeRouteCode, normalizeDirection } from './transitValidation.mjs';

export async function catalog(url, path, sql) {
  const invalid = errors => Response.json({message:errors[0], errors}, {status:400});
  if (path === '/api/transit/routes') {
    const q = url.searchParams.getAll('q');
    const {value, errors} = normalizeRouteSearch(q.length > 1 ? q : q[0]);
    if (errors.length) return invalid(errors);
    const routes = await listActiveRoutes(sql, value.search);
    return Response.json({routes,total:routes.length});
  }
  if (path === '/api/transit/buses') {
    const buses = await listActiveBuses(sql);
    return Response.json({buses,total:buses.length});
  }
  const match = path.match(/^\/api\/transit\/routes\/([^/]+)\/directions\/([^/]+)$/);
  if (!match) return Response.json({message:'Unknown resource.'},{status:404});
  const code = normalizeRouteCode(match[1]);
  const direction = normalizeDirection(match[2]);
  const errors = [...code.errors,...direction.errors];
  if (errors.length) return invalid(errors);
  const route = await findRouteDirection(sql,code.value.routeCode,direction.value.direction);
  return route ? Response.json({route}) : Response.json({message:'That route direction was not found.'},{status:404});
}
