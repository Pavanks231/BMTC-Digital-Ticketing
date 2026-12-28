import {createHash} from 'node:crypto';
import {sessionAccount} from './auth.mjs';
export async function findCurrentStudentPass(passengerId, executor) {
  const [rows] = await executor.execute(
    `SELECT sp.pass_public_id, sp.pass_number, sp.institution_name,
            sp.valid_from, sp.valid_until,
            r.route_code, r.route_name, rd.direction_name,
            sp.boarding_stop_sequence, start_stop.stop_name AS starting_point
       FROM bmtc.student_passes sp
       JOIN bmtc.passengers p ON p.passenger_id = sp.passenger_id
       JOIN bmtc.routes r ON r.route_code = sp.route_code
       LEFT JOIN bmtc.route_directions rd ON rd.route_direction_id = sp.route_direction_id
       LEFT JOIN bmtc.route_stops start_rs
         ON start_rs.route_direction_id = sp.route_direction_id
        AND start_rs.sequence_number = sp.boarding_stop_sequence
       LEFT JOIN bmtc.stops start_stop ON start_stop.stop_id = start_rs.stop_id
      WHERE sp.passenger_id = $1 AND p.is_active = TRUE
        AND sp.status = 'verified'
        AND sp.route_direction_id IS NOT NULL
        AND start_stop.stop_name IS NOT NULL
        AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN sp.valid_from AND sp.valid_until
        AND r.is_active = TRUE
      ORDER BY sp.valid_until DESC, sp.student_pass_id DESC
      LIMIT 1`,
    [passengerId],
  );

  const row = rows[0];
  return row ? {
    publicId: row.pass_public_id,
    passNumber: row.pass_number,
    institutionName: row.institution_name,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    routeCode: row.route_code,
    routeName: row.route_name,
    direction: row.direction_name,
    startingPoint: row.starting_point,
    boardingStopSequence: Number(row.boarding_stop_sequence),
  } : null;
}


export async function studentPass(request,path,sql,config) {
  const link=path==='/api/student-passes/link' && request.method==='POST';
  if (!link && !(path==='/api/student-passes/current' && request.method==='GET')) return null;
  const user=await sessionAccount(request,'passenger',sql,config);
  if (!user) return Response.json({message:'Please sign in.'},{status:401});
  return sql.begin(async tx=>{
    if (link) {
      const body=await request.json().catch(()=>null);
      if (!/^[A-Za-z0-9-]{4,40}$/.test(typeof body?.passNumber==='string'?body.passNumber:'') ||
          !/^[A-Za-z0-9_-]{16,64}$/.test(typeof body?.activationKey==='string'?body.activationKey:''))
        return Response.json({message:'Enter a valid pass number and activation key.'},{status:400});
      const hash=createHash('sha256').update(body.activationKey).digest('hex');
      const [key]=await tx`UPDATE bmtc.student_pass_activation_keys k SET status='claimed',
        claimed_passenger_id=${user.id},claimed_at=now()
        WHERE pass_number=${body.passNumber} AND activation_key_hash=${hash} AND status='available'
        AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN valid_from AND valid_until
        AND EXISTS(SELECT 1 FROM bmtc.route_directions d JOIN bmtc.routes r USING(route_code)
          JOIN bmtc.route_stops s USING(route_direction_id) WHERE r.is_active AND d.route_code=k.route_code
          AND d.route_direction_id=k.route_direction_id AND s.sequence_number=k.boarding_stop_sequence)
        RETURNING activation_key_id`;
      if (!key) return Response.json({message:'Pass or activation key is invalid, expired, or already used.'},{status:400});
      await tx`INSERT INTO bmtc.student_passes(passenger_id,pass_public_id,route_code,route_direction_id,
        boarding_stop_sequence,pass_number,institution_name,valid_from,valid_until,status,verification_source,verified_at)
        SELECT ${user.id},gen_random_uuid()::text,route_code,route_direction_id,boarding_stop_sequence,
          pass_number,institution_name,valid_from,valid_until,'verified','activation_key',now()
        FROM bmtc.student_pass_activation_keys WHERE activation_key_id=${key.activation_key_id}`;
    }
    const pass=await findCurrentStudentPass(user.id,{execute:async(q,v)=>[await tx.unsafe(q,v)]});
    return Response.json({pass:pass?{...pass,qrValue:'bmtc://student-pass/'+pass.publicId}:null},{status:link?201:200});
  });
}
