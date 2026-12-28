import { normalizeJourneyStops, resolveStudentJourney } from './studentJourney.mjs';
import { sessionAccount } from './auth.mjs';

const reply = (status, message) => Response.json({ message }, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function readJson(request, limit) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export function imageBytes(value) {
  if (typeof value !== 'string' || value.length > 1000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
    return bytes.length <= 750000 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? bytes : null;
  } catch { return null; }
}

const currentYear = () => Number(new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Kolkata', year: 'numeric',
}).format());

async function submit(request, sql, passengerId) {
  const { stopIds, institution, studentId, collegeDocument } = (await readJson(request, 2100000)) ?? {};
  const points = normalizeJourneyStops(stopIds);
  const studentImage = imageBytes(studentId);
  const collegeImage = imageBytes(collegeDocument);
  if (!studentImage || !collegeImage || typeof institution !== 'string' || !institution.trim()
    || institution.trim().length > 150 || !points) {
    return reply(400, 'Enter your institution, a start, one or two intermediate stops, an end, and a student ID and college proof as JPEG images under 750 KB each.');
  }
  const rows = await sql`SELECT rd.route_direction_id,rd.route_code,rd.direction_name,rs.sequence_number,s.stop_id,s.stop_name
    FROM bmtc.route_directions rd JOIN bmtc.routes r USING(route_code)
    JOIN bmtc.route_stops rs USING(route_direction_id) JOIN bmtc.stops s USING(stop_id)
    WHERE r.is_active AND rd.route_direction_id IN (SELECT route_direction_id FROM bmtc.route_stops
      WHERE stop_id IN (${points[0]},${points[1]},${points[2]},${points[3] ?? points[2]})
      GROUP BY route_direction_id HAVING COUNT(DISTINCT stop_id) >= 2)
    ORDER BY rd.route_direction_id,rs.sequence_number`;
  const approved = resolveStudentJourney(points, rows);
  if (!approved) return reply(422, 'No route connects those stops in that order. Choose different intermediate stops.');
  const [created] = await sql`INSERT INTO bmtc.student_pass_applications
    (passenger_id,application_year,institution_name,legs,student_id_image,college_document_image)
    VALUES (${passengerId},${currentYear()},${institution.trim()},${sql.json(approved)},${studentImage},${collegeImage})
    ON CONFLICT (passenger_id,application_year) DO NOTHING RETURNING application_id`;
  return created ? reply(201, 'Student pass application submitted.') : reply(409, 'You have already applied this year.');
}

async function review(request, sql, id) {
  const body = await readJson(request, 1024);
  if (typeof body?.approve !== 'boolean') return reply(400, 'Choose a review decision.');
  return sql.begin(async tx => {
    const [application] = await tx`SELECT passenger_id,application_year,institution_name,legs,status
      FROM bmtc.student_pass_applications WHERE application_id=${id} FOR UPDATE`;
    if (!application || application.status !== 'pending'
      || (body.approve && Number(application.application_year) !== currentYear())) {
      return reply(409, 'This application cannot be reviewed.');
    }
    let passId = null;
    if (body.approve) {
      const [first] = application.legs;
      const publicId = crypto.randomUUID();
      const [pass] = await tx`INSERT INTO bmtc.student_passes
        (passenger_id,pass_public_id,route_code,route_direction_id,boarding_stop_sequence,pass_number,
         institution_name,valid_from,valid_until,status,verified_at)
        VALUES (${application.passenger_id},${publicId},${first.routeCode},${first.directionId},
        ${first.from},${publicId},${application.institution_name},(now() AT TIME ZONE 'Asia/Kolkata')::date,
        make_date(${application.application_year},12,31),'verified',now()) RETURNING student_pass_id`;
      passId = pass.student_pass_id;
    }
    await tx`UPDATE bmtc.student_pass_applications SET status=${passId ? 'approved' : 'rejected'},
      pass_id=${passId},student_id_image=NULL,aadhaar_image=NULL,college_document_image=NULL WHERE application_id=${id}`;
    return new Response(null, { status: 204 });
  });
}

export async function studentApplications(request, path, sql, config) {
  const passenger = path === '/api/student-applications' && ['GET', 'POST'].includes(request.method);
  const stopCatalog = path === '/api/student-applications/stops' && request.method === 'GET';
  const queue = path === '/api/admin/student-applications' && request.method === 'GET';
  const document = request.method === 'GET' && path.match(/^\/api\/admin\/student-applications\/(\d+)\/documents\/(student|college|aadhaar)$/);
  const decision = request.method === 'POST' && path.match(/^\/api\/admin\/student-applications\/(\d+)\/review$/);
  if (!passenger && !stopCatalog && !queue && !document && !decision) return null;

  const user = await sessionAccount(request, (passenger || stopCatalog) ? 'passenger' : 'admin', sql, config);
  if (!user) return reply(401, 'Please sign in.');
  const headers = { 'Cache-Control': 'private, no-store' };
  if (stopCatalog) {
    const stops = await sql`SELECT DISTINCT s.stop_id::float8 AS id,s.stop_name AS name
      FROM bmtc.stops s JOIN bmtc.route_stops rs USING(stop_id) JOIN bmtc.route_directions rd USING(route_direction_id)
      JOIN bmtc.routes r USING(route_code) WHERE r.is_active ORDER BY name,id`;
    return Response.json({ stops }, { headers });
  }
  if (passenger) {
    if (request.method === 'POST') return submit(request, sql, user.id);
    const [application] = await sql`SELECT application_id,application_year,institution_name,legs,status,created_at
      FROM bmtc.student_pass_applications WHERE passenger_id=${user.id} AND application_year=${currentYear()}`;
    return Response.json({ application: application ?? null }, { headers });
  }
  if (queue) {
    const applications = await sql`SELECT application_id,application_year,institution_name,legs,a.status,a.created_at,p.full_name,(a.college_document_image IS NOT NULL) AS has_college_document
      FROM bmtc.student_pass_applications a JOIN bmtc.passengers p USING(passenger_id)
      ORDER BY (a.status='pending') DESC,application_id DESC LIMIT 100`;
    return Response.json({ applications }, { headers });
  }
  const id = Number((document || decision)[1]);
  if (!Number.isSafeInteger(id) || id < 1) return reply(404, 'Application not found.');
  if (decision) return review(request, sql, id);
  const [row] = await sql`SELECT CASE WHEN ${document[2]}='student' THEN student_id_image WHEN ${document[2]}='college' THEN college_document_image ELSE aadhaar_image END AS image
    FROM bmtc.student_pass_applications WHERE application_id=${id} AND status='pending'`;
  if (!row?.image) return reply(404, 'Document not found.');
  return new Response(row.image, {
    headers: { ...headers, 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' },
  });
}



