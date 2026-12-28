import { ApiError } from './errors.js';
import { iso, outForDelivery, OUT_MARKER } from './orders.js';

const DONE_MARKER = '[APP:DELIVERED]';
const DUBAI = 4 * 3600_000;
const FIELDS = ['name', 'origin', 'partner_id', 'scheduled_date', 'date_done', 'state', 'user_id'];
const PAGE = 60;

const odooTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
/** Midnight tonight in the UAE, as a UTC timestamp. */
export const endOfDubaiDay = (now) => Math.floor((now + DUBAI) / 86_400_000 + 1) * 86_400_000 - DUBAI;

// Partner names come back as "Company, Contact" for delivery addresses.
const shape = (p, partner, out) => ({
  id: p.id,
  ref: p.name,
  order: p.origin || null,
  customer: partner?.name || partner?.parent_name || p.partner_id?.[1] || '',
  area: partner?.city || partner?.state_id?.[1] || '',
  scheduled: iso(p.scheduled_date),
  done: iso(p.date_done),
  driver: p.user_id?.[1] ?? null,
  status: p.state === 'done' ? 'delivered' : p.state === 'cancel' ? 'cancelled' : out.has(p.id) ? 'out' : p.state === 'assigned' ? 'ready' : 'waiting',
});

const read = (odoo) => (model, method, params) => odoo(model, method, [], params);

async function partnersOf(odoo, rows) {
  const ids = [...new Set(rows.map((r) => r.partner_id?.[0]).filter(Boolean))];
  if (!ids.length) return new Map();
  const partners = await odoo('res.partner', 'read', [ids], { fields: ['name', 'parent_name', 'phone', 'street', 'street2', 'city', 'state_id'] });
  return new Map(partners.map((p) => [p.id, p]));
}

export async function listDeliveries(odoo, { scope, mine }, companyId, now = Date.now()) {
  const tonight = odooTime(endOfDubaiDay(now));
  const open = ['state', 'not in', ['draft', 'done', 'cancel']];
  const scopes = {
    today: [open, ['scheduled_date', '<', tonight]],
    upcoming: [open, ['scheduled_date', '>=', tonight]],
    done: [['state', '=', 'done'], ['date_done', '>=', odooTime(now - 14 * 86_400_000)]],
  };
  if (!Object.hasOwn(scopes, scope)) throw new ApiError(400, 'invalid', 'scope');
  const domain = [['picking_type_code', '=', 'outgoing'], ['company_id', '=', companyId], ...scopes[scope]];
  if (mine) domain.push(['user_id', '=', odoo.identity.uid]);
  const rows = await odoo('stock.picking', 'search_read', [], {
    domain, fields: FIELDS, limit: PAGE, order: scope === 'done' ? 'date_done desc' : 'scheduled_date asc',
  });
  const partners = await partnersOf(odoo, rows);
  const out = await outForDelivery(read(odoo), rows.map((r) => r.id));
  return { items: rows.map((r) => shape(r, partners.get(r.partner_id?.[0]), out)), limited: rows.length === PAGE };
}

const handoversRecorded = (odoo, id) =>
  odoo('mail.message', 'search_count', [[['model', '=', 'stock.picking'], ['res_id', '=', id], ['body', 'ilike', DONE_MARKER]]]);

async function findPicking(odoo, id, companyId) {
  const rows = await odoo('stock.picking', 'search_read', [], {
    domain: [['id', '=', id], ['picking_type_code', '=', 'outgoing'], ['company_id', '=', companyId]], fields: [...FIELDS, 'note'], limit: 1,
  });
  if (!rows.length) throw new ApiError(404, 'delivery_not_found');
  return rows[0];
}

