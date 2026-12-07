function positiveIntegerId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeAdminTripAssignment(input = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const busId = positiveIntegerId(body.busId);
  const conductorId = positiveIntegerId(body.conductorId);
  const routeDirectionId = positiveIntegerId(body.routeDirectionId);
  const errors = [];

  if (!busId || !conductorId || !routeDirectionId) {
    errors.push('Select an available bus, conductor, and route direction.');
  }

  return { value: { busId, conductorId, routeDirectionId }, errors };
}

export function normalizeAdminTripId(input) {
  const tripId = positiveIntegerId(input);
  const errors = tripId ? [] : ['Choose a valid trip.'];
  return { value: tripId, errors };
}
