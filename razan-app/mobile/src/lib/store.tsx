import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api, RequestError, staffApi } from './api';

export type CartLine = { variantId: number; qty: number; note: string };
export type SavedOrder = { ref: string; phone: string; total: number; date: string };
export type Details = { name: string; phone: string; email: string; method: 'delivery' | 'pickup'; emirate: string; branch: string; address: string };
type Saved = { cart: CartLine[]; orders: SavedOrder[]; details: Details };

const KEY = 'razan.store';
const empty: Saved = { cart: [], orders: [], details: { name: '', phone: '', email: '', method: 'delivery', emirate: '', branch: 'rak', address: '' } };
export const MAX_QTY = 999;

// The staff sign-in lives in the phone's keychain. Web is only used for previews, where it stays in memory.
const TOKEN = 'razan.staff';
let webToken: string | null = null;
const vault = {
  get: async () => (Platform.OS === 'web' ? webToken : SecureStore.getItemAsync(TOKEN)),
  set: async (v: string | null) => {
    if (Platform.OS === 'web') webToken = v;
    else if (v) await SecureStore.setItemAsync(TOKEN, v);
    else await SecureStore.deleteItemAsync(TOKEN);
  },
};
type Staff = { token: string; name: string };

function useStoreValue() {
  const [saved, setSaved] = useState<Saved>(empty);
  const [loaded, setLoaded] = useState(false);
  const [staff, setStaffState] = useState<Staff | null>(null);
  const staffRef = useRef<Staff | null>(null);

  const setStaff = useCallback((next: Staff | null) => {
    staffRef.current = next;
    setStaffState(next);
    vault.set(next && JSON.stringify(next)).catch(() => {});
  }, []);

  useEffect(() => {
    const cart = AsyncStorage.getItem(KEY).then((raw) => raw && setSaved({ ...empty, ...JSON.parse(raw) })).catch(() => {});
    const login = vault.get().then((raw) => {
      if (raw) setStaffState((staffRef.current = JSON.parse(raw)));
    }).catch(() => {});
    Promise.all([cart, login]).then(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {});
  }, [saved, loaded]);

  const setCart = useCallback((change: (cart: CartLine[]) => CartLine[]) => setSaved((s) => ({ ...s, cart: change(s.cart) })), []);

  return useMemo(() => ({
    ...saved,
    loaded,
    count: saved.cart.reduce((n, l) => n + l.qty, 0),
    add: (line: CartLine) =>
      setCart((cart) => {
        const i = cart.findIndex((l) => l.variantId === line.variantId && l.note === line.note);
        if (i < 0) return [...cart, line];
        return cart.map((l, n) => (n === i ? { ...l, qty: Math.min(MAX_QTY, l.qty + line.qty) } : l));
      }),
    setQty: (index: number, qty: number) => setCart((cart) => cart.map((l, i) => (i === index ? { ...l, qty } : l))),
    remove: (index: number) => setCart((cart) => cart.filter((_, i) => i !== index)),
    saveDetails: (details: Details) => setSaved((s) => ({ ...s, details })),
    finishOrder: (order: SavedOrder) =>
      setSaved((s) => ({ ...s, cart: [], orders: [order, ...s.orders.filter((o) => o.ref !== order.ref)].slice(0, 50) })),
    rememberOrder: (order: SavedOrder) =>
      setSaved((s) => (s.orders.some((o) => o.ref === order.ref) ? s : { ...s, orders: [order, ...s.orders].slice(0, 50) })),

    staff,
    signIn: async (login: string, password: string) => setStaff(await api.login(login, password)),
    signOut: () => {
      const current = staffRef.current;
      setStaff(null);
      if (current) staffApi(current.token, () => {}).logout().catch(() => {});
    },
    /** Runs a staff request; an expired sign-in returns the person to the sign-in form. */
    asStaff: async <T,>(run: (client: ReturnType<typeof staffApi>) => Promise<T>): Promise<T> => {
      const current = staffRef.current;
      if (!current) throw new RequestError('session_expired');
      try {
        return await run(staffApi(current.token, (token) => staffRef.current && setStaff({ ...staffRef.current, token })));
      } catch (e) {
        if (e instanceof RequestError && e.code === 'session_expired') setStaff(null);
        throw e;
      }
    },
  }), [saved, loaded, staff, setCart, setStaff]);
}

const Context = createContext<ReturnType<typeof useStoreValue> | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useStoreValue()}>{children}</Context.Provider>;
}
export function useStore() {
  const value = useContext(Context);
  if (!value) throw new Error('StoreProvider is missing');
  return value;
}