export async function getDelivery(odoo, id, companyId) {
  const p = await findPicking(odoo, id, companyId);
  const partner = (await partnersOf(odoo, [p])).get(p.partner_id?.[0]);
  const moves = await odoo('stock.move', 'search_read', [], {
    domain: [['picking_id', '=', id], ['state', '!=', 'cancel']], fields: ['product_id', 'product_uom_qty', 'quantity', 'product_uom'],
  });
  const out = await outForDelivery(read(odoo), [id]);
  // Handed over in the app, but Odoo still has the delivery open.
  const needsOffice = p.state === 'assigned' && (await handoversRecorded(odoo, id)) > 0;
  return {
    ...shape(p, partner, out),
    needsOffice,
    phone: partner?.phone || null,
    address: [partner?.street, partner?.street2, partner?.city].filter(Boolean).join(', '),
    note: p.note ? p.note.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '',
    items: moves.map((m) => ({ name: m.product_id[1], qty: m.product_uom_qty, ready: m.quantity, unit: m.product_uom?.[1] ?? '' })),
  };
}

export async function startDelivery(odoo, id, companyId) {
  const current = await getDelivery(odoo, id, companyId);
  if (current.status === 'out') return current;
  if (current.status !== 'ready') throw new ApiError(409, current.status === 'waiting' ? 'not_ready' : 'already_closed');
  await odoo('stock.picking', 'message_post', [[id]], { body: `${OUT_MARKER} Out for delivery with ${odoo.identity.name}.` });
  return { ...current, status: 'out' };
}

export async function completeDelivery(odoo, id, { receivedBy, photo }, companyId) {
  const receiver = typeof receivedBy === 'string' ? receivedBy.trim() : '';
  if (!receiver || receiver.length > 100) throw new ApiError(400, 'invalid', 'receivedBy');
  if (photo != null && (typeof photo !== 'string' || !photo.startsWith('/9j/') || !/^[A-Za-z0-9+/]+=*$/.test(photo))) {
    throw new ApiError(400, 'invalid', 'photo');
  }

  let picking = await findPicking(odoo, id, companyId);
  if (picking.state === 'cancel') throw new ApiError(409, 'already_closed');
  if (!['assigned', 'done'].includes(picking.state)) throw new ApiError(409, 'not_ready');
  if (picking.state === 'assigned') {
    await odoo('stock.picking', 'button_validate', [[id]]);
    picking = await findPicking(odoo, id, companyId);
  }
  // Odoo asks a question (for example about a backorder) instead of closing part deliveries.
  const needsOffice = picking.state !== 'done';

  // Recorded after closing, and only once, so a retry on a bad connection is safe.
  if (!(await handoversRecorded(odoo, id))) {
    let attachmentIds = [];
    if (photo) {
      const created = await odoo('ir.attachment', 'create', [
        [{ name: `delivery-${picking.name.replace(/\W+/g, '-')}.jpg`, datas: photo, mimetype: 'image/jpeg', res_model: 'stock.picking', res_id: id }],
      ]);
      attachmentIds = [created].flat();
    }
    await odoo('stock.picking', 'message_post', [[id]], {
      body: `${DONE_MARKER} Handed over by ${odoo.identity.name}, received by ${receiver}.${needsOffice ? ' Odoo needs a decision before this delivery can close (for example a backorder).' : ''}`,
      attachment_ids: attachmentIds,
    });
  }
  return getDelivery(odoo, id, companyId);
}

export async function listOrders(odoo, { q }, companyId) {
  const domain = [['company_id', '=', companyId]];
  const term = String(q ?? '').trim().slice(0, 60);
  if (term) domain.push('|', '|', ['name', 'ilike', term], ['partner_id.name', 'ilike', term], ['partner_id.phone', 'ilike', term]);
  const rows = await odoo('sale.order', 'search_read', [], {
    domain, fields: ['name', 'partner_id', 'amount_total', 'state', 'date_order', 'delivery_status', 'origin'], limit: PAGE, order: 'date_order desc',
  });
  return {
    items: rows.map((o) => ({
      id: o.id, ref: o.name, customer: o.partner_id?.[1] ?? '', total: o.amount_total, date: iso(o.date_order),
      fromApp: String(o.origin || '').startsWith('APP/'),
      status: o.state === 'cancel' ? 'cancelled' : o.state !== 'sale' ? 'quotation' : o.delivery_status === 'full' ? 'delivered' : 'confirmed',
    })),
    limited: rows.length === PAGE,
  };
}
