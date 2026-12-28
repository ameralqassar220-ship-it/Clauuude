import type { Key } from './strings';
import type { Catalogue } from './catalogue';
import type { CutList, Scan } from './cutting';

const BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');
/** False until the Razan server's address is configured. */
export const connected = BASE !== '';

export class RequestError extends Error {
  constructor(public code: string, public detail?: string) {
    super(code);
  }
}

const KNOWN: Record<string, Key> = {
  offline: 'e_offline', odoo_unreachable: 'e_odoo', odoo_error: 'e_odoo', odoo_denied: 'e_odoo', not_configured: 'e_not_configured',
  item_unavailable: 'e_item_unavailable', order_not_found: 'e_order_not_found', bad_login: 'e_bad_login', two_factor: 'e_two_factor', not_staff: 'e_not_staff',
  session_expired: 'e_session_expired', no_permission: 'e_no_permission', too_many: 'e_too_many', not_ready: 'e_not_ready', already_closed: 'e_already_closed',
  delivery_not_found: 'e_delivery_not_found', odoo_refused: 'e_odoo_refused',
  ai_off: 'e_ai_off', ai_busy: 'e_ai_busy', ai_failed: 'e_ai_failed', size_out_of_range: 'e_size',
};

export function explain(error: unknown, t: (key: Key) => string) {
  if (!(error instanceof RequestError)) return t('e_other');
  const text = t(KNOWN[error.code] ?? 'e_other');
  return error.code === 'odoo_refused' && error.detail ? `${text} ${error.detail}` : text;
}

type Options = { body?: object; token?: string; onToken?: (token: string) => void; seconds?: number };

async function request<T>(path: string, { body, token, onToken, seconds = 60 }: Options = {}): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), seconds * 1000);
  let res: Response;
  let data: any;
  try {
    res = await fetch(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: abort.signal,
    });
    data = await res.json();
  } catch {
    throw new RequestError('offline');
  } finally {
    clearTimeout(timer);
  }
  const renewed = res.headers.get('x-session-token');
  if (renewed) onToken?.(renewed);
  if (!res.ok) throw new RequestError(data?.error ?? 'other', data?.detail);
  return data;
}

export type OrderRequest = {
  id: string; name: string; phone: string; email: string; method: 'delivery' | 'pickup'; emirate?: string; branch?: string;
  address: string; notes: string; lang: string; lines: { variantId: number; qty: number; note: string }[]; lists: CutList[];
};
export type ChatMessage = { role: 'user' | 'assistant'; text: string; productIds?: number[]; nextStep?: Answer['nextStep'] };
export type Answer = { reply: string; productIds: number[]; nextStep: 'none' | 'cut_to_size' | 'track_order' | 'whatsapp' };
export type CustomerStatus = 'received' | 'confirmed' | 'ready' | 'out' | 'delivered' | 'cancelled';
export type TrackedOrder = {
  ref: string; total: number; status: CustomerStatus; payUrl: string | null; date: string | null; scheduled: string | null; delivered: string | null;
  lines: { name: string; qty: number; total: number }[];
};
export type DeliveryStatus = 'waiting' | 'ready' | 'out' | 'delivered' | 'cancelled';
export type Delivery = {
  id: number; ref: string; order: string | null; customer: string; area: string; scheduled: string | null; done: string | null; driver: string | null; status: DeliveryStatus;
};
export type DeliveryDetail = Delivery & {
  phone: string | null; address: string; note: string; items: { name: string; qty: number; ready: number; unit: string }[]; needsOffice?: boolean;
};
export type StaffOrder = { id: number; ref: string; customer: string; total: number; date: string | null; fromApp: boolean; status: 'quotation' | 'confirmed' | 'delivered' | 'cancelled' };
export type Listed<T> = { items: T[]; limited: boolean };
export type Scope = 'today' | 'upcoming' | 'done';

export const api = {
  catalogue: () => request<Catalogue>('/v1/catalogue'),
  placeOrder: (body: OrderRequest) => request<{ ref: string; total: number }>('/v1/orders', { body }),
  track: (ref: string, phone: string) => request<TrackedOrder>('/v1/orders/track', { body: { ref, phone } }),
  // Longer than the server's own limits, so its answer arrives before the app gives up.
  scan: (photo: string, lang: string) => request<Scan>('/v1/scan', { body: { photo, lang }, seconds: 200 }),
  ask: (messages: { role: string; text: string }[]) => request<Answer>('/v1/assistant', { body: { messages }, seconds: 110 }),
  login: (login: string, password: string) => request<{ token: string; name: string }>('/v1/staff/login', { body: { login, password } }),
};

/** Staff calls share one place that attaches the token and saves renewed ones. */
export function staffApi(token: string, onToken: (token: string) => void) {
  const call = <T,>(path: string, body?: object) => request<T>(`/v1/staff${path}`, { body, token, onToken });
  return {
    logout: () => call('/logout', {}),
    deliveries: (scope: Scope, mine: boolean) => call<Listed<Delivery>>(`/deliveries?scope=${scope}&mine=${mine ? 1 : 0}`),
    delivery: (id: string) => call<DeliveryDetail>(`/deliveries/${id}`),
    start: (id: string) => call<DeliveryDetail>(`/deliveries/${id}/start`, {}),
    complete: (id: string, body: { receivedBy: string; photo?: string }) => call<DeliveryDetail>(`/deliveries/${id}/complete`, body),
    orders: (q: string) => call<Listed<StaffOrder>>(`/orders?q=${encodeURIComponent(q)}`),
  };
}
