function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function normalizeSeniorVerificationRequest(input = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const dateOfBirth = typeof body.dateOfBirth === 'string' ? body.dateOfBirth.trim() : '';
  const errors = [];
  if (!isRealDate(dateOfBirth)) errors.push('Enter your date of birth in YYYY-MM-DD format.');
  else if (dateOfBirth >= new Date().toISOString().slice(0, 10)) errors.push('Date of birth must be in the past.');
  return { value: { dateOfBirth }, errors };
}

export function normalizeSeniorReviewRequest(input = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawId = body.passengerId;
  const passengerId = typeof rawId === 'number' ? rawId : Number(rawId);
  const status = body.status;
  const errors = [];
  if (!Number.isSafeInteger(passengerId) || passengerId < 1) errors.push('Choose a valid passenger application.');
  if (!['verified', 'rejected'].includes(status)) errors.push('Choose verified or rejected.');
  return { value: { passengerId, status }, errors };
}
