import {createHash,randomBytes} from 'node:crypto';
import {sessionAccount} from './auth.mjs';
import {findBusBoardingInfo} from './fareData.mjs';
import {createFareQuote} from './fareQuote.mjs';
import {normalizeFareQuote} from './fareValidation.mjs';

export const tokenHash = token=>createHash('sha256').update(token).digest('hex');
const fail = (status,message)=>Response.json({message},{status});

export async function boarding(request,path,sql,config) {
  const match = path.match(/^\/api\/transit\/buses\/([A-Za-z0-9._-]{1,32})\/(boarding|fare-quote)$/);
  if (!match) return null;
  const scan = match[2]==='boarding';
  if (request.method!==(scan?'GET':'POST')) return fail(405,'Method not allowed.');
  const user = await sessionAccount(request,'passenger',sql,config);
  if (!user) return fail(401,'Please sign in as passenger.');
  const registrationNumber = match[1].toUpperCase();
  return sql.begin(async tx=>{
    const executor={execute:async(query,values=[])=>[await tx.unsafe(query,values)]};
    if (scan) {
      const info=await findBusBoardingInfo(registrationNumber,executor);
      if (!info) return fail(404,'That bus is not active.');
      const {bookingContext, ...result}=info;
      if (!bookingContext?.boardingStopSequence) return fail(409,'This bus has no active boarding stop.');
      const bookingToken=randomBytes(32).toString('base64url');
      await tx`INSERT INTO bmtc.passenger_booking_scans(token_hash,passenger_id,bus_id,trip_id,route_direction_id,boarding_stop_sequence,expires_at)
        VALUES (${tokenHash(bookingToken)},${user.id},${bookingContext.busId},${bookingContext.tripId},
          ${bookingContext.routeDirectionId},${bookingContext.boardingStopSequence},now()+interval '10 minutes')`;
      return Response.json({...result,bookingToken},{headers:{'Cache-Control':'no-store'}});
    }
    const {value,errors}=normalizeFareQuote(await request.json().catch(()=>null));
    if (errors.length) return fail(400,errors[0]);
    const [reference]=await tx`SELECT bus_id,trip_id,route_direction_id,boarding_stop_sequence
      FROM bmtc.passenger_booking_scans scan WHERE token_hash=${tokenHash(value.bookingToken)} AND passenger_id=${user.id}
      AND consumed_at IS NULL AND expires_at>now()
      AND EXISTS (SELECT 1 FROM bmtc.trips t WHERE t.trip_id=scan.trip_id AND t.status='running'
        AND t.current_stop_sequence=scan.boarding_stop_sequence)`;
    if (!reference) return fail(409,'Scan the bus QR again.');
    const {ticketRecord,fareSchedule,...quote}=await createFareQuote({...value,registrationNumber,passengerId:user.id},{executor});
    if (Number(reference.bus_id)!==ticketRecord.busId || Number(reference.trip_id)!==ticketRecord.tripId ||
        Number(reference.route_direction_id)!==ticketRecord.routeDirectionId ||
        reference.boarding_stop_sequence!==ticketRecord.boardingStopSequence)
      return fail(409,'The bus or boarding stop changed after your scan. Scan again.');
    const {id,...schedule}=fareSchedule;
    return Response.json({quote:{...quote,fareSchedule:schedule}});
  });
}

