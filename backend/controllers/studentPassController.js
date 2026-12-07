import { activateStudentPass as activatePass, findCurrentStudentPass } from '../models/StudentPass.js';

export async function getCurrentStudentPass(req, res, next) {
  try {
    const pass = await findCurrentStudentPass(req.auth.passengerId);
    return res.json({
      pass: pass ? { ...pass, qrValue: `bmtc://student-pass/${pass.publicId}` } : null,
    });
  } catch (error) {
    return next(error);
  }
}

export async function activateStudentPass(req, res, next) {
  try {
    const passNumber = typeof req.body?.passNumber === 'string' ? req.body.passNumber.trim() : '';
    const activationKey = typeof req.body?.activationKey === 'string' ? req.body.activationKey.trim() : '';
    if (!/^[A-Za-z0-9-]{4,40}$/.test(passNumber) || !/^[A-Za-z0-9_-]{16,64}$/.test(activationKey)) {
      return res.status(400).json({ message: 'Enter a valid pass number and activation key.' });
    }

    const pass = await activatePass(req.auth.passengerId, passNumber, activationKey);
    if (!pass) {
      return res.status(400).json({ message: 'That pass number and activation key are invalid, expired, or already used.' });
    }
    return res.status(201).json({
      pass: { ...pass, qrValue: `bmtc://student-pass/${pass.publicId}` },
      message: 'Student pass linked and verified.',
    });
  } catch (error) {
    return next(error);
  }
}
