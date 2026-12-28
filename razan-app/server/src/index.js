import { createApp } from './app.js';
import { liveCatalogue } from './catalogue.js';

const env = process.env;
if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
  console.error('Set SESSION_SECRET to at least 32 random characters.');
  process.exit(1);
}
const url = (env.ODOO_URL ?? 'https://aljanah-almalaky-kitchens1.odoo.com').replace(/\/$/, '');
const config = {
  url,
  db: env.ODOO_DB ?? new URL(url).hostname.split('.')[0],
  companyId: Number(env.ODOO_COMPANY_ID ?? 2),
  apiKey: env.ODOO_API_KEY,
  sessionSecret: env.SESSION_SECRET,
  trustProxy: env.TRUST_PROXY === '1',
  corsOrigin: env.CORS_ORIGIN,
};
if (!config.apiKey) console.warn('ODOO_API_KEY is not set: browsing works, customer orders do not.');

const catalogue = liveCatalogue(url);
catalogue.start();
const port = Number(env.PORT ?? 8080);
createApp(config, catalogue).listen(port, () => console.log(`Razan server on port ${port}`));
