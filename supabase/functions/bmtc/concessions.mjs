import { imageBytes, readJson } from './studentApplications.mjs';
import {sessionAccount} from './auth.mjs';

const reply = (status,message) => Response.json({message},{status});
export async function concessions(request,path,sql,config) {
  const submit = path === '/api/passes/concession-requests' && request.method === 'POST';
  const list = path === '/api/admin/concession-requests' && request.method === 'GET';
  const review = request.method === 'POST' && path.match(/^\/api\/admin\/concession-requests\/(\d+)\/review$/);
  const evidenceUpload = path === '/api/passes/concession-evidence' && request.method === 'POST';
  const evidenceView = request.method === 'GET' && path.match(/^\/api\/admin\/concession-requests\/(\d+)\/evidence\/(document|selfie)$/);
  if (!submit && !list && !review && !evidenceUpload && !evidenceView) return null;
  const user = await sessionAccount(request,(submit || evidenceUpload) ? 'passenger' : 'admin',sql,config);
  if (!user) return reply(401,'Please sign in.');
  if (evidenceView) {
    const id = Number(evidenceView[1]);
    if (!Number.isSafeInteger(id) || id < 1) return reply(404, 'Evidence not found.');
    const [row] = await sql`SELECT CASE WHEN ${evidenceView[2]}='selfie' THEN selfie_image ELSE document_image END AS image
      FROM bmtc.concession_evidence JOIN bmtc.concession_requests USING(request_id)
      WHERE request_id=${id} AND status='pending'`;
    if (!row?.image) return reply(404, 'Evidence not found.');
    return new Response(row.image, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  }
  if (evidenceUpload) {
    const { concession, name, dateOfBirth, document, selfie } = (await readJson(request, 2100000)) ?? {};
    const senior = concession === 'senior_citizen';
    const doc = imageBytes(document);
    const photo = senior ? null : imageBytes(selfie);
    const birth = senior && typeof dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
      ? new Date(dateOfBirth) : null;
    if (!['senior_citizen','shakti'].includes(concession) || typeof name !== 'string'
      || !name.trim() || name.trim().length > 100 || !doc || (!senior && !photo)
      || (senior && (!birth || !Number.isFinite(+birth) || birth.toISOString().slice(0,10) !== dateOfBirth || dateOfBirth < '1900-01-01'))) {
      return reply(400, 'Enter the document name and provide the required JPEG evidence.');
    }
    return sql.begin(async tx => {
      await tx`SELECT passenger_id FROM bmtc.passengers WHERE passenger_id=${user.id} FOR UPDATE`;
      const [eligible] = await tx`SELECT 1 FROM bmtc.passenger_concessions WHERE passenger_id=${user.id}
        AND concession=${concession} AND verified_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date`;
      if (eligible) return reply(409, 'Your verification is still active.');
      const [pending] = await tx`SELECT 1 FROM bmtc.concession_requests WHERE passenger_id=${user.id}
        AND concession=${concession} AND status='pending'`;
      if (pending) return reply(409, 'An application is already pending.');
      if (senior) {
        const [{ eligible_age }] = await tx`SELECT ${dateOfBirth}::date <= (now() AT TIME ZONE 'Asia/Kolkata')::date - interval '60 years' AS eligible_age`;
        if (!eligible_age) return reply(422, 'The passenger must be at least 60 years old.');
      }
      const reference = 'DOCUMENT-' + crypto.randomUUID();
      const [request] = await tx`INSERT INTO bmtc.concession_requests(passenger_id,concession,demo_reference,date_of_birth)
        VALUES (${user.id},${concession},${reference},${senior ? dateOfBirth : null}) RETURNING request_id`;
      await tx`INSERT INTO bmtc.concession_evidence VALUES (${request.request_id},${name.trim()},${doc},${photo})`;
      return Response.json({ status: 'pending' }, { status: 202 });
    });
  }
  if (list) {
    const requests = await sql`SELECT request_id::float8 AS id, concession, demo_reference AS "demoReference",
      cr.date_of_birth::text AS "dateOfBirth", full_name AS "fullName", email, cr.created_at AS "createdAt",
      e.evidence_name AS "evidenceName", (e.request_id IS NOT NULL) AS "hasEvidence",
      extract(year FROM age((now() AT TIME ZONE 'Asia/Kolkata')::date,cr.date_of_birth))::int AS age
      FROM bmtc.concession_requests cr JOIN bmtc.passengers p USING(passenger_id)
      LEFT JOIN bmtc.concession_evidence e USING(request_id)
      WHERE status='pending' ORDER BY cr.created_at,request_id LIMIT 100`;
    return Response.json({requests});
  }
  const body = await request.json().catch(()=>null);
  if (submit) {
    const {concession,demoReference,dateOfBirth} = body ?? {};
    const isSenior = concession==='senior_citizen';
    const birth = typeof dateOfBirth==='string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) ? new Date(dateOfBirth) : null;
    if (!['senior_citizen','shakti'].includes(concession) || typeof demoReference!=='string' ||
        !/^DEMO-[A-Za-z0-9-]{6,50}$/.test(demoReference) ||
        (isSenior && (!birth || !Number.isFinite(+birth) || birth.toISOString().slice(0,10)!==dateOfBirth ||
          dateOfBirth<'1900-01-01' || birth>new Date())))
      return reply(400,'Enter a synthetic DEMO reference and valid details.');
    return sql.begin(async tx=>{
      await tx`SELECT passenger_id FROM bmtc.passengers WHERE passenger_id=${user.id} FOR UPDATE`;
      const [approved] = await tx`SELECT 1 FROM bmtc.passenger_concessions WHERE passenger_id=${user.id}
        AND concession=${concession} AND verified_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date`;
      if (!approved) await tx`INSERT INTO bmtc.concession_requests(passenger_id,concession,demo_reference,date_of_birth)
        VALUES (${user.id},${concession},${demoReference.toUpperCase()},${isSenior?dateOfBirth:null}) ON CONFLICT DO NOTHING`;
      return Response.json({status:approved?'approved':'pending'},{status:202});
    });
  }
  const id = Number(review[1]);
  if (!Number.isSafeInteger(id) || id<1 || typeof body?.approve!=='boolean' ||
      (body.approve && body.evidenceReviewed!==true)) return reply(400,'Choose a valid review decision and confirm the evidence.');
  return sql.begin(async tx=>{
    const [row] = await tx`SELECT passenger_id,concession,demo_reference,
      date_of_birth <= (now() AT TIME ZONE 'Asia/Kolkata')::date - interval '60 years' AS age_ok
      FROM bmtc.concession_requests WHERE request_id=${id} AND status='pending' FOR UPDATE`;
    if (!row) return reply(409,'This request was already reviewed.');
    if (body.approve) {
      if (row.concession==='senior_citizen' && !row.age_ok) return reply(422,'Passenger must be at least 60 years old.');
      await tx`INSERT INTO bmtc.demo_identity_claims VALUES (${row.demo_reference},${row.passenger_id}) ON CONFLICT DO NOTHING`;
      const [owner] = await tx`SELECT passenger_id FROM bmtc.demo_identity_claims WHERE demo_reference=${row.demo_reference}`;
      if (owner.passenger_id!==row.passenger_id) return reply(409,'This demo identity is linked to another account.');
      await tx`INSERT INTO bmtc.passenger_concessions(passenger_id,concession,verified_until)
        VALUES (${row.passenger_id},${row.concession},(now() AT TIME ZONE 'Asia/Kolkata')::date + interval '1 year')
        ON CONFLICT(passenger_id,concession) DO UPDATE SET verified_until=excluded.verified_until`;
    }
    const status = body.approve?'approved':'rejected';
    await tx`UPDATE bmtc.concession_requests SET status=${status},reviewed_at=now() WHERE request_id=${id}`;
    await tx`DELETE FROM bmtc.concession_evidence WHERE request_id=${id}`;
    return Response.json({status});
  });
}


