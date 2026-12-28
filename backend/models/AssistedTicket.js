export async function findConductorAssistedTripForUpdate(connection, conductorId) {
  const [rows] = await connection.execute(
    `SELECT t.trip_id, t.trip_code, t.bus_id, t.current_stop_sequence,
            t.route_direction_id, rd.route_code, rd.direction_name, b.registration_number
       FROM trips t
       JOIN buses b ON b.bus_id = t.bus_id
       JOIN route_directions rd ON rd.route_direction_id = t.route_direction_id
      WHERE t.conductor_id = ? AND t.status = 'running'
      ORDER BY t.started_at DESC, t.trip_id DESC
      LIMIT 1
      FOR UPDATE`,
    [conductorId],
  );
  const row = rows[0];
  return row ? {
    id: Number(row.trip_id),
    code: row.trip_code,
    busId: Number(row.bus_id),
    busRegistrationNumber: row.registration_number,
    currentStopSequence: row.current_stop_sequence === null
      ? null
      : Number(row.current_stop_sequence),
    routeDirectionId: Number(row.route_direction_id),
    routeCode: row.route_code,
    direction: row.direction_name,
  } : null;
}

export async function findStudentPassForAssistedTicket(connection, passPublicId) {
  const [rows] = await connection.execute(
    `SELECT sp.student_pass_id, sp.passenger_id, sp.route_code, pass_route.route_name,
            sp.route_direction_id, sp.boarding_stop_sequence,
            pass_direction.direction_name, starting_stop.stop_name AS starting_point,
            sp.status, (a.application_id IS NOT NULL) AS annual_pass,
            p.is_active AS passenger_is_active,
            (CURDATE() BETWEEN sp.valid_from AND sp.valid_until) AS pass_is_current
       FROM student_passes sp
       JOIN passengers p ON p.passenger_id = sp.passenger_id
       LEFT JOIN student_pass_applications a ON a.pass_id=sp.student_pass_id AND a.status='approved'
       LEFT JOIN routes pass_route ON pass_route.route_code = sp.route_code
       LEFT JOIN route_directions pass_direction ON pass_direction.route_direction_id = sp.route_direction_id
       LEFT JOIN route_stops starting_rs
         ON starting_rs.route_direction_id = sp.route_direction_id
        AND starting_rs.sequence_number = sp.boarding_stop_sequence
       LEFT JOIN stops starting_stop ON starting_stop.stop_id = starting_rs.stop_id
      WHERE sp.pass_public_id = ?
      LIMIT 1
      FOR UPDATE`,
    [passPublicId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.student_pass_id),
    passengerId: Number(row.passenger_id),
    annualPass: Boolean(row.annual_pass),
    routeCode: row.route_code,
    routeName: row.route_name,
    routeDirectionId: row.route_direction_id === null ? null : Number(row.route_direction_id),
    direction: row.direction_name,
    boardingStopSequence: Number(row.boarding_stop_sequence),
    startingPoint: row.starting_point,
    isValid: Boolean(row.passenger_is_active)
      && row.status === 'verified'
      && row.route_direction_id !== null
      && Boolean(row.starting_point)
      && Boolean(row.pass_is_current),
  };
}

