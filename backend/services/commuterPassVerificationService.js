import { pool } from '../config/database.js';
import {
  findCommuterPassForUpdate,
  recordCommuterPassVerification,
} from '../models/CommuterPassVerification.js';
import { findConductorActiveTripForUpdate } from '../models/TicketVerification.js';

function indiaToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const RESULT_MESSAGES = Object.freeze({
  accepted: 'Pass is valid for this bus service and route.',
  expired: 'This commuter pass has expired.',
  not_yet_valid: 'This commuter pass is not valid yet.',
  wrong_service: 'This pass is for a different bus service type.',
  wrong_area: 'This pass does not cover the active route area.',
  not_valid: 'This commuter pass is cancelled or inactive.',
  not_found: 'No commuter pass was found for this QR identifier.',
  no_active_trip: 'There is no active trip assigned to this conductor.',
});

export function determineCommuterPassResult(activeTrip, pass, today = indiaToday()) {
  if (!activeTrip) return 'no_active_trip';
  if (!pass) return 'not_found';
  if (pass.status !== 'active') return 'not_valid';
  if (today < pass.validFrom) return 'not_yet_valid';
  if (today > pass.validUntil) return 'expired';

  const serviceTypeByCode = {
    ordinary: 'ordinary',
    ordinary_extended: 'ordinary',
    express_extended: 'express',
    ac: 'ac',
  };
  if (serviceTypeByCode[pass.serviceCode] !== activeTrip.serviceType) return 'wrong_service';
  if ((pass.serviceCode === 'ordinary' && activeTrip.areaScope !== 'city')
    || (pass.requiresExtendedRoute && activeTrip.areaScope !== 'extended')) {
    return 'wrong_area';
  }
  return 'accepted';
}

export async function verifyCommuterPassForConductor(conductorId, publicId, dependencies = {}) {
  const databasePool = dependencies.pool ?? pool;
  const findActiveTrip = dependencies.findActiveTrip ?? findConductorActiveTripForUpdate;
  const loadPass = dependencies.findPass ?? findCommuterPassForUpdate;
  const saveVerification = dependencies.recordVerification ?? recordCommuterPassVerification;
  const connection = await databasePool.getConnection();
  try {
    await connection.beginTransaction();
    const activeTrip = await findActiveTrip(connection, conductorId);
    const pass = await loadPass(connection, publicId);
    const result = determineCommuterPassResult(activeTrip, pass);
    await saveVerification(connection, {
      publicId,
      passId: pass?.id ?? null,
      conductorId,
      tripId: activeTrip?.id ?? null,
      result,
    });
    await connection.commit();
    return {
      result,
      accepted: result === 'accepted',
      message: RESULT_MESSAGES[result],
      pass: pass ? {
        reference: pass.publicId.slice(0, 8).toUpperCase(),
        period: pass.period,
        service: pass.service,
        coverage: pass.coverage,
        validFrom: pass.validFrom,
        validUntil: pass.validUntil,
      } : null,
      trip: activeTrip ? {
        code: activeTrip.code,
        busId: activeTrip.busId,
        routeCode: activeTrip.routeCode,
        serviceType: activeTrip.serviceType,
        areaScope: activeTrip.areaScope,
      } : null,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export { RESULT_MESSAGES as COMMUTER_PASS_RESULT_MESSAGES };
