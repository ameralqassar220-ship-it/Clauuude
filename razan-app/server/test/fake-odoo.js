// A small in-memory stand-in for Odoo 19, for tests and the demo. It never talks to the real one.
import { createServer } from 'node:http';

const inDays = (d, h = 9) => {
  const t = new Date(Date.now() + d * 86_400_000);
  t.setUTCHours(h, 0, 0, 0);
  return t.toISOString().slice(0, 19).replace('T', ' ');
};

export function fakeOdoo({ products = [] } = {}) {
  let nextId = 5000;
  const price = new Map(products.flatMap((p) => p.variants.map((v) => [v.id, { price: v.price, name: p.name.en }])));
  const partner = (id, name, phone, city, street) => ({ id, name, phone, city, street, street2: false, state_id: false, parent_name: false, ref: false });
  const picking = (id, partnerId, state, scheduled, extra = {}) => ({
    id, name: `WH/OUT/00${id}`, origin: `S00${id}`, partner_id: [partnerId, 'x'], scheduled_date: scheduled, date_done: false, state,
    user_id: [7, 'Demo Driver'], note: false, picking_type_code: 'outgoing', company_id: 2, sale_id: false, ...extra,
  });
  const move = (id, pickingId, name, qty, ready = qty) => ({
    id, picking_id: pickingId, product_id: [id, name], product_uom_qty: qty, quantity: ready, product_uom: [1, 'Units'], state: 'assigned',
  });
  const db = {
    'res.country': [{ id: 2, code: 'AE' }],
    'res.country.state': [{ id: 31, country_id: 2, code: 'DU' }, { id: 32, country_id: 2, code: 'RK' }],
    'res.partner': [
      partner(11, 'Sample Joinery Workshop', '+971500000001', 'Sharjah', 'Industrial Area 4, Street 12'),
      partner(12, 'Sample Villa Project', '+971500000002', 'Dubai', 'Al Barsha South, Villa 18'),
      partner(13, 'Sample Fit-Out Office', '+971500000003', 'Ajman', 'Al Jurf 2, Warehouse 7'),
      partner(14, 'Sample Kitchen Studio', '+971500000004', 'Ras Al Khaimah', 'Al Nakheel, Shop 3'),
    ],
    'sale.order': [
      { id: 900, name: 'S00900', partner_id: [12, 'Sample Villa Project'], partner_shipping_id: [12, 'x'], state: 'sale', amount_total: 1276.8, date_order: inDays(-3), company_id: 2, origin: false, delivery_status: 'pending' },
      { id: 901, name: 'S00901', partner_id: [11, 'Sample Joinery Workshop'], partner_shipping_id: [11, 'x'], state: 'sent', amount_total: 453.6, date_order: inDays(-1), company_id: 2, origin: false, delivery_status: false },
    ],
    'sale.order.line': [{ id: 1, order_id: 900, display_type: false, product_id: [1, 'Slim Aluminium Profile 2x2 - Half Handle 2 cm'], product_uom_qty: 8, price_total: 1020.64 }],
    'stock.picking': [
      picking(501, 11, 'assigned', inDays(-1)),
      picking(502, 12, 'assigned', inDays(0, 6), { sale_id: 900 }),
      picking(503, 13, 'confirmed', inDays(0, 10)),
      picking(504, 14, 'assigned', inDays(2), { note: '<p>Call before arriving</p>' }),
      picking(505, 12, 'done', inDays(-2), { date_done: inDays(-2, 11) }),
      picking(506, 11, 'assigned', inDays(3), { partial: true }),
      picking(507, 11, 'assigned', inDays(0), { company_id: 1 }),
    ],
    'stock.move': [
      move(1, 501, 'Air Hinges 90 Degree Soft Close - (Set)', 6), move(2, 501, 'Undermount Drawer Slide - Full Extension Soft Close', 12),
      move(3, 502, 'Slim Aluminium Profile 2x2 - Half Handle 2 cm (Left, Matt Black)', 8), move(4, 502, '3D Slim Hinges 175 degrees', 16),
      move(5, 503, 'Top Track Aluminium Profile for Sliding Door', 4, 1), move(6, 504, '74L Double Wastebasket', 1),
      move(7, 505, 'Gola Aluminium Handle Profile - Standard L Shape', 10), move(8, 506, '360° Rotating Shoe Rack - Large capacity', 2, 1),
    ],
    'mail.message': [],
    'ir.attachment': [],
  };

  const value = (row, field) => {
    const v = field.split('.').reduce((r, k) => (Array.isArray(r) ? db['res.partner'].find((p) => p.id === r[0]) : r)?.[k], row);
    return Array.isArray(v) ? v[0] : v;
  };
  const test = (row, [field, op, want]) => {
    const v = value(row, field);
    if (op === '=') return v === want;
    if (op === '!=') return v !== want;
    if (op === 'in') return want.includes(v);
    if (op === 'not in') return !want.includes(v);
    if (op === 'ilike') return String(v || '').toLowerCase().includes(want.toLowerCase());
    if (op === '<') return v < want;
    if (op === '>=') return v >= want;
    throw new Error(`fake Odoo: operator ${op}`);
  };
  const search = (model, domain) => {
    if (!db[model]) throw new Error(`fake Odoo: model ${model}`);
    const ors = domain.filter((d) => d === '|').length;
    const terms = domain.filter((d) => d !== '|');
    const any = ors ? terms.splice(-(ors + 1)) : [];
    return db[model].filter((r) => terms.every((t) => test(r, t)) && (!any.length || any.some((t) => test(r, t))));
  };
  const pick = (rows, fields) => rows.map((r) => Object.fromEntries([['id', r.id], ...fields.map((f) => {
    if (!(f in r)) throw new Error(`fake Odoo: field ${f}`);
    return [f, r[f]];
  })]));

  const log = [];
  function run(model, method, ids, p, author) {
    log.push({ model, method, ids, p });
    if (method === 'search_read') return pick(search(model, p.domain).slice(0, p.limit ?? 999), p.fields);
    if (method === 'search_count') return search(model, p.domain).length;
    if (method === 'read') return pick(db[model].filter((r) => ids.includes(r.id)), p.fields);
    if (method === 'message_post') {
      db['mail.message'].push({ id: nextId++, model, res_id: ids[0], body: p.body, attachment_ids: p.attachment_ids ?? [], author });
      return nextId;
    }
    if (method === 'get_portal_url') return `/my/orders/${ids[0]}?access_token=demo`;
    if (model === 'stock.picking' && method === 'button_validate') {
      const row = db[model].find((r) => r.id === ids[0]);
      if (row.partial) return { type: 'ir.actions.act_window', res_model: 'stock.backorder.confirmation' };
      Object.assign(row, { state: 'done', date_done: inDays(0, 10) });
      return true;
    }
    if (method === 'create') {
      return p.vals_list.map((vals) => {
        const id = nextId++;
        const row = { id, ...vals };
        if (model === 'res.partner') Object.assign(row, { street2: false, state_id: false, parent_name: false, ref: vals.ref ?? false, city: vals.city ?? false, street: vals.street ?? false });
        if (model === 'sale.order') {
          const lines = vals.order_line.map(([, , l]) => l);
          let total = 0;
          for (const l of lines) {
            const item = price.get(l.product_id);
            const lineTotal = item ? item.price * l.product_uom_qty : 0;
            total += lineTotal;
            db['sale.order.line'].push({ id: nextId++, order_id: id, display_type: false, product_uom_qty: 0, ...l, product_id: item ? [l.product_id, item.name] : false, price_total: lineTotal });
          }
          Object.assign(row, {
            name: `S0${id}`, state: 'draft', amount_total: Math.round(total * 100) / 100, date_order: inDays(0), delivery_status: false,
            partner_id: [vals.partner_id, db['res.partner'].find((x) => x.id === vals.partner_id).name], partner_shipping_id: [vals.partner_shipping_id, 'x'],
          });
        }
        db[model].push(row);
        return id;
      });
    }
    throw new Error(`fake Odoo: ${model}.${method}`);
  }

  let session = 'demo-session-1';
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    const json = (status, value, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value));
    const fault = (code, name, message = '') => json(200, { error: { code, data: { name, message } } });
    try {
      const v2 = req.url.match(/^\/json\/2\/([\w.]+)\/(\w+)$/);
      if (v2) {
        if (req.headers.authorization !== 'bearer demo-key') return json(401, { name: 'Unauthorized' });
        const { ids, context, ...p } = body;
        if (context.allowed_company_ids[0] !== 2) throw new Error('fake Odoo: wrong company');
        return json(200, run(v2[1], v2[2], ids, p, 'service'));
      }
      if (req.url === '/web/session/authenticate') {
        const { login, password } = body.params;
        if (login === '2fa' && password === 'demo') return json(200, { result: { uid: null } });
        if (login === 'customer' && password === 'demo') return json(200, { result: { uid: 9, name: 'Portal', is_internal_user: false } });
        if (login !== 'driver' || password !== 'demo') return fault(200, 'odoo.exceptions.AccessDenied');
        return json(200, { result: { uid: 7, name: 'Demo Driver', is_internal_user: true } }, { 'set-cookie': `session_id=${session}; Path=/; HttpOnly` });
      }
      if (req.headers.cookie !== `session_id=${session}`) return fault(100, 'odoo.http.SessionExpiredException');
      if (req.url === '/web/session/destroy') { session = `${session}x`; return json(200, { result: null }); }
      if (req.url.startsWith('/web/dataset/call_kw/')) {
        const { model, method, args, kwargs } = body.params;
        const creating = method === 'create';
        const counting = method === 'search_count';
        const p = creating ? { vals_list: args[0] } : counting ? { domain: args[0] } : kwargs;
        return json(200, { result: run(model, method, creating || counting ? undefined : args[0], p, 'Demo Driver') });
      }
      json(404, {});
    } catch (e) {
      console.error(e.message);
      json(500, { name: 'error', message: e.message });
    }
  });
  return { server, db, log, rotate: () => (session = `${session}r`), session: () => session };
}
