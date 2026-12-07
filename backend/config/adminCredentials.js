import { createHash } from 'node:crypto';

const ADMIN_ID_PATTERN = /^[A-Z0-9][A-Z0-9._-]{2,39}$/;
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/;

export function normalizeAdminId(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export function getConfiguredAdminCredentials() {
  const id = normalizeAdminId(process.env.ADMIN_ID);
  const passwordHash = typeof process.env.ADMIN_PASSWORD_HASH === 'string'
    ? process.env.ADMIN_PASSWORD_HASH.trim()
    : '';
  return ADMIN_ID_PATTERN.test(id) && BCRYPT_HASH_PATTERN.test(passwordHash)
    ? { id, passwordHash }
    : null;
}

export function adminCredentialVersion(passwordHash) {
  return createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);
}

export function isValidAdminId(value) {
  return ADMIN_ID_PATTERN.test(value);
}
