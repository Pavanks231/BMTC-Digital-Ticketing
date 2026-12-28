import test from 'node:test';
import assert from 'node:assert/strict';
import { findPassCoverage } from '../services/studentPassCoverage.js';

const legs = [[1, 2, 3], [3, 4, 5], [5, 6]];

test('allows boarding within an approved leg in both directions', () => {
  assert.deepEqual(findPassCoverage(legs, [1, 2, 3], 1, 2),
    { chargeFromIndex: null, coveredUntilIndex: 2 });
  assert.deepEqual(findPassCoverage(legs, [3, 2, 1], 1, 2),
    { chargeFromIndex: null, coveredUntilIndex: 2 });
});

test('starts the paid portion at the approved boundary', () => {
  assert.deepEqual(findPassCoverage(legs, [3, 4, 5, 7], 1, 3),
    { chargeFromIndex: 2, coveredUntilIndex: 2 });
});

test('rejects skipped stops, unapproved boarding, and excessive transfers', () => {
  assert.equal(findPassCoverage(legs, [1, 3], 0, 1), null);
  assert.equal(findPassCoverage(legs, [7, 1, 2, 3], 0, 3), null);
  assert.equal(findPassCoverage([...legs, [6, 7]], [1, 2, 3], 0, 2), null);
});
