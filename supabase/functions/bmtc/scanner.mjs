import { findPassCoverage } from './studentPassCoverage.mjs';
import {sessionAccount} from './auth.mjs';
import {determineCommuterPassResult,RESULT_MESSAGES} from './passRules.mjs';
import {serializePass} from './passData.mjs';
import {loadPassengerTickets} from './ticketRead.mjs';

const kinds={
  tickets:['tickets','public_id','ticket_id','ticket_verifications'],
  passes:['commuter_passes','public_id','commuter_pass_id','commuter_pass_verifications'],
  'student-passes':['student_passes','pass_public_id','student_pass_id','student_pass_verifications'],
};
const messages={...RESULT_MESSAGES,already_used:'This ticket was already used.',wrong_trip:'This ticket belongs to another trip.',
  wrong_route:'This student pass is assigned to another route or direction.',wrong_starting_point:'Wrong starting point.',
  no_current_stop:'Set the current stop first.'};

export async function scanner(request,path,sql,config) {
  const match=path.match(/^\/api\/conductor\/(tickets|passes|student-passes)\/(verify|verification-history)$/);
  if (!match) return null;
  const [,kind,action]=match;
  const user=await sessionAccount(request,'conductor',sql,config);
  if (!user) return Response.json({message:'Please sign in as conductor.'},{status:401});
  const [table,publicColumn,idColumn,history]=kinds[kind];
  if (action==='verification-history' && request.method==='GET') {
    const verifications=await sql.unsafe(`SELECT verification_id::float8 AS id, result,
      upper(left(scanned_public_id,8)) AS reference, scanned_public_id AS "publicId",
      v.verified_at AS "verifiedAt",t.trip_code AS "tripCode" FROM bmtc.${history} v
      LEFT JOIN bmtc.trips t USING(trip_id) WHERE v.conductor_id=$1 ORDER BY verification_id DESC LIMIT 50`,[user.id]);
    return Response.json({verifications});
  }
  if (action!=='verify' || request.method!=='POST') return Response.json({message:'Method not allowed.'},{status:405});
  const body=await request.json().catch(()=>null);
  const id=typeof body?.publicId==='string'?body.publicId.toLowerCase():'';
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))
    return Response.json({message:'Invalid QR identifier.'},{status:400});
  return sql.begin(async tx=>{
    const [trip]=await tx`SELECT t.trip_id,t.trip_code,b.service_type,r.area_scope,d.route_code,d.direction_name,
      t.route_direction_id,t.current_stop_sequence,s.stop_name FROM bmtc.trips t JOIN bmtc.buses b USING(bus_id)
      JOIN bmtc.route_directions d USING(route_direction_id) JOIN bmtc.routes r USING(route_code)
      LEFT JOIN bmtc.route_stops rs ON rs.route_direction_id=t.route_direction_id AND rs.sequence_number=t.current_stop_sequence
      LEFT JOIN bmtc.stops s ON s.stop_id=rs.stop_id WHERE t.conductor_id=${user.id} AND t.status='running' FOR UPDATE OF t`;
    const [record]=await tx.unsafe(`SELECT rec.*,p.is_active AS owner_active FROM bmtc.${table} rec
      JOIN bmtc.passengers p USING(passenger_id) WHERE rec.${publicColumn}=$1 FOR UPDATE OF rec`,[id]);
    let result='accepted';
    let ticket,pass;
    if (!trip) result='no_active_trip';
    else if (!record) result='not_found';
    else if (!record.owner_active) result='not_valid';
    else if (kind==='tickets') {
      if (record.trip_id!==trip.trip_id) result='wrong_trip';
      else if (record.status==='used') result='already_used';
      else if (record.status!=='valid' || !['paid','not_required'].includes(record.payment_status) ||
        trip.current_stop_sequence<record.boarding_stop_sequence || trip.current_stop_sequence>=record.destination_stop_sequence) result='not_valid';
      else await tx`UPDATE bmtc.tickets SET status='used',used_at=now() WHERE ticket_id=${record.ticket_id}`;
      if (result==='accepted') {
        const [detail]=await loadPassengerTickets({execute:async(q,v)=>[await tx.unsafe(q,v)]},record.passenger_id,id);
        ticket={reference:detail.reference,tripCode:detail.trip.code,routeCode:detail.trip.routeCode,direction:detail.trip.direction,
          boardingStop:detail.boardingStop.name,destinationStop:detail.destinationStop.name,passengerCount:detail.fare.passengerCount,
          currency:detail.fare.currency,fareTotal:detail.fare.total};
      }
    } else {
      const date=value=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
      const validFrom=date(record.valid_from),validUntil=date(record.valid_until);
      if (kind==='passes') {
        pass={...serializePass({...record,valid_from:validFrom,valid_until:validUntil}),reference:id.slice(0,8).toUpperCase()};
        result=record.payment_status==='paid' ? determineCommuterPassResult({serviceType:trip.service_type,areaScope:trip.area_scope},pass) : 'not_valid';
      } else {
        const [assigned]=await tx`SELECT s.stop_name,d.direction_name FROM bmtc.route_stops rs
          JOIN bmtc.stops s USING(stop_id) JOIN bmtc.route_directions d USING(route_direction_id)
          WHERE route_direction_id=${record.route_direction_id} AND sequence_number=${record.boarding_stop_sequence}`;
        const [{today}]=await tx`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text AS today`;
        pass={reference:id.slice(0,8).toUpperCase(),routeCode:record.route_code,direction:assigned?.direction_name,
          startingPoint:assigned?.stop_name,validFrom,validUntil};
        const [application] = await tx`SELECT legs FROM bmtc.student_pass_applications
          WHERE pass_id=${record.student_pass_id} AND status='approved'`;
        if (record.status!=='verified' || (!assigned && !application)) result='not_valid';
        else if (today<validFrom) result='not_yet_valid';
        else if (today>validUntil) result='expired';
        else if (application) {
          const stops = await tx`SELECT stop_id,sequence_number FROM bmtc.route_stops
            WHERE route_direction_id=${trip.route_direction_id} ORDER BY sequence_number`;
          const boarding = stops.findIndex(stop => Number(stop.sequence_number) === Number(trip.current_stop_sequence));
          const legs = application.legs.map(leg => leg.stops.map(stop => stop.id));
          const ids = stops.map(stop => Number(stop.stop_id));
          if (boarding < 0) result='no_current_stop';
          else if (!ids.some((_, destination) => destination > boarding && findPassCoverage(legs, ids, boarding, destination))) {
            result='wrong_starting_point';
          }
        }
        else if (record.route_direction_id!==trip.route_direction_id || record.route_code!==trip.route_code) result='wrong_route';
        else if (trip.current_stop_sequence===null) result='no_current_stop';
        else if (trip.current_stop_sequence!==record.boarding_stop_sequence) result='wrong_starting_point';
      }
    }
    await tx.unsafe(`INSERT INTO bmtc.${history}(scanned_public_id,${idColumn},conductor_id,trip_id,result)
      VALUES ($1,$2,$3,$4,$5)`,[id,record?.[idColumn]??null,user.id,trip?.trip_id??null,result]);
    const message=result==='accepted'?'QR accepted.':messages[result]||'QR is not valid for this trip.';
    return Response.json({verification:{accepted:result==='accepted',result,message,ticket,pass,trip:trip&&{
      code:trip.trip_code,routeCode:trip.route_code,direction:trip.direction_name,currentStop:trip.stop_name,
      serviceType:trip.service_type,areaScope:trip.area_scope}}});
  });
}

