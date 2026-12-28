import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJourneyStops, resolveStudentJourney } from '../services/studentJourney.js';

const direction = (id, stops) => stops.map((stop_id, i) => ({
  route_direction_id: id, route_code: 'T' + id, direction_name: 'Outbound',
  stop_id, stop_name: 'Stop ' + stop_id, sequence_number: i + 1,
}));

test('student journey needs one or two distinct intermediate stops', () => {
  assert.equal(normalizeJourneyStops([1, 4]), null);
  assert.equal(normalizeJourneyStops([1, 2, 2, 4]), null);
  assert.deepEqual(normalizeJourneyStops([1, 2, 3, 4]), [1, 2, 3, 4]);
});

test('student journey prefers a direct route and retains all its approved stops', () => {
  const rows = [...direction(1, [1, 2]), ...direction(2, [2, 4]), ...direction(3, [1, 6, 2, 4])];
  assert.deepEqual(resolveStudentJourney([1, 2, 4], rows).map(leg => leg.stops.map(stop => stop.id)), [[1, 6, 2, 4]]);
});

test('student journey resolves transfers and rejects a disconnected or reversed journey', () => {
  const rows = [...direction(1, [1, 2]), ...direction(2, [2, 3]), ...direction(3, [3, 4])];
  assert.deepEqual(resolveStudentJourney([1, 2, 3, 4], rows).map(leg => leg.directionId), [1, 2, 3]);
  assert.equal(resolveStudentJourney([4, 2, 1], rows), null);
  assert.equal(resolveStudentJourney([1, 5, 4], rows), null);
});
