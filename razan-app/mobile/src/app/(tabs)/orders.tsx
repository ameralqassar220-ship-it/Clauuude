import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Timeline } from '@/components/Timeline';
import { Button, Chevron, Field, Notice, Screen, Text, open, whatsapp, s } from '@/components/ui';
import { api, connected, explain, type TrackedOrder } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { looksLikePhone } from '@/lib/phone';
import { useStore } from '@/lib/store';

export default function Orders() {
  const { t, money, date } = useI18n();
  const { orders, details, rememberOrder, orderAgain } = useStore();
  const params = useLocalSearchParams<{ ref?: string; phone?: string }>();
  const [ref, setRef] = useState('');
  const [phone, setPhone] = useState(details.phone);
  const [shown, setShown] = useState<(TrackedOrder & { phone: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const track = useCallback(async (wantedRef: string, wantedPhone: string) => {
    setBusy(true);
    setFailure('');
    try {
      const found = await api.track(wantedRef.trim(), wantedPhone);
      setShown({ ...found, phone: wantedPhone });
      rememberOrder({ ref: found.ref, phone: wantedPhone, total: found.total, date: found.date ?? new Date().toISOString() });
    } catch (e) {
      setFailure(explain(e, t));
    } finally {
      setBusy(false);
    }
  }, [t, rememberOrder]);

  useEffect(() => {
    if (params.ref && params.phone) track(params.ref, params.phone);
    // Only when an order is opened from checkout, not on every store change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.ref, params.phone]);

  if (!connected) {
    return (
      <Screen title={t('orders')}>
        <Text>{t('trackNeedsServer')}</Text>
        <Button look="whatsapp" icon="logo-whatsapp" label={t('askWhatsapp')} onPress={() => whatsapp()} />
      </Screen>
    );
  }
  return (
    <Screen title={t('orders')}>
      {failure ? <Notice tone="red" text={failure} /> : null}
      {shown && (
        <View style={{ gap: 18 }}>
          <View style={s.between}><Text kind="title" selectable>{shown.ref}</Text><Text kind="heading">{shown.total ? money(shown.total) : t('priceSoon')}</Text></View>
          <Timeline status={shown.status} />
          {shown.scheduled && !['received', 'cancelled'].includes(shown.status) && <Text>{t('expected')}: {date(shown.scheduled)}</Text>}
          {shown.delivered && <Text>{t('delivered')}: {date(shown.delivered)}</Text>}
          {shown.payUrl && shown.status !== 'cancelled' && <Button label={t('reviewPay')} onPress={() => open(shown.payUrl!)} />}
          <Button look="outline" busy={busy} label={t('refresh')} onPress={() => track(shown.ref, shown.phone)} />
          {shown.lines.length > 0 && <View>
            <Text kind="heading">{t('items')}</Text>
            {shown.lines.map((l, i) => (
              <View key={i} style={[s.between, s.divided, { paddingVertical: 10 }]}><Text kind="small" style={{ flex: 1 }}>{l.qty} x {l.name}</Text><Text kind="small">{money(l.total)}</Text></View>
            ))}
          </View>}
        </View>
      )}
      <View>
        <Text kind="heading" accessibilityRole="header">{t('yourOrders')}</Text>
        {orders.length ? orders.map((o) => (
          <View key={o.ref} style={s.divided}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => track(o.ref, o.phone)} style={s.between}>
            <View style={{ flex: 1 }}><Text kind="strong">{o.ref}</Text><Text kind="small" tone="muted">{date(o.date)}</Text></View>
            <Text kind={o.total ? 'body' : 'small'}>{o.total ? money(o.total) : t('priceSoon')}</Text><Chevron />
          </Pressable>
          {(o.cart?.length || o.lists?.length) ? (
            <Pressable accessibilityRole="button" onPress={() => { orderAgain(o); router.navigate('/cart'); }} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Text kind="small" style={s.link}>{t('orderAgain')}</Text>
            </Pressable>
          ) : null}
          </View>
        )) : <Text tone="muted">{t('ordersEmpty')}</Text>}
      </View>
      <View style={{ gap: 14 }}>
        <Text kind="heading" accessibilityRole="header">{t('findOrder')}</Text>
        <Field label={t('orderNumber')} placeholder="S00123" value={ref} onChangeText={setRef} autoCapitalize="characters" autoCorrect={false} maxLength={40} />
        <Field label={t('phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={24} />
        <Button look="outline" busy={busy} disabled={!ref.trim() || !looksLikePhone(phone)} label={t('find')} onPress={() => track(ref, phone)} />
      </View>
    </Screen>
  );
}
