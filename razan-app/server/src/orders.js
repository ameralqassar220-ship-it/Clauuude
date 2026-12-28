import { describeList, parseLists } from './cutting.js';
import { ApiError } from './errors.js';

export const OUT_MARKER = '[APP:OUT]';
export const EMIRATES = {
  RK: 'Ras Al Khaimah', UQ: 'Umm Al Quwain', DU: 'Dubai', SH: 'Sharjah', AJ: 'Ajman', AZ: 'Abu Dhabi', FU: 'Fujairah',
};
export const BRANCHES = { rak: 'Ras Al Khaimah showroom', uaq: 'Umm Al Quwain showroom' };

const text = (value, max, field, required = true) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if ((required && !v) || v.length > max) throw new ApiError(400, 'invalid', field);
  return v;
};

/** Normalises UAE local numbers (050…, 971…, +971…) and keeps other international ones. */
export function normalisePhone(input) {
  const western = String(input ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  let digits = western.replace(/\D/g, '').replace(/^00/, '');
  if (/^0\d{8,9}$/.test(digits)) digits = `971${digits.slice(1)}`;
  else if (/^5\d{8}$/.test(digits)) digits = `971${digits}`;
  digits = digits.replace(/^9710/, '971');
  return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null;
}

export function parseOrder(body, variants) {
  const id = text(body?.id, 36, 'id');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(400, 'invalid', 'id');
  const phone = normalisePhone(body.phone);
  if (!phone) throw new ApiError(400, 'invalid', 'phone');
  const email = text(body.email, 120, 'email', false);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new ApiError(400, 'invalid', 'email');
  if (!['delivery', 'pickup'].includes(body.method)) throw new ApiError(400, 'invalid', 'method');
  const delivery = body.method === 'delivery';
  if (delivery && !Object.hasOwn(EMIRATES, body.emirate)) throw new ApiError(400, 'invalid', 'emirate');
  if (!delivery && !Object.hasOwn(BRANCHES, body.branch)) throw new ApiError(400, 'invalid', 'branch');
  const lists = parseLists(body.lists);
  if (!Array.isArray(body.lines) || (!body.lines.length && !lists.length) || body.lines.length > 50) throw new ApiError(400, 'invalid', 'lines');
  const lines = body.lines.map((l) => {
    if (!Number.isInteger(l?.qty) || l.qty < 1 || l.qty > 999) throw new ApiError(400, 'invalid', 'lines');
    const variant = variants.get(l.variantId);
    if (!variant?.available) throw new ApiError(409, 'item_unavailable');
    return { variantId: l.variantId, qty: l.qty, note: text(l.note, 500, 'lines', false) };
  });
  return {
    id: id.toLowerCase(), phone, email, delivery, lines, lists,
    name: text(body.name, 100, 'name'),
    emirate: delivery ? body.emirate : null,
    branch: delivery ? null : body.branch,
    address: delivery ? text(body.address, 300, 'address') : '',
    notes: text(body.notes, 1000, 'notes', false),
    lang: body.lang === 'ar' ? 'ar' : 'en',
  };
}

const first = (rows) => rows[0] ?? null;

async function country(odoo) {
  return first(await odoo('res.country', 'search_read', { domain: [['code', '=', 'AE']], fields: ['id'], limit: 1 }))?.id;
}

const summary = (o) => ({ ref: o.name, total: o.amount_total });

export async function placeOrder(odoo, order, companyId) {
  const origin = `APP/${order.id}`;
  const existing = first(
    await odoo('sale.order', 'search_read', { domain: [['origin', '=', origin]], fields: ['name', 'amount_total'], limit: 1 }),
  );
  if (existing) return summary(existing);

  // Only reuse contacts this app created. Matching any customer by phone would let a stranger
  // who types that number receive the customer's private prices.
  const ref = `APP${order.phone}`;
  const countryId = await country(odoo);
  const base = { phone: order.phone, company_id: companyId, ...(countryId ? { country_id: countryId } : {}) };
  let partnerId = first(
    await odoo('res.partner', 'search_read', { domain: [['ref', '=', ref]], fields: ['id'], limit: 1 }),
  )?.id;
  partnerId ??= first(
    await odoo('res.partner', 'create', { vals_list: [{ ...base, name: order.name, ref, ...(order.email ? { email: order.email } : {}) }] }),
  );

  let shippingId = partnerId;
  if (order.delivery) {
    const state = countryId && first(
      await odoo('res.country.state', 'search_read', {
        domain: [['country_id', '=', countryId], ['code', '=', order.emirate]], fields: ['id'], limit: 1,
      }),
    );
    shippingId = first(
      await odoo('res.partner', 'create', {
        vals_list: [{
          ...base, name: order.name, parent_id: partnerId, type: 'delivery',
          street: order.address, city: EMIRATES[order.emirate], ...(state ? { state_id: state.id } : {}),
        }],
      }),
    );
  }

  const orderLines = order.lines.flatMap((l) => [
    [0, 0, { product_id: l.variantId, product_uom_qty: l.qty }],
    ...(l.note ? [[0, 0, { display_type: 'line_note', name: `Customer note: ${l.note}` }]] : []),
  ]);
  orderLines.push(...order.lists.map((l, i) => [0, 0, { display_type: 'line_note', name: describeList(l, i + 1) }]));
  const orderId = first(
    await odoo('sale.order', 'create', {
      vals_list: [{ partner_id: partnerId, partner_shipping_id: shippingId, company_id: companyId, origin, order_line: orderLines }],
    }),
  );

  // The order exists from here on, so a failed note must not look like a failed order.
  await odoo('sale.order', 'message_post', {
    ids: [orderId],
    body: [
      'Order from the Razan app.',
      order.lists.length && 'Includes cut-to-size pieces that still need a price.',
      order.delivery ? `Delivery to ${EMIRATES[order.emirate]}: ${order.address}.` : `Pickup from ${BRANCHES[order.branch]}.`,
      `Contact: ${order.name}, ${order.phone}${order.email ? `, ${order.email}` : ''}.`,
      `App language: ${order.lang === 'ar' ? 'Arabic' : 'English'}.`,
      order.notes && `Customer notes: ${order.notes}`,
    ].filter(Boolean).join(' '),
  }).catch((e) => console.error('Order note failed:', e.message));

  return summary(first(await odoo('sale.order', 'read', { ids: [orderId], fields: ['name', 'amount_total'] })));
}

export function orderStatus(orderState, pickings, outIds) {
  if (orderState === 'cancel') return 'cancelled';
  if (orderState !== 'sale') return 'received';
  const live = pickings.filter((p) => p.state !== 'cancel');
  if (live.length && live.every((p) => p.state === 'done')) return 'delivered';
  if (live.some((p) => p.state !== 'done' && outIds.has(p.id))) return 'out';
  return live.some((p) => p.state === 'assigned') ? 'ready' : 'confirmed';
}

const tail = (phone) => String(phone || '').replace(/\D/g, '').slice(-9);

export async function trackOrder(odoo, { ref, phone }, companyId, url) {
  const name = text(ref, 40, 'ref').toUpperCase();
  const wanted = normalisePhone(phone);
  if (!wanted) throw new ApiError(400, 'invalid', 'phone');
  const order = first(
    await odoo('sale.order', 'search_read', {
      domain: [['name', '=', name], ['company_id', '=', companyId]],
      fields: ['name', 'state', 'amount_total', 'date_order', 'partner_id', 'partner_shipping_id'], limit: 1,
    }),
  );
  const partners = order
    ? await odoo('res.partner', 'read', { ids: [...new Set([order.partner_id[0], order.partner_shipping_id[0]])], fields: ['phone'] })
    : [];
  // Same answer for "no such order" and "wrong phone", so references cannot be probed.
  if (!partners.some((p) => tail(p.phone) === tail(wanted))) throw new ApiError(404, 'order_not_found');

  const [pickings, lines] = await Promise.all([
    odoo('stock.picking', 'search_read', {
      domain: [['sale_id', '=', order.id], ['picking_type_code', '=', 'outgoing']], fields: ['state', 'scheduled_date', 'date_done'],
    }),
    odoo('sale.order.line', 'search_read', {
      domain: [['order_id', '=', order.id], ['display_type', '=', false]], fields: ['product_id', 'product_uom_qty', 'price_total'],
    }),
  ]);
  const outIds = await outForDelivery((...a) => odoo(...a), pickings.map((p) => p.id));
  const status = orderStatus(order.state, pickings, outIds);
  const next = pickings.filter((p) => !['done', 'cancel'].includes(p.state)).map((p) => p.scheduled_date).sort()[0];

  // Odoo's own online quotation page handles signing and payment once the team has sent it.
  let payUrl = null;
  if (['sent', 'sale'].includes(order.state)) {
    const path = await odoo('sale.order', 'get_portal_url', { ids: [order.id] }).catch(() => null);
    if (typeof path === 'string' && path.startsWith('/')) payUrl = url + path;
  }
  return {
    ...summary(order), status, payUrl, date: iso(order.date_order),
    scheduled: status === 'delivered' ? null : iso(next),
    delivered: status === 'delivered' ? iso(pickings.map((p) => p.date_done).filter(Boolean).sort().at(-1)) : null,
    lines: lines.map((l) => ({ name: l.product_id?.[1] ?? '', qty: l.product_uom_qty, total: l.price_total })),
  };
}

/** Odoo datetimes are UTC without a zone. */
export const iso = (value) => (value ? `${String(value).replace(' ', 'T')}Z` : null);

export async function outForDelivery(call, ids) {
  if (!ids.length) return new Set();
  const notes = await call('mail.message', 'search_read', {
    domain: [['model', '=', 'stock.picking'], ['res_id', 'in', ids], ['body', 'ilike', OUT_MARKER]], fields: ['res_id'],
  });
  return new Set(notes.map((n) => n.res_id));
}
