import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pool } from '../config/database.js';
import { startPassCheckout, verifyPassCheckout } from '../services/passPaymentService.js';
import { isValidSignature } from '../services/razorpay.js';
import { issuePass } from '../controllers/passController.js';

test('payment signatures bind both order and payment references', () => {
  const config = { keySecret: 'pass-test-secret' };
  const signature = createHmac('sha256', config.keySecret).update('order_1|pay_1').digest('hex');
  assert.equal(isValidSignature(config, 'order_1', 'pay_1', signature), true);
  assert.equal(isValidSignature(config, 'order_2', 'pay_1', signature), false);
  assert.equal(isValidSignature(config, 'order_1', 'pay_2', signature), false);
  assert.equal(isValidSignature(config, 'order_1', 'pay_1', 'invalid'), false);
});

// Explicit opt-in uses session-local temporary tables and a simulated gateway.
// No persisted passenger records or Razorpay payments are created.
test('pass checkout with MySQL transactions', { skip: process.env.BMTC_PASS_PAYMENT_DB_TEST !== '1' }, async (t) => {
  const connection = await pool.getConnection();
  const originalEnvironment = { ...process.env };
  t.after(async () => {
    t.mock.restoreAll();
    process.env = originalEnvironment;
    connection.destroy();
    await pool.end();
  });
  await connection.query('CREATE TEMPORARY TABLE pass_test_template LIKE commuter_passes');
  await connection.query('CREATE TEMPORARY TABLE commuter_passes LIKE pass_test_template');
  await connection.query('CREATE TEMPORARY TABLE order_test_template LIKE pass_payment_orders');
  await connection.query('CREATE TEMPORARY TABLE pass_payment_orders LIKE order_test_template');
  await connection.query(`CREATE TEMPORARY TABLE passengers (
    passenger_id BIGINT UNSIGNED PRIMARY KEY, is_active BOOLEAN,
    senior_verification_status VARCHAR(20)) ENGINE=InnoDB`);
  await connection.query("INSERT INTO passengers VALUES (1, TRUE, 'verified'), (2, TRUE, 'pending')");
  t.mock.method(pool, 'getConnection', async () => ({
    execute: connection.execute.bind(connection),
    beginTransaction: connection.beginTransaction.bind(connection),
    commit: connection.commit.bind(connection),
    rollback: connection.rollback.bind(connection),
    release() {},
  }));
  t.mock.method(pool, 'execute', connection.execute.bind(connection));
  await connection.query('CREATE TEMPORARY TABLE passenger_concessions (passenger_id BIGINT UNSIGNED, concession VARCHAR(20), verified_until DATE)');
  await connection.query("INSERT INTO passenger_concessions VALUES (1, 'senior_citizen', CURRENT_DATE)");
  process.env.PAYMENT_PROVIDER = 'razorpay_test';
  process.env.RZP_KEY_ID = 'rzp_test_Fixture';
  process.env.RZP_KEY_SECRET = 'pass-test-secret';
  const orders = new Map();
  const payments = new Map();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    let data;
    if (path === '/v1/orders' && options.method === 'POST') {
      data = { ...JSON.parse(options.body), id: `order_Test${orders.size + 1}` };
      orders.set(data.id, data);
    } else if (/^\/v1\/orders\/order_Test\d+\/payments$/.test(path)) {
      data = { items: [...payments.values()].filter(p => p.order_id === path.split('/')[3]) };
    } else if (path.startsWith('/v1/payments/')) {
      data = payments.get(path.split('/').at(-1));
    }
    assert.ok(data, `Unexpected simulated gateway request ${path}`);
    return { ok: true, json: async () => data };
  });
  const catalog = JSON.parse(await readFile(new URL('../database/data/ordinary_pass_options.json', import.meta.url), 'utf8'));
  const options = catalog.options.map(option => ({ ...option, currency: catalog.currency }));
  function capture(order, overrides = {}) {
    const payment = { id: `pay_Test${payments.size + 1}`, order_id: order.orderId,
      amount: order.amount, currency: order.currency, status: 'captured', amount_refunded: 0, ...overrides };
    payments.set(payment.id, payment);
    return { orderId: order.orderId, paymentId: payment.id,
      signature: createHmac('sha256', process.env.RZP_KEY_SECRET).update(`${order.orderId}|${payment.id}`).digest('hex') };
  }
  for (const option of options) {
    await t.test(`issues ${option.code} once after captured payment`, async () => {
      const { order } = await startPassCheckout(1, option);
      assert.equal(order.amount, option.price * 100);
      const retry = await startPassCheckout(1, option);
      assert.equal(retry.order.orderId, order.orderId);
      const proof = capture(order);
      const pass = await verifyPassCheckout(1, proof);
      assert.equal(pass.paymentStatus, 'paid');
      assert.equal(pass.optionCode, option.code);
      assert.equal(pass.fare.amount, option.price);
      assert.match(pass.qrValue, /^bmtc:\/\/commuter-pass\/[a-f0-9-]+$/);
      assert.equal((await verifyPassCheckout(1, proof)).id, pass.id);
      assert.equal((await startPassCheckout(1, option, order.orderId)).pass.id, pass.id);
    });
  }
  await t.test('rejects ineligible senior before creating a provider order', async () => {
    const count = orders.size;
    await assert.rejects(startPassCheckout(2, options.find(o => o.requiresSeniorVerification)), { status: 403 });
    assert.equal(orders.size, count);
  });
  await t.test('recovers a captured payment after an interrupted browser callback', async () => {
    const { order } = await startPassCheckout(1, options[0]);
    capture(order);
    const recovered = await startPassCheckout(1, options[0]);
    assert.equal(recovered.pass.paymentStatus, 'paid');
    assert.equal((await startPassCheckout(1, options[0], order.orderId)).pass.id, recovered.pass.id);
  });
  await t.test('rejects incorrect amount, unconfirmed payment, bad signature, and another passenger', async () => {
    const { order } = await startPassCheckout(1, options[0]);
    const proof = capture(order, { amount: 1 });
    await assert.rejects(verifyPassCheckout(1, proof), { status: 409 });
    payments.get(proof.paymentId).amount = order.amount;
    payments.get(proof.paymentId).status = 'authorized';
    await assert.rejects(verifyPassCheckout(1, proof), { status: 409 });
    await assert.rejects(startPassCheckout(1, options[0]), { status: 409 });
    await assert.rejects(verifyPassCheckout(1, { ...proof, signature: '0'.repeat(64) }), { status: 400 });
    await assert.rejects(verifyPassCheckout(2, proof), { status: 404 });
    const [rows] = await connection.execute('SELECT commuter_pass_id FROM pass_payment_orders WHERE provider_order_id = ?', [order.orderId]);
    assert.equal(rows[0].commuter_pass_id, null);
  });
  await t.test('legacy issue endpoint requires checkout in Razorpay mode', async () => {
    const response = { status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } };
    await issuePass({ body: { optionCode: options[0].code }, auth: { passengerId: 1 } }, response, error => { throw error; });
    assert.equal(response.code, 402);
  });
});
