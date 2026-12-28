import test from 'node:test';
import assert from 'node:assert/strict';
import { issuePassengerTicket } from '../services/ticketService.js';

const TEST_BOOKING_TOKEN = 'test_booking_token_1234567890_abcdefghijklm';
const sampleScan = {
  id: 99,
  busId: 1,
  registrationNumber: 'TEST-BUS-001',
  tripId: 7,
  routeDirectionId: 3,
  boardingStopSequence: 2,
};

function fakeConnection() {
  return {
    calls: [],
    async beginTransaction() { this.calls.push('begin'); },
    async commit() { this.calls.push('commit'); },
    async rollback() { this.calls.push('rollback'); },
    release() { this.calls.push('release'); },
  };
}

test('demo ticket creation recalculates inside a transaction and commits the stored quote', async (t) => {
  const previousProvider = process.env.PAYMENT_PROVIDER;
  process.env.PAYMENT_PROVIDER = 'demo';
  t.after(() => {
    if (previousProvider === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = previousProvider;
  });
  const connection = fakeConnection();
  let saved;
  let quoteOptions;
  let consumedId;
  const quote = {
    fare: { total: 18 },
    bus: { registrationNumber: 'TEST-BUS-001' },
    ticketRecord: {
      busId: 1,
      tripId: 7,
      routeDirectionId: 3,
      boardingStopSequence: 2,
    },
  };
  const publicId = await issuePassengerTicket({
    passengerId: 12,
    registrationNumber: 'TEST-BUS-001',
    destinationStopSequence: 5,
    passengerCounts: [{ category: 'general', count: 1 }],
    bookingToken: TEST_BOOKING_TOKEN,
  }, {
    pool: { async getConnection() { return connection; } },
    async lockActivePassengerBookingScan() { return sampleScan; },
    async createFareQuote(input, options) {
      quoteOptions = { input, options };
      return quote;
    },
    async insertPassengerTicket(conn, record) { saved = { conn, record }; },
    async consumePassengerBookingScan(_conn, id) {
      consumedId = id;
      return 1;
    },
  });

  assert.match(publicId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.deepEqual(connection.calls, ['begin', 'commit', 'release']);
  assert.equal(quoteOptions.input.passengerId, 12);
  assert.equal(quoteOptions.options.executor, connection);
  assert.equal(quoteOptions.options.lockActiveTrip, true);
  assert.equal(saved.conn, connection);
  assert.equal(saved.record.quote, quote);
  assert.equal(saved.record.publicId, publicId);
  assert.equal(saved.record.paymentStatus, 'not_integrated');
  assert.equal(consumedId, 99);
});

test('failed fare recalculation rolls back and does not insert a ticket', async () => {
  const connection = fakeConnection();
  let insertCalled = false;

  await assert.rejects(issuePassengerTicket({
    passengerId: 12,
    registrationNumber: 'TEST-BUS-001',
    destinationStopSequence: 5,
    passengerCounts: [{ category: 'general', count: 1 }],
    bookingToken: TEST_BOOKING_TOKEN,
  }, {
    pool: { async getConnection() { return connection; } },
    async lockActivePassengerBookingScan() { return sampleScan; },
    async createFareQuote() { throw new Error('Trip changed before ticket confirmation.'); },
    async insertPassengerTicket() { insertCalled = true; },
  }), /Trip changed/);

  assert.deepEqual(connection.calls, ['begin', 'rollback', 'release']);
  assert.equal(insertCalled, false);
});
