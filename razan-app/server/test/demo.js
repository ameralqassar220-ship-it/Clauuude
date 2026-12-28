// Runs the server against an in-memory Odoo with sample data. Staff login: driver / demo
import { readFileSync } from 'node:fs';
import { createAi } from '../src/ai.js';
import { createApp } from '../src/app.js';
import { fakeOdoo } from './fake-odoo.js';

const data = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
// With ANTHROPIC_API_KEY and AI_MODEL set the AI is real; otherwise it returns these fixed samples.
const samples = {
  readList: async () => ({
    is_cutting_list: true, unit: null, kind: 'door', system: null, handle: 'full', color: 'black', glass: 'tinted_black', total_pieces_written: 5,
    rows: [
      { height: 209.5, width: 47.2, qty: 2, side: 'left', note: '', unsure: false },
      { height: 209.5, width: 47.2, qty: 2, side: 'right', note: '', unsure: false },
      { height: 71.8, width: 39.6, qty: 1, side: null, note: '', unsure: true },
    ],
    comment: 'Demo sample, not your photo. The width in row 3 is hard to read.',
  }),
  answer: async () => ({ reply: 'Demo sample answer. For a slim 2x2 glass door, use the slim hinges below. How tall is the door?', productIds: [2258, 2263], nextStep: 'cut_to_size' }),
};
const ai = process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL ? createAi({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.AI_MODEL }) : samples;
const odoo = fakeOdoo(data);
await new Promise((r) => odoo.server.listen(0, '127.0.0.1', r));
const port = Number(process.env.PORT ?? 8080);
createApp(
  { url: `http://127.0.0.1:${odoo.server.address().port}`, db: 'demo', companyId: 2, apiKey: 'demo-key', sessionSecret: 'demo'.repeat(10), corsOrigin: '*' },
  { get: () => data },
  ai,
).listen(port, () => console.log(`Demo server on port ${port}. Staff login: driver / demo`));
