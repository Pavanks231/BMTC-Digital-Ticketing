import fareConfig from '../database/data/ordinary_fare_chart.json' with { type: 'json' };
import {
  findActiveOrdinaryFareRates,
  findBusFareQuoteContext,
  findCurrentVerifiedStudentPass,
} from '../models/TransitCatalog.js';
import { calculateFare } from './fareCalculator.js';

function haversineKm(from, to) {
  const radians = (degrees) => degrees * (Math.PI / 180);
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude))
    * Math.sin(longitudeDelta / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function routeDistanceBetween(stops, startSequence, endSequence) {
  const selected = stops.filter((stop) => stop.sequence >= startSequence && stop.sequence <= endSequence);
  if (selected.length < 2 || selected[0].sequence !== startSequence || selected.at(-1).sequence !== endSequence) {
    return null;
  }
  const first = selected[0];
  const last = selected.at(-1);
  if (Number.isFinite(first.distanceFromStartKm) && Number.isFinite(last.distanceFromStartKm)
    && last.distanceFromStartKm > first.distanceFromStartKm) {
    return { distanceKm: last.distanceFromStartKm - first.distanceFromStartKm, source: 'route_cumulative_distance' };
  }

  const segments = selected.slice(1).map((stop) => stop.distanceFromPreviousKm);
  if (segments.every((distance) => Number.isFinite(distance) && distance > 0)) {
    return { distanceKm: segments.reduce((sum, distance) => sum + distance, 0), source: 'route_segment_distance' };
  }

  const hasCoordinates = selected.every((stop) => Number.isFinite(stop.latitude)
    && Number.isFinite(stop.longitude)
    && Math.abs(stop.latitude) <= 90
    && Math.abs(stop.longitude) <= 180);
  if (hasCoordinates) {
    const distanceKm = selected.slice(1).reduce((sum, stop, index) => sum + haversineKm(selected[index], stop), 0);
    if (Number.isFinite(distanceKm) && distanceKm > 0) {
      return { distanceKm, source: 'coordinate_haversine_estimate' };
    }
  }
  return null;
}

export class FareQuoteError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'FareQuoteError';
    this.status = status;
  }
}

export async function createFareQuote(
  { registrationNumber, destinationStopSequence, passengerCounts, passengerId },
  dependencies = {},
) {
  const loadBusContext = dependencies.findBusFareQuoteContext ?? findBusFareQuoteContext;
  const loadFareSchedule = dependencies.findActiveOrdinaryFareRates ?? findActiveOrdinaryFareRates;
  const findStudentPass = dependencies.findCurrentVerifiedStudentPass ?? findCurrentVerifiedStudentPass;

  const context = dependencies.findBusFareQuoteContext
    ? await loadBusContext(registrationNumber)
    : await loadBusContext(registrationNumber, dependencies.executor, Boolean(dependencies.lockActiveTrip));
  if (!context) throw new FareQuoteError('That bus is not active in the local register.', 404);
  if (!context.trip) throw new FareQuoteError('This bus has no active trip right now.', 409);
  if (context.trip.currentStopSequence === null) {
    throw new FareQuoteError('The conductor has not set a current boarding stop yet.', 409);
  }

  const boardingStop = context.stops.find((stop) => stop.sequence === context.trip.currentStopSequence);
  if (!boardingStop) throw new FareQuoteError('The active trip has no valid boarding stop.', 409);
  const destinationStop = context.stops.find((stop) => stop.sequence === destinationStopSequence);
  if (!destinationStop || destinationStop.sequence <= boardingStop.sequence) {
    throw new FareQuoteError('Choose a destination after the current boarding stop.', 422);
  }

  const fareSchedule = await loadFareSchedule(dependencies.executor);
  if (!fareSchedule?.ratesByStage.size) {
    throw new FareQuoteError('No active ordinary-service fare chart is configured.', 503);
  }

  const studentCount = passengerCounts
    .filter((item) => item.category === 'student')
    .reduce((sum, item) => sum + item.count, 0);
  const verifiedStudentPass = studentCount > 0
    ? await findStudentPass(
      passengerId,
      context.trip.routeCode,
      context.trip.routeDirectionId,
      boardingStop.sequence,
      dependencies.executor,
    )
    : null;
  const studentPassVerifiedCount = verifiedStudentPass ? Math.min(studentCount, 1) : 0;

  let fare;
  const measuredDistance = routeDistanceBetween(context.stops, boardingStop.sequence, destinationStop.sequence);
  try {
    fare = calculateFare({
      stopIntervalCount: destinationStop.sequence - boardingStop.sequence,
      measuredDistanceKm: measuredDistance?.distanceKm ?? null,
      distanceSource: measuredDistance?.source,
      passengerCounts,
      ratesByStage: fareSchedule.ratesByStage,
      studentPassVerifiedCount,
      stopIntervalsPerStage: fareConfig.stopIntervalsPerStage,
      distancePerStageKm: fareConfig.distancePerStageKm,
      currency: fareSchedule.schedule.currency,
    });
  } catch (error) {
    if (error instanceof RangeError) throw new FareQuoteError(error.message, 422);
    throw error;
  }

  return {
    bus: { registrationNumber: context.bus.registration_number },
    trip: {
      code: context.trip.code,
      routeCode: context.trip.routeCode,
      routeName: context.trip.routeName,
      direction: context.trip.direction,
    },
    boardingStop,
    destinationStop,
    fare,
    fareSchedule: fareSchedule.schedule,
    estimated: true,
    distanceBasis: fare.distanceSource,
    ticketRecord: {
      busId: Number(context.bus.bus_id),
      tripId: context.trip.id,
      routeDirectionId: context.trip.routeDirectionId,
      boardingStopSequence: boardingStop.sequence,
      destinationStopSequence: destinationStop.sequence,
      fareScheduleId: fareSchedule.schedule.id,
      studentPassId: verifiedStudentPass?.id ?? null,
    },
  };
}
