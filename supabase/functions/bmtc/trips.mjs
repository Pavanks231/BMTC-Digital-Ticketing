import { sessionAccount } from './auth.mjs';
import { findConductorDashboard, returnDirection } from './dashboard.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const fail = (message,status=409) => Response.json({message},{status});
const unavailable = () => fail('Bus or conductor already has a trip, or the route is unavailable. Refresh the choices.');

async function options(sql) {
  const buses = await sql`SELECT bus_id,registration_number,service_type FROM bmtc.buses b
    WHERE is_active AND NOT EXISTS (SELECT 1 FROM bmtc.trips t WHERE t.bus_id=b.bus_id AND status='running')
    ORDER BY registration_number`;
  const routes = await sql`SELECT rd.route_direction_id,rd.route_code,r.route_name,rd.direction_name,
      rd.route_description,count(*) AS stops
    FROM bmtc.route_directions rd JOIN bmtc.routes r USING(route_code)
    JOIN bmtc.route_stops rs USING(route_direction_id)
    WHERE r.is_active GROUP BY rd.route_direction_id,r.route_name
    ORDER BY rd.route_code,rd.direction_name`;
  return Response.json({
    buses:buses.map(b=>({id:Number(b.bus_id),registrationNumber:b.registration_number,
      serviceType:b.service_type,available:true,activeTripCode:null})),
    routeDirections:routes.map(r=>({id:Number(r.route_direction_id),routeCode:r.route_code,
      routeName:r.route_name,direction:r.direction_name,description:r.route_description,stopCount:Number(r.stops)})),
  },{headers:{'Cache-Control':'no-store'}});
}

async function insertTrip(tx,owner,bus,direction,first) {
  await tx`INSERT INTO bmtc.trips(trip_code,bus_id,conductor_id,route_direction_id,
      current_stop_sequence,status,started_at,current_stop_updated_at)
    VALUES (${'TRIP-'+crypto.randomUUID().replaceAll('-','')},${bus},${owner},${direction},${first},'running',now(),now())`;
}

async function start(tx,owner,{busId,routeDirectionId}) {
  if (!positive(busId) || !positive(routeDirectionId)) return fail('Choose an available bus and route direction.',400);
  const [bus] = await tx`SELECT bus_id FROM bmtc.buses WHERE bus_id=${busId} AND is_active FOR UPDATE`;
  const [staff] = await tx`SELECT conductor_id FROM bmtc.conductors WHERE conductor_id=${owner} AND is_active FOR UPDATE`;
  if (!bus || !staff) return unavailable();
  const [first] = await tx`SELECT rs.sequence_number FROM bmtc.route_stops rs
    JOIN bmtc.route_directions rd USING(route_direction_id) JOIN bmtc.routes r USING(route_code)
    WHERE rd.route_direction_id=${routeDirectionId} AND r.is_active
    ORDER BY rs.sequence_number LIMIT 1 FOR SHARE OF r,rd,rs`;
  if (!first) return unavailable();
  // PostgreSQL's two partial unique indexes arbitrate competing starts.
  await insertTrip(tx,owner,busId,routeDirectionId,first.sequence_number);
}

async function changeStop(tx,owner,{sequenceNumber,tripId}) {
  if (!positive(sequenceNumber) || sequenceNumber>32767 || !positive(tripId))
    return fail('Choose a valid stop from the assigned route.',400);
  const [trip] = await tx`SELECT route_direction_id FROM bmtc.trips
    WHERE conductor_id=${owner} AND trip_id=${tripId} AND status='running' FOR UPDATE`;
  if (!trip) return fail('The active trip is no longer available.');
  const [updated] = await tx`UPDATE bmtc.trips SET current_stop_sequence=${sequenceNumber},
    current_stop_updated_at=now(),updated_at=now() WHERE trip_id=${tripId}
    AND EXISTS (SELECT 1 FROM bmtc.route_stops WHERE route_direction_id=${trip.route_direction_id}
      AND sequence_number=${sequenceNumber}) RETURNING trip_id`;
  if (!updated) return fail('That stop is not part of the assigned route.',422);
}

async function finish(tx,owner,id,{reverse}) {
  if (!positive(id) || typeof reverse!=='boolean') return fail('Choose a valid trip action.',400);
  // Reserve the bus before changing the running row, including during a reversal.
  const [bus] = await tx`SELECT b.bus_id,b.is_active FROM bmtc.trips t JOIN bmtc.buses b USING(bus_id)
    WHERE t.trip_id=${id} AND t.conductor_id=${owner} FOR UPDATE OF b`;
  if (!bus) return fail('Trip not found.',404);
  const [staff] = await tx`SELECT conductor_id FROM bmtc.conductors WHERE conductor_id=${owner} AND is_active FOR UPDATE`;
  if (!staff) return fail('This conductor account is inactive.',403);
  const [trip] = await tx`SELECT route_direction_id,current_stop_sequence FROM bmtc.trips
    WHERE trip_id=${id} AND conductor_id=${owner} AND status='running' FOR UPDATE`;
  if (!trip) return fail('This trip has already ended. Refresh the dashboard.');
  const [last] = await tx`SELECT sequence_number FROM bmtc.route_stops WHERE route_direction_id=${trip.route_direction_id}
    ORDER BY sequence_number DESC LIMIT 1`;
  if (!last || trip.current_stop_sequence!==last.sequence_number)
    return fail('Reach the last stop before ending or reversing this trip.');
  const next = reverse && bus.is_active && await returnDirection(tx,trip.route_direction_id);
  if (reverse && !next) return fail('A return route starting at this stop is unavailable.');
  await tx`UPDATE bmtc.trips SET status='completed',updated_at=now() WHERE trip_id=${id}`;
  if (next) await insertTrip(tx,owner,bus.bus_id,next.route_direction_id,next.sequence_number);
}

export async function conductorTrips(request,path,sql,config) {
  const user = await sessionAccount(request,'conductor',sql,config);
  if (!user) return fail('Please sign in as conductor.',401);
  if (path==='/api/conductor/trip-options' && request.method==='GET') return options(sql);
  const starting = path==='/api/conductor/trips' && request.method==='POST';
  const moving = path==='/api/conductor/trips/current-stop' && request.method==='PATCH';
  const end = request.method==='POST' && path.match(/^\/api\/conductor\/trips\/([1-9]\d*)\/end$/);
  if (!starting && !moving && !end) return fail('Unknown resource.',404);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')) return fail('Expected JSON.',415);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body!=='object' || Array.isArray(body)) return fail('Invalid trip data.',400);
  try {
    return await sql.begin(async tx=>{
      const error = starting ? await start(tx,user.id,body) : moving ? await changeStop(tx,user.id,body)
        : await finish(tx,user.id,Number(end[1]),body);
      if (error) return error;
      const dashboard = await findConductorDashboard(tx,user.id);
      if (!dashboard) throw Error('Inactive conductor');
      return Response.json({dashboard,message:moving?'Current stop updated.':undefined},{status:starting?201:200});
    });
  } catch (error) {
    if (error.code==='23505') return unavailable();
    throw error;
  }
}
