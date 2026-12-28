export async function findBusBoardingInfo(registrationNumber, executor) {
  const [busRows] = await executor.execute(
    `SELECT bus_id, registration_number, service_type
       FROM bmtc.buses
      WHERE registration_number = $1 AND is_active = TRUE
      LIMIT 1`,
    [registrationNumber],
  );
  const bus = busRows[0];
  if (!bus) return null;

  const [tripRows] = await executor.execute(
    `SELECT t.trip_id, t.trip_code, t.status, t.current_stop_sequence, t.route_direction_id,
            r.route_code, r.route_name, r.area_scope, rd.direction_name, rd.route_description,
            current_s.stop_name AS boarding_stop
       FROM bmtc.trips t
       JOIN bmtc.route_directions rd ON rd.route_direction_id = t.route_direction_id
       JOIN bmtc.routes r ON r.route_code = rd.route_code
       LEFT JOIN bmtc.route_stops current_rs
         ON current_rs.route_direction_id = t.route_direction_id
        AND current_rs.sequence_number = t.current_stop_sequence
       LEFT JOIN bmtc.stops current_s ON current_s.stop_id = current_rs.stop_id
      WHERE t.bus_id = $1 AND t.status = 'running'
      ORDER BY t.started_at DESC, t.trip_id DESC
      LIMIT 1`,
    [bus.bus_id],
  );
  const trip = tripRows[0];
  const [stopRows] = trip
    ? await executor.execute(
      `SELECT rs.sequence_number, s.stop_name
         FROM bmtc.route_stops rs
         JOIN bmtc.stops s ON s.stop_id = rs.stop_id
        WHERE rs.route_direction_id = $1
        ORDER BY rs.sequence_number ASC`,
      [trip.route_direction_id],
    )
    : [[]];
  const currentStopSequence = trip?.current_stop_sequence === null
    ? null
    : trip ? Number(trip.current_stop_sequence) : null;
  const stops = stopRows.map((stop) => ({
    sequence: Number(stop.sequence_number),
    name: stop.stop_name,
  }));

  return {
    bus: { registrationNumber: bus.registration_number },
    bookingContext: trip ? {
      busId: Number(bus.bus_id),
      registrationNumber: bus.registration_number,
      tripId: Number(trip.trip_id),
      routeDirectionId: Number(trip.route_direction_id),
      boardingStopSequence: currentStopSequence,
    } : null,
    trip: trip ? {
      code: trip.trip_code,
      status: trip.status,
      routeCode: trip.route_code,
      routeName: trip.route_name,
      direction: trip.direction_name,
      description: trip.route_description,
      boardingStop: trip.boarding_stop,
      boardingStopSequence: currentStopSequence,
      destinations: currentStopSequence === null
        ? []
        : stops.filter((stop) => stop.sequence > currentStopSequence),
    } : null,
  };
}

export async function findBusFareQuoteContext(registrationNumber, executor, lockActiveTrip = false) {
  const [busRows] = await executor.execute(
    `SELECT bus_id, registration_number, service_type
       FROM bmtc.buses
      WHERE registration_number = $1 AND is_active = TRUE
      LIMIT 1`,
    [registrationNumber],
  );
  const bus = busRows[0];
  if (!bus) return null;

  const lockClause = lockActiveTrip ? '\n      FOR UPDATE OF t' : '';
  const [tripRows] = await executor.execute(
    `SELECT t.trip_id, t.trip_code, t.status, t.current_stop_sequence, t.route_direction_id,
            r.route_code, r.route_name, r.area_scope, r.shakti_eligible, rd.direction_name, rd.route_description
       FROM bmtc.trips t
       JOIN bmtc.route_directions rd ON rd.route_direction_id = t.route_direction_id
       JOIN bmtc.routes r ON r.route_code = rd.route_code
      WHERE t.bus_id = $1 AND t.status = 'running'
      ORDER BY t.started_at DESC, t.trip_id DESC
      LIMIT 1${lockClause}`,
    [bus.bus_id],
  );
  const trip = tripRows[0];
  if (!trip) return { bus, trip: null, stops: [] };

  const [stopRows] = await executor.execute(
    `SELECT rs.sequence_number, rs.distance_from_previous_km,
            rs.distance_from_start_km, rs.stop_id, s.stop_name, s.latitude, s.longitude
       FROM bmtc.route_stops rs
       JOIN bmtc.stops s ON s.stop_id = rs.stop_id
      WHERE rs.route_direction_id = $1
      ORDER BY rs.sequence_number ASC`,
    [trip.route_direction_id],
  );

  return {
    bus,
    trip: {
      id: Number(trip.trip_id),
      routeDirectionId: Number(trip.route_direction_id),
      areaScope: trip.area_scope,
      shaktiEligible: Boolean(trip.shakti_eligible),
      code: trip.trip_code,
      status: trip.status,
      currentStopSequence: trip.current_stop_sequence === null
        ? null
        : Number(trip.current_stop_sequence),
      routeCode: trip.route_code,
      routeName: trip.route_name,
      direction: trip.direction_name,
      description: trip.route_description,
    },
    stops: stopRows.map((stop) => ({
      sequence: Number(stop.sequence_number),
      name: stop.stop_name,
      distanceFromPreviousKm: stop.distance_from_previous_km === null
        ? null
        : Number(stop.distance_from_previous_km),
      distanceFromStartKm: stop.distance_from_start_km === null
        ? null
        : Number(stop.distance_from_start_km),
      id: Number(stop.stop_id),
      latitude: stop.latitude === null ? null : Number(stop.latitude),
      longitude: stop.longitude === null ? null : Number(stop.longitude),
    })),
  };
}

