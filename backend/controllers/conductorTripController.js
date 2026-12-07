import { getAdminTripOptions, createAdminRunningTrip } from '../models/AdminTrips.js';
import { findConductorDashboard } from '../models/Conductor.js';
import { finishConductorTrip } from '../models/ConductorTrip.js';
import { normalizeAdminTripAssignment, normalizeAdminTripId } from '../validators/adminTripValidation.js';

export async function getTripChoices(req, res, next) {
  try {
    const { buses, routeDirections } = await getAdminTripOptions();
    return res.json({ buses: buses.filter(bus => bus.available), routeDirections });
  } catch (error) { return next(error); }
}

export async function startTrip(req, res, next) {
  const { value, errors } = normalizeAdminTripAssignment({ ...req.body, conductorId: req.auth.conductorId });
  if (errors.length) return res.status(400).json({ message: 'Choose an available bus and route direction.' });
  try {
    const outcome = await createAdminRunningTrip(value);
    if (outcome.result !== 'created') return res.status(409).json({ message: 'Bus or conductor already has a trip, or the route is unavailable. Refresh the choices.' });
    return res.status(201).json({ dashboard: await findConductorDashboard(req.auth.conductorId) });
  } catch (error) { return next(error); }
}

export async function endTrip(req, res, next) {
  const { value, errors } = normalizeAdminTripId(req.params.tripId);
  if (errors.length || typeof req.body?.reverse !== 'boolean') return res.status(400).json({ message: 'Choose a valid trip action.' });
  try {
    await finishConductorTrip(req.auth.conductorId, value, req.body.reverse);
    return res.json({ dashboard: await findConductorDashboard(req.auth.conductorId) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
}
