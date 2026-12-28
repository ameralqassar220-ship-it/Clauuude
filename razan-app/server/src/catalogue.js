import { readFileSync } from 'node:fs';
import { fetchCatalogue } from './storefront.js';

/** Serves the last good catalogue; a failed refresh never empties the shop. */
export function liveCatalogue(url, everyMs = 60 * 60_000) {
  let current = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
  const refresh = async () => {
    try {
      const next = await fetchCatalogue(url);
      if (next.products.length < current.products.length / 2) throw new Error(`only ${next.products.length} products came back`);
      current = next;
    } catch (e) {
      console.error('Catalogue refresh failed, keeping the last copy:', e.message);
    }
  };
  return {
    get: () => current,
    start() {
      refresh();
      setInterval(refresh, everyMs).unref();
    },
  };
}
