import {sessionAccount} from './auth.mjs';
import {issueTicket,assertStudentAvailable} from './checkout.mjs';
import {createFareQuote,FareQuoteError} from './fareQuote.mjs';

export async function assisted(request,path,sql,config) {
  if (path!=='/api/conductor/tickets/assisted' || request.method!=='POST') return null;
  const user=await sessionAccount(request,'conductor',sql,config);
  if (!user) throw new FareQuoteError('Please sign in as conductor.',401);
  const {studentPassPublicId,destinationStopSequence}=(await request.json().catch(()=>null))??{};
  if (typeof studentPassPublicId!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(studentPassPublicId)
      || !Number.isInteger(destinationStopSequence) || destinationStopSequence<1 || destinationStopSequence>32767)
    throw new FareQuoteError('Enter a valid student pass and destination.',400);
  try {
    return await sql.begin(async tx=>{
      const [trip]=await tx`SELECT t.trip_id,t.route_direction_id,t.current_stop_sequence,b.registration_number
        FROM bmtc.trips t JOIN bmtc.buses b USING(bus_id) WHERE t.conductor_id=${user.id}
        AND t.status='running' FOR UPDATE OF t`;
      if (!trip?.current_stop_sequence) throw new FareQuoteError('Set the current boarding stop before issuing a ticket.',409);
      const [pass]=await tx`SELECT sp.*, (a.application_id IS NOT NULL) AS annual_pass FROM bmtc.student_passes sp JOIN bmtc.passengers p USING(passenger_id)
        LEFT JOIN bmtc.student_pass_applications a ON a.pass_id=sp.student_pass_id AND a.status='approved'
        WHERE sp.pass_public_id=${studentPassPublicId.toLowerCase()} AND sp.status='verified' AND p.is_active
        AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN sp.valid_from AND sp.valid_until FOR UPDATE OF sp`;
      if (!pass || (!pass.annual_pass && pass.route_direction_id!==trip.route_direction_id))
        throw new FareQuoteError('This student pass is invalid for the active route direction.',422);
      if (!pass.annual_pass && pass.boarding_stop_sequence!==trip.current_stop_sequence)
        throw new FareQuoteError('Wrong starting point. Check the student pass boarding stop.',422);
      const quote=await createFareQuote({registrationNumber:trip.registration_number,passengerId:pass.passenger_id,
        destinationStopSequence,passengerCounts:[{category:'student',count:1}]},
        {executor:{execute:async(q,v)=>[await tx.unsafe(q,v)]}});
      if (Number(pass.student_pass_id)!==quote.ticketRecord.studentPassId || quote.fare.total!==0)
        throw new FareQuoteError('This student pass is no longer eligible.',422);
      await assertStudentAvailable(tx,quote.ticketRecord);
      const publicId=await issueTicket(tx,pass.passenger_id,quote,'not_required');
      return Response.json({message:'Assisted student ticket created.',publicId},{status:201});
    });
  } catch(error) {
    if (error.code==='23505') throw new FareQuoteError('This student pass already has a ticket for this trip.',409);
    throw error;
  }
}


