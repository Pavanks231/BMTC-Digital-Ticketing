import { findPassCoverage } from './studentPassCoverage.js';
import { pool } from '../config/database.js';
import {
  findStudentPassForVerification,
  recordStudentPassVerification,
} from '../models/StudentPassVerification.js';
import { findConductorActiveTripForUpdate } from '../models/TicketVerification.js';

function indiaToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const RESULT_MESSAGES = Object.freeze({
  accepted: 'Student pass approved for this route and starting point.',
  expired: 'This student pass has expired.',
  not_yet_valid: 'This student pass is not valid yet.',
  wrong_route: 'This student pass is assigned to a different route or direction.',
  wrong_starting_point: 'Wrong starting point for this student pass.',
  not_valid: 'This student pass is not verified or is inactive.',
  not_found: 'No student pass was found for this QR identifier.',
  no_active_trip: 'There is no active trip assigned to this conductor.',
  no_current_stop: 'Set the current bus stop before checking a student pass.',
});

export function determineStudentPassResult(activeTrip, pass, today = indiaToday()) {
  if (!activeTrip) return 'no_active_trip';
  if (!pass) return 'not_found';
  if (pass.status !== 'verified' || !pass.passengerActive
    || pass.routeDirectionId === null || !pass.startingPoint) return 'not_valid';
  if (today < pass.validFrom) return 'not_yet_valid';
  if (today > pass.validUntil) return 'expired';
  if (pass.legs && activeTrip.stopIds) {
    const index = activeTrip.stopSequences.indexOf(activeTrip.currentStopSequence);
    if (index < 0) return 'no_current_stop';
    const canBoard = activeTrip.stopIds.some((_, destination) =>
      destination > index && findPassCoverage(pass.legs, activeTrip.stopIds, index, destination));
    return canBoard ? 'accepted' : 'wrong_starting_point';
  }
  if (pass.routeCode !== activeTrip.routeCode
    || pass.routeDirectionId !== activeTrip.routeDirectionId) return 'wrong_route';
  if (activeTrip.currentStopSequence === null || !activeTrip.currentStop) return 'no_current_stop';
  if (activeTrip.currentStopSequence !== pass.boardingStopSequence) return 'wrong_starting_point';
  return 'accepted';
}

export async function verifyStudentPassForConductor(conductorId, publicId, dependencies = {}) {
  const databasePool = dependencies.pool ?? pool;
  const findActiveTrip = dependencies.findActiveTrip ?? findConductorActiveTripForUpdate;
  const loadPass = dependencies.findPass ?? findStudentPassForVerification;
  const saveVerification = dependencies.recordVerification ?? recordStudentPassVerification;
  const connection = await databasePool.getConnection();
  try {
    await connection.beginTransaction();
    const activeTrip = await findActiveTrip(connection, conductorId);
    const pass = await loadPass(connection, publicId);
    if (pass?.legs && activeTrip) {
      const [stops] = await connection.execute(
        'SELECT stop_id, sequence_number FROM route_stops WHERE route_direction_id=? ORDER BY sequence_number',
        [activeTrip.routeDirectionId],
      );
      activeTrip.stopIds = stops.map(stop => Number(stop.stop_id));
      activeTrip.stopSequences = stops.map(stop => Number(stop.sequence_number));
    }
    const result = determineStudentPassResult(activeTrip, pass);
    await saveVerification(connection, {
      publicId,
      passId: pass?.id ?? null,
      conductorId,
      tripId: activeTrip?.id ?? null,
      scannedStopSequence: activeTrip?.currentStopSequence ?? null,
      expectedStopSequence: pass?.boardingStopSequence ?? null,
      result,
    });
    await connection.commit();
    return {
      result,
      accepted: result === 'accepted',
      message: RESULT_MESSAGES[result],
      pass: pass ? {
        reference: pass.publicId.slice(0, 8).toUpperCase(),
        routeCode: pass.routeCode,
        routeName: pass.routeName,
        direction: pass.direction,
        startingPoint: pass.startingPoint,
        validFrom: pass.validFrom,
        validUntil: pass.validUntil,
      } : null,
      trip: activeTrip ? {
        code: activeTrip.code,
        routeCode: activeTrip.routeCode,
        direction: activeTrip.direction,
        currentStop: activeTrip.currentStop,
      } : null,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export { RESULT_MESSAGES as STUDENT_PASS_RESULT_MESSAGES };

