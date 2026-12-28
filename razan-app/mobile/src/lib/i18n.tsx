import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { I18nManager } from 'react-native';
import { strings, type Key } from './strings';

export type Lang = 'en' | 'ar';
export type Localised = Record<Lang, string>;

// Direction is set on the app's own root view, so switching language needs no restart.
I18nManager.allowRTL(false);

function build(lang: Lang) {
  const locale = lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB';
  const amount = (n: number) => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/\.00$/, '');
  const format = (options: Intl.DateTimeFormatOptions) => (iso: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Dubai', ...options }).format(new Date(iso));
  return {
    lang,
    rtl: lang === 'ar',
    t: (key: Key) => strings[lang][key],
    pick: (value: Localised) => value[lang] || value.en,
    money: (n: number) => (lang === 'ar' ? `${amount(n)} د.إ` : `AED ${amount(n)}`),
    date: format({ weekday: 'short', day: 'numeric', month: 'short' }),
    time: format({ hour: 'numeric', minute: '2-digit' }),
  };
}

type I18n = ReturnType<typeof build> & { setLang: (lang: Lang) => void };
const Context = createContext<I18n | null>(null);
const KEY = 'razan.lang';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (getLocales()[0]?.languageCode === 'ar' ? 'ar' : 'en'));
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => (v === 'ar' || v === 'en') && setLangState(v), () => {});
  }, []);
  const value = useMemo(
    () => ({
      ...build(lang),
      setLang: (next: Lang) => {
        setLangState(next);
        AsyncStorage.setItem(KEY, next).catch(() => {});
      },
    }),
    [lang],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useI18n() {
  const value = useContext(Context);
  if (!value) throw new Error('I18nProvider is missing');
  return value;
}
