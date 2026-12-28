import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Switch, View } from 'react-native';
import { StaffStatus } from '@/components/StaffStatus';
import { Button, Choice, Field, Notice, Screen, Text, s } from '@/components/ui';
import { connected, explain, type Delivery, type Listed, type Scope, type StaffOrder } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { color } from '@/lib/theme';

export default function Staff() {
  const { t } = useI18n();
  const { staff, signOut } = useStore();
  const [view, setView] = useState<'deliveries' | 'orders'>('deliveries');
  if (!connected) return <Screen back title={t('staffArea')}><Text>{t('staffNeedsServer')}</Text></Screen>;
  if (!staff) return <SignIn />;
  return (
    <Screen
      back title={staff.name} scroll={false}
      right={<Pressable accessibilityRole="button" onPress={signOut} hitSlop={10}><Text kind="small" style={s.link}>{t('signOut')}</Text></Pressable>}
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Choice label={t('staffArea')} value={view} onChange={setView} options={[{ value: 'deliveries', label: t('deliveries') }, { value: 'orders', label: t('orders') }]} />
      </View>
      {view === 'deliveries' ? <Deliveries /> : <Orders />}
    </Screen>
  );
}

function SignIn() {
  const { t } = useI18n();
  const { signIn } = useStore();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const submit = async () => {
    setBusy(true);
    setFailure('');
    try {
      await signIn(login.trim(), password);
    } catch (e) {
      setFailure(explain(e, t));
      setBusy(false);
    }
  };
  return (
    <Screen back title={t('staffSignIn')}>
      <Text>{t('staffIntro')}</Text>
      {failure ? <Notice tone="red" text={failure} /> : null}
      <Field label={t('login')} value={login} onChangeText={setLogin} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" />
      <Field label={t('password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={() => login.trim() && password && submit()} />
      <Button busy={busy} disabled={!login.trim() || !password} label={t('signIn')} onPress={submit} />
    </Screen>
  );
}

/** Loads a list, ignoring answers that arrive after the filter has changed. */
function useList<T>(load: () => Promise<Listed<T>>) {
  const { t } = useI18n();
  const [data, setData] = useState<Listed<T> | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(true);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    setBusy(true);
    try {
      const next = await load();
      if (mine === latest.current) { setData(next); setFailure(''); }
    } catch (e) {
      if (mine === latest.current) setFailure(explain(e, t));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, [load, t]);
  return { data, failure, busy, refresh, reset: useCallback(() => setData(null), []) };
}

function Deliveries() {
  const { t, date, time } = useI18n();
  const { asStaff } = useStore();
  const [scope, setScope] = useState<Scope>('today');
  const [mine, setMine] = useState(false);
  const list = useList<Delivery>(useCallback(() => asStaff((c) => c.deliveries(scope, mine)), [scope, mine]));  // eslint-disable-line react-hooks/exhaustive-deps
  const { refresh, reset } = list;
  useEffect(reset, [scope, mine, reset]);
  useFocusEffect(useCallback(() => void refresh(), [refresh]));
  const late = (d: Delivery) => scope === 'today' && d.scheduled !== null && Date.parse(d.scheduled) < Date.now();

  return (
    <FlatList
      data={list.data?.items ?? []} keyExtractor={(d) => String(d.id)} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={list.busy && list.data !== null} onRefresh={refresh} tintColor={color.navy} />}
      ListHeaderComponent={
        <View style={{ gap: 12, paddingBottom: 4 }}>
          <Choice<Scope> label={t('deliveries')} value={scope} onChange={setScope} options={[{ value: 'today', label: t('today') }, { value: 'upcoming', label: t('upcoming') }, { value: 'done', label: t('done') }]} />
          <View style={s.between}>
            <Text>{t('mine')}</Text>
            <Switch accessibilityLabel={t('mine')} value={mine} onValueChange={setMine} trackColor={{ true: color.navy, false: color.line }} thumbColor={color.white} />
          </View>
          {list.failure ? <Notice tone="red" text={list.failure} action={t('tryAgain')} onAction={refresh} /> : null}
          {list.data?.limited && <Notice text={t('limited')} />}
        </View>
      }
      ListEmptyComponent={list.data ? <Text style={{ paddingVertical: 20 }}>{t(scope === 'today' ? 'noToday' : scope === 'upcoming' ? 'noUpcoming' : 'noDone')}</Text> : list.busy ? <ActivityIndicator color={color.navy} style={{ padding: 32 }} /> : undefined}
      renderItem={({ item: d }) => {
        const when = scope === 'done' ? d.done : d.scheduled;
        return (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/staff/${d.id}`)} style={({ pressed }) => [s.divided, { gap: 4 }, pressed && { opacity: 0.6 }]}>
            <View style={s.between}><Text kind="heading" style={{ flex: 1 }}>{d.customer}</Text><StaffStatus status={d.status} /></View>
            {d.area ? <Text>{d.area}</Text> : null}
            <View style={s.between}>
              <Text kind="small" tone={late(d) ? 'red' : 'muted'}>{late(d) ? `${t('late')}: ` : ''}{when ? `${date(when)}, ${time(when)}` : ''}</Text>
              <Text kind="small" tone="muted">{d.order ?? d.ref}</Text>
            </View>
          </Pressable>
        );
      }}
    />
  );
}

function Orders() {
  const { t, money, date } = useI18n();
  const { asStaff } = useStore();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 400);
    return () => clearTimeout(timer);
  }, [text]);
  const list = useList<StaffOrder>(useCallback(() => asStaff((c) => c.orders(q)), [q]));  // eslint-disable-line react-hooks/exhaustive-deps
  const { refresh } = list;
  useEffect(() => void refresh(), [refresh]);
  return (
    <FlatList
      data={list.data?.items ?? []} keyExtractor={(o) => String(o.id)} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={list.busy && list.data !== null} onRefresh={refresh} tintColor={color.navy} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <Field label={t('searchOrders')} value={text} onChangeText={setText} autoCorrect={false} />
          {list.failure ? <Notice tone="red" text={list.failure} action={t('tryAgain')} onAction={refresh} /> : null}
          {list.data?.limited && <Notice text={t('limited')} />}
        </View>
      }
      ListEmptyComponent={list.data ? <Text style={{ paddingVertical: 20 }}>{t('noOrders')}</Text> : list.busy ? <ActivityIndicator color={color.navy} style={{ padding: 32 }} /> : undefined}
      renderItem={({ item: o }) => (
        <View style={[s.divided, { gap: 4 }]}>
          <View style={s.between}><Text kind="heading" style={{ flex: 1 }}>{o.customer}</Text><StaffStatus status={o.status} /></View>
          <View style={s.between}>
            <Text kind="small" tone="muted">{o.ref}{o.date ? `, ${date(o.date)}` : ''}{o.fromApp ? ` (${t('app')})` : ''}</Text><Text kind="strong">{money(o.total)}</Text>
          </View>
        </View>
      )}
    />
  );
}
