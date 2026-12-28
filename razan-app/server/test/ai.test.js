import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createAi } from '../src/ai.js';
import { createApp } from '../src/app.js';
import { describeList, parseLists } from '../src/cutting.js';
import { fakeOdoo } from './fake-odoo.js';

const data = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const JPEG = '/9j/AAAA';
let api, odoo, app, base, next;
const sent = [];
const reply = (content, stop_reason = 'end_turn') => ({
  status: 200,
  body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'test-model', content, stop_reason, usage: { input_tokens: 1, output_tokens: 1 } },
});
const json = (o) => reply([{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: JSON.stringify(o) }]);
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

before(async () => {
  api = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    sent.push({ headers: req.headers, body: JSON.parse(raw) });
    res.writeHead(next.status, { 'content-type': 'application/json' }).end(JSON.stringify(next.body));
  });
  odoo = fakeOdoo(data);
  const url = await listen(odoo.server);
  const ai = createAi({ apiKey: 'test', model: 'test-model', baseURL: await listen(api) });
  app = createApp({ url, db: 'demo', companyId: 2, apiKey: 'demo-key', sessionSecret: 's'.repeat(32), trustProxy: true, aiDailyLimit: 12 }, { get: () => data }, ai);
  base = await listen(app);
});
after(() => [api, odoo.server, app].forEach((s) => s.close()));

let visitor = 0;
const post = async (path, body) => {
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': `10.1.0.${++visitor}` } });
  return { status: res.status, body: await res.json() };
};
const row = { height: 209.5, width: 47.2, qty: 1, side: 'left', note: '', unsure: false };
const scan = { is_cutting_list: true, unit: null, kind: 'door', system: null, handle: 'full', color: 'black', glass: null, total_pieces_written: 4, rows: [row], comment: '' };

test('a scan sends the photo and returns numbers exactly as read, without guessing a unit', async () => {
  next = json(scan);
  const res = await post('/v1/scan', { photo: JPEG, lang: 'ar' });
  assert.equal(res.status, 200);
  assert.equal(res.body.unit, null);
  assert.deepEqual(res.body.rows[0], row);
  const { body, headers } = sent.at(-1);
  assert.equal(body.messages[0].content[0].source.data, JPEG);
  assert.match(body.messages[0].content[1].text, /Arabic/);
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.match(headers['anthropic-beta'], /server-side-fallback/);
});

test('a photo that is not a list returns no rows; a file that is not a photo is refused', async () => {
  next = json({ ...scan, is_cutting_list: false, comment: 'This is a cat.' });
  assert.deepEqual((await post('/v1/scan', { photo: JPEG })).body.rows, []);
  assert.equal((await post('/v1/scan', { photo: 'hello' })).status, 400);
});

test('answers only link to products that exist, and long chats are trimmed', async () => {
  next = json({ reply: 'Use these.', product_ids: [2258, 999999, 2258], next_step: 'none' });
  const messages = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i}` }));
  const res = await post('/v1/assistant', { messages });
  assert.deepEqual(res.body, { reply: 'Use these.', productIds: [2258], nextStep: 'none' });
  const { body } = sent.at(-1);
  assert.equal(body.messages[0].role, 'user');
  assert.ok(body.messages.length <= 12);
  assert.match(body.system[0].text, /Air Hinges 90 Degree/);
  assert.equal((await post('/v1/assistant', { messages: [{ role: 'system', text: 'x' }] })).status, 400);
});

test('refused, cut-off and failed AI requests give a clear error', async () => {
  const ask = () => post('/v1/assistant', { messages: [{ role: 'user', text: 'hi' }] });
  next = reply([], 'refusal');
  assert.equal((await ask()).body.error, 'ai_failed');
  next = reply([{ type: 'text', text: '{"reply":"ha' }], 'max_tokens');
  assert.equal((await ask()).body.error, 'ai_failed');
  next = { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'no' } } };
  assert.equal((await ask()).body.error, 'ai_off');
});

const list = { kind: 'door', system: 'slim', handle: 'full', color: 'black', glass: 'tinted_black', note: '', rows: [{ height: 2095, width: 472, qty: 4, side: 'left', note: '' }] };

test('an order with only cut pieces reaches Odoo with every size', async () => {
  const id = randomUUID();
  const res = await post('/v1/orders', { id, name: 'A', phone: '0501234567', method: 'pickup', branch: 'rak', lines: [], lists: [list] });
  assert.equal(res.status, 200);
  const note = odoo.db['sale.order'].find((o) => o.origin === `APP/${id}`).order_line[0][2];
  assert.equal(note.display_type, 'line_note');
  assert.match(note.name, /H 2095 x W 472 mm, qty 4, hinges left/);
  assert.match(odoo.db['mail.message'].at(-1).body, /still need a price/);
});

test('sizes that cannot be made are refused', () => {
  const rows = (...r) => [{ ...list, rows: r.map((x) => ({ qty: 1, ...x })) }];
  const refused = (lists) => assert.throws(() => parseLists(lists), { code: 'size_out_of_range' });
  refused(rows({ height: 3001, width: 400 }));
  refused(rows({ height: 5, width: 400 }));
  refused([{ kind: 'glass', glass: 'clear', rows: [{ height: 3400, width: 2200, qty: 1 }] }]);
  assert.equal(parseLists([{ kind: 'glass', glass: 'clear', rows: [{ height: 2100, width: 3600, qty: 1 }] }]).length, 1);
  assert.throws(() => parseLists([{ ...list, system: 'gola' }]), { code: 'invalid' });
  assert.throws(() => parseLists([{ ...list, color: 'toString' }]), { code: 'invalid' });
  assert.match(describeList(parseLists([{ ...list, kind: 'profile', rows: [{ height: 600, qty: 2 }] }])[0], 1), /600 mm long, qty 2/);
});

test('the daily AI cap holds for everyone together', async () => {
  next = json({ reply: 'ok', product_ids: [], next_step: 'none' });
  let last;
  for (let i = 0; i < 12; i++) last = await post('/v1/assistant', { messages: [{ role: 'user', text: 'hi' }] });
  assert.equal(last.body.error, 'too_many');
});
