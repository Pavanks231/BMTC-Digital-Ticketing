import { Router, json } from 'express';
import { pool } from '../config/database.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requirePassenger } from '../middleware/requirePassenger.js';
import { submitConcessionRequest } from '../models/ConcessionRequest.js';

const router = Router();
function imageBytes(value) {
  if (typeof value !== 'string' || value.length > 1000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const data = Buffer.from(value, 'base64');
  return data.length <= 750000 && data[0] === 255 && data[1] === 216 && data[2] === 255 ? data : null;
}

router.post('/api/passes/concession-evidence', requirePassenger, json({ limit: '2100kb' }), async (req, res, next) => {
  const { concession, name, dateOfBirth, document, selfie } = req.body ?? {};
  const senior = concession === 'senior_citizen';
  const doc = imageBytes(document);
  const photo = senior ? null : imageBytes(selfie);
  const birth = senior && typeof dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
    ? new Date(dateOfBirth) : null;
  if (!['senior_citizen','shakti'].includes(concession) || typeof name !== 'string' || !name.trim()
    || name.trim().length > 100 || !doc || (!senior && !photo)
    || (senior && (!birth || !Number.isFinite(+birth) || birth.toISOString().slice(0,10) !== dateOfBirth || dateOfBirth < '1900-01-01'))) {
    return res.status(400).json({ message: 'Enter the document name and provide the required JPEG evidence.' });
  }
  try {
    if (senior) {
      const [[{ age }]] = await pool.execute("SELECT TIMESTAMPDIFF(YEAR, ?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))) AS age", [dateOfBirth]);
      if (age < 60) return res.status(422).json({ message: 'The passenger must be at least 60 years old.' });
    }
    const { result } = await submitConcessionRequest(req.auth.passengerId, concession, null, senior ? dateOfBirth : null, {
      name: name.trim(), document: doc, selfie: photo,
    });
    return res.status(202).json({ status: result });
  } catch {
    return next(new Error('Could not store the concession application.'));
  }
});

router.get('/api/admin/concession-requests/:id/evidence/:kind', requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || !['document','selfie'].includes(req.params.kind)) return res.sendStatus(404);
  try {
    const [[row]] = await pool.execute(
      "SELECT CASE WHEN ?='selfie' THEN selfie_image ELSE document_image END AS image FROM concession_evidence JOIN concession_requests USING(request_id) WHERE request_id=? AND status='pending'",
      [req.params.kind, id],
    );
    if (!row?.image) return res.sendStatus(404);
    return res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).type('jpeg').send(row.image);
  } catch (error) { return next(error); }
});

router.use((error, req, res, next) => {
  if (req.path !== '/api/passes/concession-evidence' || !['entity.too.large','entity.parse.failed'].includes(error.type)) return next(error);
  return res.status(error.status === 413 ? 413 : 400).json({ message: 'Could not read the verification upload.' });
});

export default router;
