const PASS_PUBLIC_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeCommuterPassVerification(input = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const publicId = typeof body.publicId === 'string' ? body.publicId.trim().toLowerCase() : '';
  return {
    value: { publicId },
    errors: PASS_PUBLIC_ID_PATTERN.test(publicId) ? [] : ['Scan a valid BMTC commuter pass QR.'],
  };
}