export async function findActiveOrdinaryFareRates(executor) {
  const [rows] = await executor.execute(
    `SELECT fs.fare_schedule_id, fs.schedule_code, fs.source_label, fs.effective_date_text,
            fs.source_status, fs.currency,
            fr.chargeable_stages, fr.distance_km,
            fr.adult_fare, fr.child_fare, fr.senior_fare
       FROM bmtc.fare_schedules fs
       LEFT JOIN bmtc.fare_rates fr ON fr.fare_schedule_id = fs.fare_schedule_id
      WHERE fs.fare_schedule_id = (
        SELECT active_schedule.fare_schedule_id
          FROM bmtc.fare_schedules active_schedule
         WHERE active_schedule.service_type = 'ordinary' AND active_schedule.is_active = TRUE
         ORDER BY active_schedule.fare_schedule_id DESC
         LIMIT 1
      )
      ORDER BY fr.chargeable_stages ASC`,
  );
  if (!rows.length) return null;
  const schedule = rows[0];
  return {
    schedule: {
      id: Number(schedule.fare_schedule_id),
      code: schedule.schedule_code,
      sourceLabel: schedule.source_label,
      effectiveDateText: schedule.effective_date_text,
      sourceStatus: schedule.source_status,
      currency: schedule.currency,
    },
    ratesByStage: new Map(rows.filter((row) => row.chargeable_stages !== null).map((row) => [
      Number(row.chargeable_stages),
      {
        adult: Number(row.adult_fare),
        child: Number(row.child_fare),
        senior: Number(row.senior_fare),
      },
    ])),
  };
}

export async function findCurrentVerifiedStudentPass(
  passengerId,
  routeCode,
  routeDirectionId,
  boardingStopSequence,
  executor,
) {
  const [rows] = await executor.execute(
    `SELECT sp.student_pass_id
       FROM bmtc.passengers p
       JOIN bmtc.student_passes sp ON sp.passenger_id = p.passenger_id
      WHERE p.passenger_id = $1 AND p.is_active = TRUE
        AND sp.status = 'verified'
        AND sp.route_code = $2
        AND sp.route_direction_id = $3
        AND sp.boarding_stop_sequence = $4
        AND NOT EXISTS (SELECT 1 FROM bmtc.student_pass_applications a WHERE a.pass_id=sp.student_pass_id)
        AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN sp.valid_from AND sp.valid_until
      ORDER BY sp.valid_until DESC, sp.student_pass_id DESC
      LIMIT 1`,
    [passengerId, routeCode, routeDirectionId, boardingStopSequence],
  );
  return rows[0] ? { id: Number(rows[0].student_pass_id) } : null;
}





export async function findRouteStudentPasses(passengerId, executor) {
  const [rows] = await executor.execute(
    `SELECT sp.student_pass_id,a.legs FROM bmtc.student_pass_applications a
     JOIN bmtc.student_passes sp ON sp.student_pass_id=a.pass_id
     JOIN bmtc.passengers p ON p.passenger_id=sp.passenger_id
     WHERE sp.passenger_id=$1 AND p.is_active AND a.status='approved' AND sp.status='verified'
     AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN sp.valid_from AND sp.valid_until
     ORDER BY sp.valid_until DESC,sp.student_pass_id DESC`,
    [passengerId],
  );
  return rows.map(row => ({
    id: Number(row.student_pass_id), legs: row.legs.map(leg => leg.stops.map(stop => stop.id)),
  }));
}
