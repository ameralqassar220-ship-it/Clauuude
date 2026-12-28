import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ApiError } from './errors.js';

const TIMEOUT = 30_000;

async function send(url, init) {
  try {
    return await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (cause) {
    console.error('Odoo unreachable:', cause.message);
    throw new ApiError(502, 'odoo_unreachable');
  }
}

/** Odoo 19 JSON-2 API with a service user's key. Used for customer orders. */
export function serviceClient({ url, db, apiKey, companyId }) {
  return async function call(model, method, params = {}) {
    if (!apiKey) throw new ApiError(503, 'not_configured');
    const res = await send(`${url}/json/2/${model}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `bearer ${apiKey}`, 'x-odoo-database': db },
      body: JSON.stringify({ ...params, context: { allowed_company_ids: [companyId], ...params.context } }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      console.error(`Odoo ${model}.${method} failed: ${res.status} ${body?.name ?? ''} ${body?.message ?? ''}`);
      throw new ApiError(502, res.status === 401 || res.status === 403 ? 'odoo_denied' : 'odoo_error');
    }
    return body;
  };
}

// --- Staff: everyone works under their own Odoo login, so Odoo's own permissions apply
// and the history in Odoo shows who did what.

const sessionFrom = (res) => {
  for (const c of res.headers.getSetCookie()) {
    const m = c.match(/^session_id=([^;]+)/);
    if (m) return m[1];
  }
  return null;
};

async function rpc(url, path, params, session) {
  const res = await send(url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(session ? { cookie: `session_id=${session}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params }),
  });
  const body = await res.json().catch(() => null);
  if (!body) throw new ApiError(502, 'odoo_error');
  return { body, session: sessionFrom(res) ?? session };
}

export async function staffLogin({ url, db }, login, password) {
  const { body, session } = await rpc(url, '/web/session/authenticate', { db, login, password });
  if (body.error) {
    if (body.error.data?.name === 'odoo.exceptions.AccessDenied') throw new ApiError(401, 'bad_login');
    console.error('Odoo login failed:', body.error.data?.name);
    throw new ApiError(502, 'odoo_error');
  }
  const info = body.result;
  if (!info?.uid) throw new ApiError(401, 'two_factor');
  if (!info.is_internal_user) throw new ApiError(403, 'not_staff');
  if (!session) throw new ApiError(502, 'odoo_error');
  return { session, uid: info.uid, name: info.name };
}

export function staffClient({ url, companyId }, identity) {
  const client = async (model, method, args = [], kwargs = {}) => {
    const { body, session } = await rpc(
      url,
      `/web/dataset/call_kw/${model}/${method}`,
      { model, method, args, kwargs: { ...kwargs, context: { allowed_company_ids: [companyId], ...kwargs.context } } },
      client.identity.session,
    );
    // Odoo renews session ids every few hours; pass the new one back to the phone.
    if (session !== client.identity.session) client.identity = { ...client.identity, session };
    if (body.error) {
      const name = body.error.data?.name ?? '';
      if (body.error.code === 100 || name.endsWith('SessionExpiredException')) throw new ApiError(401, 'session_expired');
      if (name.endsWith('AccessError')) throw new ApiError(403, 'no_permission');
      if (/(UserError|ValidationError)$/.test(name)) {
        throw new ApiError(409, 'odoo_refused', body.error.data.message);
      }
      console.error(`Odoo ${model}.${method} failed: ${name}`);
      throw new ApiError(502, 'odoo_error');
    }
    return body.result;
  };
  client.identity = identity;
  return client;
}

export async function staffLogout({ url }, session) {
  await rpc(url, '/web/session/destroy', {}, session);
}

/** Tokens are encrypted, so the server stores nothing and the phone cannot read the Odoo session. */
export function tokenBox(secret, maxAgeMs = 14 * 24 * 3600_000) {
  const key = createHash('sha256').update(secret).digest();
  return {
    seal(identity) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(JSON.stringify({ ...identity, at: Date.now() })), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
    },
    open(token) {
      try {
        const raw = Buffer.from(token, 'base64url');
        const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
        d.setAuthTag(raw.subarray(12, 28));
        const { at, ...identity } = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]));
        if (Date.now() - at < maxAgeMs) return identity;
      } catch {
        // fall through: tampered, truncated or sealed with an old secret
      }
      throw new ApiError(401, 'session_expired');
    },
  };
}
