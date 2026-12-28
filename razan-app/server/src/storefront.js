// Reads the catalogue customers already see on the Razan website.
//
// Prices come from the shop's own price endpoint, so tax and pricelists are always
// what the website shows. No Odoo key is needed for this part.

const TOP_CATEGORIES = [
  { id: 1, slug: 'aluminium-profiles-1' },
  { id: 5, slug: 'hardware-5' },
  { id: 10, slug: 'accessories-10' },
  { id: 12, slug: 'glass-display-cabinets-12' },
];

// Used only where Odoo has no Arabic translation for an option yet; Odoo's own text always wins.
const ARABIC = {
  color: 'اللون', size: 'المقاس', direction: 'الاتجاه', movement: 'طريقة الفتح', lighting: 'الإضاءة', left: 'يسار', right: 'يمين',
  'matt black': 'أسود مطفي', 'matt champagne': 'شامبين مطفي', 'matt gold': 'ذهبي مطفي', 'matt bronze': 'برونزي مطفي', 'matt brown': 'بني مطفي',
  silver: 'فضي', 'silver (nickel)': 'فضي (نيكل)', 'type a': 'نوع A', 'type b': 'نوع B', 'type c': 'نوع C', '3 meter': '3 أمتار',
  standard: 'عادي', 'push-to-open': 'فتح بالضغط', 'with led': 'مع إضاءة LED', 'without led': 'بدون إضاءة LED', manual: 'يدوي', electric: 'كهربائي',
};
const localised = (en, ar) => ({ en, ar: ar && ar !== en ? ar : (ARABIC[en.toLowerCase().replace(/\s+/g, ' ')] ?? en) });

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

const clean = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};

/** Product page description as simple blocks the app can render natively. */
export function descriptionBlocks(html) {
  const start = html.search(/<h1[^>]*>/);
  if (start < 0) return [];
  const afterTitle = html.slice(html.indexOf('</h1>', start) + 5);
  const end = afterTitle.search(/<form|js_add_cart_variants|itemprop="offers"|product_price/);
  const section = end < 0 ? '' : afterTitle.slice(0, end);
  const blocks = [];
  for (const m of section.matchAll(/<(h[2-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const text = clean(m[2]);
    if (text) blocks.push({ type: m[1] === 'li' ? 'li' : m[1] === 'p' ? 'p' : 'h', text });
  }
  return blocks;
}

/** Attributes in page order, e.g. Colour → [Matt Black, Silver]. */
export function parseAttributes(html) {
  const out = [];
  const parts = html.split(/<li\s+name="variant_attribute"/).slice(1);
  for (const part of parts) {
    const head = `<li ${part.slice(0, part.indexOf('>') + 1)}`;
    const values = [];
    for (const m of part.matchAll(/<(?:input|option)\b[^>]*data-value-id="[^"]*"[^>]*>/g)) {
      const id = Number(attr(m[0], 'data-value-id'));
      if (!values.some((v) => v.id === id)) values.push({ id, name: attr(m[0], 'data-value-name') });
    }
    if (values.length) out.push({ id: Number(attr(head, 'data-attribute-id')), name: attr(head, 'data-attribute-name'), values });
  }
  return out;
}

export function parseListing(html) {
  const items = [];
  for (const card of html.split(/<form role="article"/).slice(1)) {
    const link = card.match(/href="(?:\/ar)?\/shop\/([^"?#]*?-(\d+))[?#"]/);
    if (link) items.push({ id: Number(link[2]), slug: link[1] });
  }
  return items;
}

const combinations = (attributes) =>
  attributes.reduce((acc, a) => acc.flatMap((c) => a.values.map((v) => [...c, v.id])), [[]]);

async function pool(items, size, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

export async function fetchCatalogue(baseUrl, { fetchImpl = fetch, concurrency = 6 } = {}) {
  const request = async (path, init) => {
    const res = await fetchImpl(baseUrl + path, { ...init, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Shop returned ${res.status} for ${path}`);
    return res;
  };
  const page = async (path) => (await request(path)).text();

  const listing = async (path) => {
    const seen = new Map();
    for (let n = 1; n <= 50; n++) {
      const items = parseListing(await page(n === 1 ? path : `${path}/page/${n}`));
      const fresh = items.filter((i) => !seen.has(i.id));
      if (!fresh.length) break;
      fresh.forEach((i) => seen.set(i.id, i));
      if (items.length < 20) break;
    }
    return [...seen.values()];
  };

  const [all, ...byCategory] = await Promise.all([
    listing('/shop'),
    ...TOP_CATEGORIES.map((c) => listing(`/shop/category/${c.slug}`)),
  ]);

  const products = await pool(all, concurrency, async ({ id, slug }) => {
    const [en, ar] = await Promise.all([page(`/shop/${slug}`), page(`/ar/shop/${slug}`)]);
    const title = (h) => clean(h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '');
    const attrsEn = parseAttributes(en);
    const attrsAr = parseAttributes(ar);
    const attributes = attrsEn.map((a, i) => ({
      id: a.id,
      name: localised(a.name, attrsAr[i]?.name),
      values: a.values.map((v) => ({
        id: v.id,
        name: localised(v.name, attrsAr[i]?.values.find((x) => x.id === v.id)?.name),
      })),
    }));

    const variants = [];
    for (const combination of combinations(attrsEn).slice(0, 60)) {
      const res = await request('/website_sale/get_combination_info', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: { product_template_id: id, product_id: false, combination, add_qty: 1 },
        }),
      });
      const { result } = await res.json();
      if (!result?.product_id || !result.is_combination_possible) continue;
      const picture = await request(`/web/image/product.product/${result.product_id}/image_128`, { method: 'HEAD' });
      variants.push({
        id: result.product_id,
        // Odoo serves a grey placeholder when a variant has no picture of its own.
        photo: !picture.headers.get('content-disposition')?.includes('placeholder'),
        values: combination,
        price: result.price,
        ...(result.has_discounted_price ? { was: result.list_price } : {}),
        unit: result.uom_name || 'Units',
        // Only call something unavailable when the website itself would refuse the order.
        available: !(result.is_storable && !result.allow_out_of_stock_order && result.free_qty <= 0),
      });
    }

    const gallery = [...new Set([...en.matchAll(/\/web\/image\/product\.image\/(\d+)\//g)].map((m) => Number(m[1])))];
    return {
      id,
      slug,
      name: { en: title(en), ar: title(ar) || title(en) },
      category: TOP_CATEGORIES.find((_, i) => byCategory[i].some((p) => p.id === id))?.id ?? null,
      description: { en: descriptionBlocks(en), ar: descriptionBlocks(ar) },
      attributes,
      variants,
      gallery,
    };
  });

  const sellable = products.filter((p) => p.name.en && p.variants.some((v) => v.price > 0));
  if (!sellable.length) throw new Error('The shop returned no products');
  return { syncedAt: new Date().toISOString(), currency: 'AED', baseUrl, products: sellable };
}
