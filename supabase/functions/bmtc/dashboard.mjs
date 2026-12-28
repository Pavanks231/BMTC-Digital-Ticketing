export async function findConductorDashboard(sql, conductorId) {
  const rows = await sql.unsafe(
    `SELECT c.conductor_id, c.full_name, c.email,
            t.trip_id, t.trip_code, t.status AS trip_status, t.started_at,
            t.current_stop_updated_at,
            t.current_stop_sequence, b.registration_number,
            rd.route_direction_id, rd.direction_name, rd.route_description,
            r.route_code, r.route_name, s.stop_name AS current_stop_name
       FROM bmtc.conductors c
       LEFT JOIN bmtc.trips t
         ON t.conductor_id = c.conductor_id AND t.status = 'running'
       LEFT JOIN bmtc.buses b ON b.bus_id = t.bus_id
       LEFT JOIN bmtc.route_directions rd ON rd.route_direction_id = t.route_direction_id
       LEFT JOIN bmtc.routes r ON r.route_code = rd.route_code
       LEFT JOIN bmtc.route_stops current_rs
         ON current_rs.route_direction_id = t.route_direction_id
        AND current_rs.sequence_number = t.current_stop_sequence
       LEFT JOIN bmtc.stops s ON s.stop_id = current_rs.stop_id
      WHERE c.conductor_id = $1 AND c.is_active = TRUE
      ORDER BY t.started_at DESC
      LIMIT 1`,
    [conductorId],
  );
  const row = rows[0];
  if (!row) return null;

  const conductor = {
    id: Number(row.conductor_id),
    fullName: row.full_name,
    email: row.email,
  };
  if (!row.trip_id) return { conductor, trip: null };

  const stopRows = await sql.unsafe(
    `SELECT rs.sequence_number, s.stop_name
       FROM bmtc.route_stops rs
       JOIN bmtc.stops s ON s.stop_id = rs.stop_id
      WHERE rs.route_direction_id = $1
      ORDER BY rs.sequence_number ASC`,
    [row.route_direction_id],
  );
  const currentStopSequence = row.current_stop_sequence === null
    ? null
    : Number(row.current_stop_sequence);

  return {
    conductor,
    trip: {
      id: Number(row.trip_id),
      code: row.trip_code,
      status: row.trip_status,
      startedAt: row.started_at,
      busRegistrationNumber: row.registration_number,
      routeCode: row.route_code,
      routeName: row.route_name,
      direction: row.direction_name,
      canReverse: Boolean(await returnDirection(sql,row.route_direction_id)),
      description: row.route_description,
      currentStop: row.current_stop_name,
      currentStopSequence,
      currentStopUpdatedAt: row.current_stop_updated_at,
      stops: stopRows.map((stop) => ({
        sequence: Number(stop.sequence_number),
        name: stop.stop_name,
        isCurrent: Number(stop.sequence_number) === currentStopSequence,
      })),
    },
  };
}



export async function returnDirection(sql,directionId) {
  const [next] = await sql`SELECT back.route_direction_id,first_stop.sequence_number
    FROM bmtc.route_directions original
    JOIN bmtc.routes r ON r.route_code=original.route_code AND r.is_active
    JOIN bmtc.route_directions back ON back.route_code=original.route_code
      AND back.direction_name=CASE original.direction_name WHEN 'Outbound' THEN 'Inbound' WHEN 'Inbound' THEN 'Outbound' END
    JOIN LATERAL (SELECT stop_id,sequence_number FROM bmtc.route_stops
      WHERE route_direction_id=back.route_direction_id ORDER BY sequence_number LIMIT 1) first_stop ON true
    WHERE original.route_direction_id=${directionId} AND first_stop.stop_id=(
      SELECT stop_id FROM bmtc.route_stops WHERE route_direction_id=original.route_direction_id
      ORDER BY sequence_number DESC LIMIT 1)`;
  return next;
}
