import { normalizeJourneyStops, resolveStudentJourney } from '../services/studentJourney.js';
import { randomUUID } from 'node:crypto';
import { Router, json } from 'express';
import { pool } from '../config/database.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requirePassenger } from '../middleware/requirePassenger.js';

const router = Router();
const projection = 'application_id, application_year, institution_name, legs, status, student_pass_applications.created_at';
const year = () => Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));

function imageBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length <= 750000 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? bytes : null;
}

router.get('/api/student-applications/stops', requirePassenger, async (_req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT DISTINCT s.stop_id AS id, s.stop_name AS name FROM stops s JOIN route_stops rs USING(stop_id) JOIN route_directions rd USING(route_direction_id) JOIN routes r USING(route_code) WHERE r.is_active ORDER BY name, id');
    res.json({ stops: rows.map(stop => ({ ...stop, id: Number(stop.id) })) });
  } catch (error) { next(error); }
});

router.get('/api/student-applications', requirePassenger, async (req, res, next) => {
  try {
    const [[application]] = await pool.execute(
      'SELECT ' + projection + ' FROM student_pass_applications WHERE passenger_id=? AND application_year=?',
      [req.auth.passengerId, year()],
    );
    res.json({ application: application || null });
  } catch (error) { next(error); }
});

router.post('/api/student-applications', requirePassenger, json({ limit: '2100kb' }), async (req, res, next) => {
  const { stopIds, institution, studentId, collegeDocument } = req.body ?? {};
  const points = normalizeJourneyStops(stopIds);
  const studentImage = imageBytes(studentId);
  const collegeImage = imageBytes(collegeDocument);
  if (!studentImage || !collegeImage || typeof institution !== 'string' || !institution.trim()
    || institution.trim().length > 150 || !points) {
    return res.status(400).json({ message: 'Enter your institution, a start, one or two intermediate stops, an end, and a student ID and college proof as JPEG images under 750 KB each.' });
  }
  try {
    const [rows] = await pool.execute(
      'SELECT route_direction_id, route_code, direction_name, sequence_number, stop_id, stop_name FROM (SELECT rd.route_direction_id, rd.route_code, rd.direction_name, rs.sequence_number, s.stop_id, s.stop_name, SUM(rs.stop_id IN (?,?,?,?)) OVER (PARTITION BY rd.route_direction_id) AS matches FROM route_directions rd JOIN routes r USING(route_code) JOIN route_stops rs USING(route_direction_id) JOIN stops s USING(stop_id) WHERE r.is_active) AS candidates WHERE matches >= 2 ORDER BY route_direction_id, sequence_number',
      [points[0], points[1], points[2], points[3] ?? points[2]],
    );
    const approved = resolveStudentJourney(points, rows);
    if (!approved) return res.status(422).json({ message: 'No route connects those stops in that order. Choose different intermediate stops.' });
    await pool.execute(
      'INSERT INTO student_pass_applications (passenger_id, application_year, institution_name, legs, student_id_image, college_document_image) VALUES (?,?,?,?,?,?)',
      [req.auth.passengerId, year(), institution.trim(), JSON.stringify(approved), studentImage, collegeImage],
    );
    return res.status(201).json({ message: 'Student pass application submitted.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'You have already applied this year.' });
    return next(new Error('Student application operation failed.'));
  }
});

router.get('/api/admin/student-applications', requireAdmin, async (_req, res, next) => {
  try {
    const [applications] = await pool.query(
      'SELECT ' + projection + ', full_name, (college_document_image IS NOT NULL) AS has_college_document FROM student_pass_applications JOIN passengers USING(passenger_id) ORDER BY application_id DESC LIMIT 100',
    );
    res.set('Cache-Control', 'no-store').json({ applications });
  } catch (error) { next(error); }
});

router.get('/api/admin/student-applications/:id/documents/:kind', requireAdmin, async (req, res, next) => {
  const column = { student: 'student_id_image', college: 'college_document_image', aadhaar: 'aadhaar_image' }[req.params.kind];
  if (!['student_id_image', 'college_document_image', 'aadhaar_image'].includes(column)) return res.sendStatus(404);
  try {
    const [[row]] = await pool.execute('SELECT ' + column + ' AS image FROM student_pass_applications WHERE application_id=?', [req.params.id]);
    if (!row?.image) return res.sendStatus(404);
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).type('jpeg').send(row.image);
  } catch (error) { next(error); }
});

router.post('/api/admin/student-applications/:id/review', requireAdmin, json({ limit: '1kb' }), async (req, res, next) => {
  if (typeof req.body?.approve !== 'boolean') return res.sendStatus(400);
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [[application]] = await connection.execute(
      'SELECT * FROM student_pass_applications WHERE application_id=? FOR UPDATE', [req.params.id],
    );
    if (!application || application.status !== 'pending' || (req.body.approve && Number(application.application_year) !== year())) {
      await connection.rollback();
      return res.sendStatus(409);
    }
    let passId = null;
    if (req.body.approve) {
      const legs = typeof application.legs === 'string' ? JSON.parse(application.legs) : application.legs;
      const [first] = legs;
      const id = randomUUID();
      const [result] = await connection.execute(
        "INSERT INTO student_passes (passenger_id, pass_public_id, route_code, route_direction_id, boarding_stop_sequence, pass_number, institution_name, valid_from, valid_until, status, verified_at) VALUES (?,?,?,?,?,?,?,UTC_DATE(),?,'verified',UTC_TIMESTAMP())",
        [application.passenger_id, id, first.routeCode, first.directionId, first.from, id, application.institution_name, application.application_year + '-12-31'],
      );
      passId = result.insertId;
    }
    await connection.execute(
      'UPDATE student_pass_applications SET status=?,pass_id=?,student_id_image=NULL,aadhaar_image=NULL,college_document_image=NULL WHERE application_id=?',
      [passId ? 'approved' : 'rejected', passId, req.params.id],
    );
    await connection.commit();
    return res.sendStatus(204);
  } catch (error) {
    if (connection) await connection.rollback();
    return next(new Error('Student application operation failed.'));
  } finally { connection?.release(); }
});


router.use((error, req, res, next) => {
  if (!req.path.startsWith('/api/student-applications') || !['entity.too.large', 'entity.parse.failed'].includes(error.type)) return next(error);
  return res.status(error.status === 413 ? 413 : 400).json({ message: 'Could not read the application upload.' });
});
export default router;





