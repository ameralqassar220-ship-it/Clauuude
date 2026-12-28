import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api, RequestError, staffApi, type ChatMessage } from './api';
import type { CutList } from './cutting';

export type CartLine = { variantId: number; qty: number; note: string };
export type SavedOrder = { ref: string; phone: string; total: number; date: string; cart?: CartLine[]; lists?: CutList[] };
export type Details = { name: string; phone: string; email: string; method: 'delivery' | 'pickup'; emirate: string; branch: string; address: string };
type Saved = { cart: CartLine[]; lists: CutList[]; aiOk: boolean; orders: SavedOrder[]; details: Details };

const KEY = 'razan.store';
export const MAX_LISTS = 10;
const empty: Saved = { cart: [], lists: [], aiOk: false, orders: [], details: { name: '', phone: '', email: '', method: 'delivery', emirate: '', branch: 'rak', address: '' } };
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
  const [chat, setChat] = useState<ChatMessage[]>([]);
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
    count: saved.cart.reduce((n, l) => n + l.qty, 0) + saved.lists.length,
    chat,
    setChat,
    allowAi: () => setSaved((s) => ({ ...s, aiOk: true })),
    /** Adds a cutting list, or replaces the one at `index`. */
    saveList: (list: CutList, index: number | null) =>
      setSaved((s) => ({ ...s, lists: index === null || !s.lists[index] ? [...s.lists, list].slice(-MAX_LISTS) : s.lists.map((l, i) => (i === index ? list : l)) })),
    removeList: (index: number) => setSaved((s) => ({ ...s, lists: s.lists.filter((_, i) => i !== index) })),
    /** Puts everything from an earlier order back in the cart. */
    orderAgain: (order: SavedOrder) =>
      setSaved((s) => {
        const cart = [...s.cart];
        for (const line of order.cart ?? []) {
          const i = cart.findIndex((l) => l.variantId === line.variantId && l.note === line.note);
          if (i < 0) cart.push(line);
          else cart[i] = { ...cart[i], qty: Math.min(MAX_QTY, cart[i].qty + line.qty) };
        }
        return { ...s, cart, lists: [...s.lists, ...(order.lists ?? [])].slice(0, MAX_LISTS) };
      }),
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
      setSaved((s) => ({ ...s, cart: [], lists: [], orders: [{ ...order, cart: s.cart, lists: s.lists }, ...s.orders.filter((o) => o.ref !== order.ref)].slice(0, 50) })),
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
  }), [saved, loaded, staff, chat, setCart, setStaff]);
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
