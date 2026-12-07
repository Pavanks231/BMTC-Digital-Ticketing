import jwt from 'jsonwebtoken';
import { adminCredentialVersion, getConfiguredAdminCredentials } from '../config/adminCredentials.js';

const COOKIE_NAME = 'bmtc_admin_session';

export function requireAdmin(req, res, next) {
  const configuredAdmin = getConfiguredAdminCredentials();
  const token = req.cookies?.[COOKIE_NAME];
  if (!configuredAdmin) {
    return res.status(503).json({ message: 'Admin sign-in is not configured on this server.' });
  }
  if (!token) return res.status(401).json({ message: 'Please sign in with the admin account.' });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.role !== 'admin' || payload.sub !== configuredAdmin.id
      || payload.credentialVersion !== adminCredentialVersion(configuredAdmin.passwordHash)) {
      return res.status(401).json({ message: 'This admin session is not valid.' });
    }
    req.auth = { adminId: configuredAdmin.id };
    return next();
  } catch {
    return res.status(401).json({ message: 'Your admin session has expired. Sign in again.' });
  }
}
