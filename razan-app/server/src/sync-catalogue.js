// Refreshes the catalogue copy bundled with the app and the server: npm run sync
import { writeFile } from 'node:fs/promises';
import { fetchCatalogue } from './storefront.js';

const base = process.env.ODOO_URL ?? 'https://aljanah-almalaky-kitchens1.odoo.com';
const catalogue = await fetchCatalogue(base);
const json = JSON.stringify(catalogue, null, 1);
await writeFile(new URL('../data/catalogue.json', import.meta.url), json);
await writeFile(new URL('../../mobile/src/data/catalogue.json', import.meta.url), json);
console.log(`${catalogue.products.length} products, ${catalogue.products.flatMap((p) => p.variants).length} variants`);
