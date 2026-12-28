import { createServer } from 'node:http';
import { isJpeg, parseChat } from './ai.js';
import { ApiError } from './errors.js';
import { serviceClient, staffClient, staffLogin, staffLogout, tokenBox } from './odoo.js';
import { parseOrder, placeOrder, trackOrder } from './orders.js';
import { completeDelivery, getDelivery, listDeliveries, listOrders, startDelivery } from './staff.js';

const KB = 1024;

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ApiError(413, 'too_large');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // handled below
  }
  throw new ApiError(400, 'invalid', 'body');
}

function rateLimiter() {
  const hits = new Map();
  setInterval(() => {
    for (const [k, v] of hits) if (v.until < Date.now()) hits.delete(k);
  }, 60_000).unref();
  return (key, max, windowMs) => {
    let h = hits.get(key);
    if (!h || h.until < Date.now()) hits.set(key, (h = { count: 0, until: Date.now() + windowMs }));
    if (++h.count > max) throw new ApiError(429, 'too_many');
  };
}

export function createApp(config, catalogue, ai = null) {
  const { companyId, url } = config;
  const odoo = serviceClient(config);
  const box = tokenBox(config.sessionSecret);
  const limit = rateLimiter();
  const placing = new Map();
  const MIN = 60_000;

  // AI requests cost money, so besides the per-visitor limits there is a cap for the whole day.
  const allowAi = (req, kind, max) => {
    if (!ai) throw new ApiError(503, 'ai_off');
    limit(`${kind}:${ip(req)}`, max, 10 * MIN);
    limit('ai:everyone', config.aiDailyLimit ?? 200, 24 * 60 * MIN);
  };

  const ip = (req) => {
    // The hosting proxy appends the real address last; anything before it can be forged.
    const forwarded = config.trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
    return forwarded || req.socket.remoteAddress;
  };

  const staff = (handler) => async (ctx) => {
    const token = ctx.req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new ApiError(401, 'session_expired');
    const client = staffClient(config, box.open(token));
    const before = client.identity;
    try {
      return await handler(ctx, client);
    } finally {
      if (client.identity !== before) ctx.res.setHeader('x-session-token', box.seal(client.identity));
    }
  };

  const routes = [
    ['GET', /^\/health$/, async () => ({ ok: true, orders: Boolean(config.apiKey), ai: Boolean(ai), catalogue: catalogue.get().syncedAt })],
    ['GET', /^\/v1\/catalogue$/, async () => catalogue.get()],
    ['POST', /^\/v1\/orders$/, async ({ req }) => {
      limit(`order:${ip(req)}`, 10, 10 * MIN);
      const variants = new Map(catalogue.get().products.flatMap((p) => p.variants.map((v) => [v.id, v])));
      const order = parseOrder(await readJson(req, 64 * KB), variants);
      // A double tap or a retry while the first request is still running shares its result.
      if (!placing.has(order.id)) {
        placing.set(order.id, placeOrder(odoo, order, companyId).finally(() => placing.delete(order.id)));
      }
      return placing.get(order.id);
    }],
    ['POST', /^\/v1\/orders\/track$/, async ({ req }) => {
      limit(`track:${ip(req)}`, 30, 10 * MIN);
      return trackOrder(odoo, await readJson(req, 4 * KB), companyId, url);
    }],
    ['POST', /^\/v1\/scan$/, async ({ req }) => {
      allowAi(req, 'scan', 15);
      const { photo, lang } = await readJson(req, 7 * KB * KB);
      if (!isJpeg(photo)) throw new ApiError(400, 'invalid', 'photo');
      return ai.readList(photo, lang === 'ar' ? 'ar' : 'en');
    }],
    ['POST', /^\/v1\/assistant$/, async ({ req }) => {
      allowAi(req, 'chat', 30);
      return ai.answer(parseChat(await readJson(req, 128 * KB)), catalogue.get().products);
    }],
    ['POST', /^\/v1\/staff\/login$/, async ({ req }) => {
      const { login, password } = await readJson(req, 4 * KB);
      if (typeof login !== 'string' || typeof password !== 'string' || !login.trim() || !password) throw new ApiError(400, 'invalid', 'login');
      limit(`login:${ip(req)}`, 20, 15 * MIN);
      limit(`login:${login.trim().toLowerCase()}`, 8, 15 * MIN);
      const identity = await staffLogin(config, login.trim(), password);
      return { token: box.seal(identity), name: identity.name };
    }],
    ['POST', /^\/v1\/staff\/logout$/, staff(async (_, client) => {
      await staffLogout(config, client.identity.session);
      return { ok: true };
    })],
    ['GET', /^\/v1\/staff\/deliveries$/, staff(({ query }, c) =>
      listDeliveries(c, { scope: query.get('scope') ?? 'today', mine: query.get('mine') === '1' }, companyId))],
    ['GET', /^\/v1\/staff\/deliveries\/(\d{1,9})$/, staff(({ params }, c) => getDelivery(c, Number(params[0]), companyId))],
    ['POST', /^\/v1\/staff\/deliveries\/(\d{1,9})\/start$/, staff(({ params }, c) => startDelivery(c, Number(params[0]), companyId))],
    ['POST', /^\/v1\/staff\/deliveries\/(\d{1,9})\/complete$/, staff(async ({ params, req }, c) =>
      completeDelivery(c, Number(params[0]), await readJson(req, 6 * KB * KB), companyId))],
    ['GET', /^\/v1\/staff\/orders$/, staff(({ query }, c) => listOrders(c, { q: query.get('q') }, companyId))],
  ];

  return createServer(async (req, res) => {
    const target = new URL(req.url, 'http://localhost');
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (config.corsOrigin) {
      res.setHeader('access-control-allow-origin', config.corsOrigin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-expose-headers', 'x-session-token');
      if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    }
    try {
      for (const [method, pattern, handler] of routes) {
        const params = req.method === method && target.pathname.match(pattern)?.slice(1);
        if (params) return reply(200, await handler({ req, res, params, query: target.searchParams }));
      }
      throw new ApiError(404, 'not_found');
    } catch (error) {
      if (!(error instanceof ApiError)) console.error(error);
      const known = error instanceof ApiError ? error : new ApiError(500, 'server_error');
      reply(known.status, { error: known.code, ...(known.message !== known.code ? { detail: known.message } : {}) });
    }
  });
}
