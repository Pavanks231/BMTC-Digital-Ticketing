const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeMobileNumber(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length !== 10) {
    return { value: null, errors: ['Enter a valid 10-digit Indian mobile number.'] };
  }
  return { value: { mobileNumber: `+91${digits}` }, errors: [] };
}

export function normalizeRegistration(input = {}) {
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim().replace(/\s+/g, ' ') : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const confirmPassword = typeof input.confirmPassword === 'string' ? input.confirmPassword : '';
  const mobileInput = typeof input.mobileNumber === 'string' ? input.mobileNumber.trim() : '';
  const emailVerificationToken = typeof input.emailVerificationToken === 'string' ? input.emailVerificationToken.trim() : '';
  const mobileVerificationToken = typeof input.mobileVerificationToken === 'string' ? input.mobileVerificationToken.trim() : '';
  const errors = [];

  if (fullName.length < 2 || fullName.length > 100) {
    errors.push('Enter a name between 2 and 100 characters.');
  }
  if (/[\u0000-\u001f\u007f]/.test(fullName)) {
    errors.push('The name contains unsupported characters.');
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.push('Enter a valid email address.');
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    errors.push('Use a password between 8 and 72 UTF-8 bytes.');
  }
  if (typeof input.confirmPassword === 'string' && password !== confirmPassword) errors.push('Passwords do not match.');

  let mobileNumber = null;
  if (mobileInput) {
    const mobileResult = normalizeMobileNumber(mobileInput);
    errors.push(...mobileResult.errors);
    mobileNumber = mobileResult.value?.mobileNumber ?? null;
  }

  return {
    value: { fullName, email, mobileNumber, password, confirmPassword, emailVerificationToken, mobileVerificationToken },
    errors,
  };
}

export function normalizePassengerIdentifier(input = {}) {
  const rawIdentifier = typeof input.identifier === 'string'
    ? input.identifier.trim()
    : typeof input.email === 'string' ? input.email.trim()
      : typeof input.mobileNumber === 'string' ? input.mobileNumber.trim() : '';
  if (rawIdentifier.length <= 254 && EMAIL_PATTERN.test(rawIdentifier)) {
    return { value: { identifierType: 'email', identifierValue: rawIdentifier.toLowerCase(), email: rawIdentifier.toLowerCase(), mobileNumber: '' }, errors: [] };
  }
  const mobileResult = normalizeMobileNumber(rawIdentifier);
  return {
    value: {
      identifierType: 'mobile',
      identifierValue: mobileResult.value?.mobileNumber ?? '',
      email: '',
      mobileNumber: mobileResult.value?.mobileNumber ?? '',
    },
    errors: mobileResult.errors,
  };
}

export function normalizePassengerLogin(input = {}) {
  const identifierResult = normalizePassengerIdentifier(input);
  const password = typeof input.password === 'string' ? input.password : '';
  const errors = [...identifierResult.errors];
  if (!password || Buffer.byteLength(password, 'utf8') > 72) errors.push('Enter your password.');

  return { value: { ...identifierResult.value, password }, errors };
}

export function normalizeOtpRequest(input = {}) {
  return normalizePassengerIdentifier(input);
}

export function normalizeOtpVerification(input = {}) {
  const identifierResult = normalizePassengerIdentifier(input);
  const otp = typeof input.otp === 'string' ? input.otp.trim() : '';
  const errors = [...identifierResult.errors];
  if (!/^\d{6}$/.test(otp)) errors.push('Enter the 6-digit sign-in code.');
  return { value: { ...identifierResult.value, otp }, errors };
}

function normalizeChallengeIdentity(input, allowedPurposes) {
  const identifierResult = normalizePassengerIdentifier(input);
  const purpose = typeof input.purpose === 'string' ? input.purpose : '';
  const errors = [...identifierResult.errors];
  if (!allowedPurposes.includes(purpose)) errors.push('Choose a valid one-time code purpose.');
  if (purpose === 'email_verification' && identifierResult.value.identifierType !== 'email') {
    errors.push('Enter an email address for email verification.');
  }
  if (purpose === 'mobile_verification' && identifierResult.value.identifierType !== 'mobile') {
    errors.push('Enter a mobile number for mobile verification.');
  }
  return { value: { ...identifierResult.value, purpose }, errors };
}

export function normalizeRegistrationOtpRequest(input = {}) {
  return normalizeChallengeIdentity(input, ['email_verification', 'mobile_verification']);
}

export function normalizeRegistrationOtpVerification(input = {}) {
  const identityResult = normalizeChallengeIdentity(input, ['email_verification', 'mobile_verification']);
  const otp = typeof input.otp === 'string' ? input.otp.trim() : '';
  const errors = [...identityResult.errors];
  if (!/^\d{6}$/.test(otp)) errors.push('Enter the 6-digit verification code.');
  return { value: { ...identityResult.value, otp }, errors };
}

export function normalizePasswordReset(input = {}) {
  const identifierResult = normalizePassengerIdentifier(input);
  const otp = typeof input.otp === 'string' ? input.otp.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const confirmPassword = typeof input.confirmPassword === 'string' ? input.confirmPassword : '';
  const errors = [...identifierResult.errors];
  if (!/^\d{6}$/.test(otp)) errors.push('Enter the 6-digit password reset code.');
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    errors.push('Use a password between 8 and 72 UTF-8 bytes.');
  }
  if (password !== confirmPassword) errors.push('Passwords do not match.');
  return { value: { ...identifierResult.value, otp, password, confirmPassword }, errors };
}

export function normalizeLogin(input = {}) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const errors = [];

  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.push('Enter a valid email address.');
  }
  if (!password || Buffer.byteLength(password, 'utf8') > 72) {
    errors.push('Enter your password.');
  }

  return { value: { email, password }, errors };
}
