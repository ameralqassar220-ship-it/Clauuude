import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { normalisePhone, orderStatus } from '../src/orders.js';
import { endOfDubaiDay } from '../src/staff.js';
import { fakeOdoo } from './fake-odoo.js';

const data = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const variant = data.products[0].variants[0];
let odoo, app, base;

before(async () => {
  odoo = fakeOdoo(data);
  await new Promise((r) => odoo.server.listen(0, '127.0.0.1', r));
  app = createApp({ url: `http://127.0.0.1:${odoo.server.address().port}`, db: 'demo', companyId: 2, apiKey: 'demo-key', sessionSecret: 's'.repeat(32), trustProxy: true }, { get: () => data });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); odoo.server.close(); });

let visitor = 0;
async function call(path, { body, token, ip = `10.0.0.${++visitor}` } = {}) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'x-forwarded-for': `1.1.1.1, ${ip}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return { status: res.status, body: await res.json(), renewed: res.headers.get('x-session-token') };
}
const order = (extra = {}) => ({
  id: randomUUID(), name: 'Test Customer', phone: '050 123 4567', method: 'delivery', emirate: 'DU', address: 'Street 1',
  lines: [{ variantId: variant.id, qty: 2, note: '2400 x 600 mm' }], lang: 'en', ...extra,
});
const login = async () => (await call('/v1/staff/login', { body: { login: 'driver', password: 'demo' } })).body.token;

test('an order reaches Odoo once, even when sent twice', async () => {
  const o = order();
  const [a, b] = await Promise.all([call('/v1/orders', { body: o }), call('/v1/orders', { body: o })]);
  const c = await call('/v1/orders', { body: o });
  assert.equal(a.status, 200);
  assert.equal(a.body.total, variant.price * 2);
  assert.deepEqual([b.body, c.body], [a.body, a.body]);
  const rows = odoo.db['sale.order'].filter((r) => r.origin === `APP/${o.id}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].company_id, 2);
  assert.match(rows[0].order_line[1][2].name, /2400 x 600/);
});

test("a stranger typing an existing customer's phone is not attached to that customer", async () => {
  await call('/v1/orders', { body: order({ phone: '+971500000001' }) });
  assert.notEqual(odoo.db['sale.order'].at(-1).partner_id[0], 11);
});

test('bad orders are refused', async () => {
  const cases = [{ phone: '12' }, { name: ' ' }, { lines: [] }, { emirate: 'toString' }, { address: '' }, { lines: [{ variantId: variant.id, qty: 0.5 }] }, { method: 'pickup' }];
  for (const c of cases) assert.equal((await call('/v1/orders', { body: order(c) })).status, 400, JSON.stringify(c));
  assert.equal((await call('/v1/orders', { body: order({ lines: [{ variantId: 1, qty: 1 }] }) })).body.error, 'item_unavailable');
});

test('tracking needs the matching phone and gives nothing away', async () => {
  const ok = await call('/v1/orders/track', { body: { ref: 's00900', phone: '0500000002' } });
  assert.equal(ok.body.status, 'ready');
  assert.match(ok.body.payUrl, /\/my\/orders\/900\?access_token/);
  const wrong = await call('/v1/orders/track', { body: { ref: 'S00900', phone: '0500000009' } });
  const missing = await call('/v1/orders/track', { body: { ref: 'S99999', phone: '0500000002' } });
  assert.deepEqual([wrong.status, wrong.body], [missing.status, missing.body]);
  assert.equal(wrong.status, 404);
});

test('only staff can sign in', async () => {
  const attempt = async (l, p) => (await call('/v1/staff/login', { body: { login: l, password: p } })).body.error;
  assert.equal(await attempt('driver', 'wrong'), 'bad_login');
  assert.equal(await attempt('customer', 'demo'), 'not_staff');
  assert.equal(await attempt('2fa', 'demo'), 'two_factor');
  assert.equal((await call('/v1/staff/deliveries')).status, 401);
  assert.equal((await call('/v1/staff/deliveries', { token: 'forged' })).status, 401);
});

test('password guessing is limited per account across addresses', async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await call('/v1/staff/login', { body: { login: 'victim', password: `${i}` } });
  assert.equal(last.status, 429);
});

test('delivery lists include late ones today and stay inside the company', async () => {
  const token = await login();
  const today = (await call('/v1/staff/deliveries?scope=today', { token })).body.items.map((d) => d.id);
  assert.deepEqual(today, [501, 502, 503]);
  assert.deepEqual((await call('/v1/staff/deliveries?scope=upcoming', { token })).body.items.map((d) => d.id), [504, 506]);
  assert.equal((await call('/v1/staff/deliveries/507', { token })).status, 404);
});

test('a delivery goes out, is handed over once, and the customer sees it', async () => {
  const token = await login();
  const track = async () => (await call('/v1/orders/track', { body: { ref: 'S00900', phone: '0500000002' } })).body.status;
  assert.equal((await call('/v1/staff/deliveries/502/start', { token, body: {} })).body.status, 'out');
  assert.equal(await track(), 'out');
  const done = { receivedBy: 'Site foreman', photo: '/9j/AAAA' };
  assert.equal((await call('/v1/staff/deliveries/502/complete', { token, body: done })).body.status, 'delivered');
  await call('/v1/staff/deliveries/502/complete', { token, body: done });
  assert.equal(await track(), 'delivered');
  const notes = odoo.db['mail.message'].filter((m) => m.res_id === 502 && m.body.includes('DELIVERED'));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].author, 'Demo Driver');
  assert.equal(notes[0].attachment_ids.length, 1);
});

test('part deliveries are flagged for the office; unready ones are refused', async () => {
  const token = await login();
  const part = await call('/v1/staff/deliveries/506/complete', { token, body: { receivedBy: 'A' } });
  assert.equal(part.body.needsOffice, true);
  assert.equal((await call('/v1/staff/deliveries/503/start', { token, body: {} })).body.error, 'not_ready');
  assert.equal((await call('/v1/staff/deliveries/501/complete', { token, body: { receivedBy: 'A', photo: '<svg>' } })).status, 400);
});

test('an expired Odoo session asks for a new sign-in', async () => {
  const token = await login();
  odoo.rotate();
  assert.equal((await call('/v1/staff/orders', { token })).body.error, 'session_expired');
});

test('phones, statuses and the Dubai day', () => {
  for (const p of ['0501234567', '501234567', '+971 50 123 4567', '00971501234567', '+971 0501234567', '٠٥٠١٢٣٤٥٦٧']) assert.equal(normalisePhone(p), '+971501234567', p);
  assert.equal(normalisePhone('+96812345678'), '+96812345678');
  assert.equal(normalisePhone('abc'), null);
  assert.equal(orderStatus('draft', [], new Set()), 'received');
  assert.equal(orderStatus('sale', [{ id: 1, state: 'done' }, { id: 2, state: 'confirmed' }], new Set([1])), 'confirmed');
  assert.equal(new Date(endOfDubaiDay(Date.parse('2026-12-28T21:00:00Z'))).toISOString(), '2026-12-29T20:00:00.000Z');
});
