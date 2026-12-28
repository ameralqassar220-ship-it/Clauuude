// Runs the server against an in-memory Odoo with sample data. Staff login: driver / demo
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { fakeOdoo } from './fake-odoo.js';

const data = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const odoo = fakeOdoo(data);
await new Promise((r) => odoo.server.listen(0, '127.0.0.1', r));
const port = Number(process.env.PORT ?? 8080);
createApp(
  { url: `http://127.0.0.1:${odoo.server.address().port}`, db: 'demo', companyId: 2, apiKey: 'demo-key', sessionSecret: 'demo'.repeat(10), corsOrigin: '*' },
  { get: () => data },
).listen(port, () => console.log(`Demo server on port ${port}. Staff login: driver / demo`));
