const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPLOYEE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,39}$/;

export function normalizeConductorLogin(input = {}) {
  const rawIdentifier = typeof input.identifier === 'string'
    ? input.identifier.trim()
    : typeof input.employeeNumber === 'string' ? input.employeeNumber.trim()
      : typeof input.email === 'string' ? input.email.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const identifier = EMAIL_PATTERN.test(rawIdentifier) ? rawIdentifier.toLowerCase() : rawIdentifier.toUpperCase();
  const errors = [];

  if (!identifier || identifier.length > 254 || /[\u0000-\u001f\u007f]/.test(identifier)) {
    errors.push('Enter your conductor ID.');
  }
  if (!password || Buffer.byteLength(password, 'utf8') > 72) {
    errors.push('Enter your password.');
  }

  return { value: { identifier, password }, errors };
}

export function normalizeConductorRegistration(input = {}) {
  const employeeNumber = typeof input.employeeNumber === 'string' ? input.employeeNumber.trim().toUpperCase() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim().replace(/\s+/g, ' ') : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const confirmPassword = typeof input.confirmPassword === 'string' ? input.confirmPassword : '';
  const errors = [];

  if (!EMPLOYEE_PATTERN.test(employeeNumber)) errors.push('Enter a conductor ID between 3 and 40 letters, numbers, or hyphens.');
  if (fullName.length < 2 || fullName.length > 100 || /[\u0000-\u001f\u007f]/.test(fullName)) {
    errors.push('Enter a name between 2 and 100 characters.');
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) errors.push('Enter a valid email address.');
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    errors.push('Use a password between 8 and 72 UTF-8 bytes.');
  }
  if (typeof input.confirmPassword === 'string' && password !== confirmPassword) errors.push('Passwords do not match.');

  return { value: { employeeNumber, fullName, email, password, confirmPassword }, errors };
}
