import { randomUUID } from 'expo-crypto';
import { Redirect, router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Choice, Field, Notice, Screen, Text, whatsapp, s } from '@/components/ui';
import { api, connected, explain } from '@/lib/api';
import { useCatalogue, variantLabel } from '@/lib/catalogue';
import { kinds, rowText, specText } from '@/lib/cutting';
import { useI18n } from '@/lib/i18n';
import { looksLikePhone } from '@/lib/phone';
import { useStore, type Details } from '@/lib/store';
import { emirates, type Emirate } from '@/lib/strings';

type Placed = { ref: string; total: number; phone: string; changed: boolean; items: boolean; cut: boolean };

export default function Checkout() {
  const { t, pick, money, lang } = useI18n();
  const { variant } = useCatalogue();
  const { cart, lists, details, saveDetails, finishOrder } = useStore();
  const [form, setForm] = useState(details);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof Details, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [placed, setPlaced] = useState<Placed | null>(null);
  // Resending the same order keeps the same id, so a dropped connection cannot place it twice.
  const attempt = useRef({ content: '', id: '' });

  if (placed) {
    return (
      <Screen title={t('placed')}>
        <View><Text>{t('placedText')}</Text><Text kind="hero" selectable>{placed.ref}</Text></View>
        <View style={s.between}><Text>{t('total')}</Text><Text kind="heading">{placed.items ? money(placed.total) : t('priceSoon')}</Text></View>
        {placed.items && placed.cut && <Text kind="small" tone="muted">{t('plusCut')}</Text>}
        {placed.changed && <Notice text={t('priceChanged')} />}
        <Text tone="muted">{t('payNote')}</Text>
        <Button label={t('trackOrder')} onPress={() => { router.dismissAll(); router.navigate({ pathname: '/orders', params: { ref: placed.ref, phone: placed.phone } }); }} />
        <Button look="outline" label={t('keepShopping')} onPress={() => { router.dismissAll(); router.navigate('/shop'); }} />
      </Screen>
    );
  }
  if (!cart.length && !lists.length) return <Redirect href="/cart" />;

  const total = cart.reduce((sum, l) => sum + (variant(l.variantId)?.variant.price ?? 0) * l.qty, 0);
  const set = (patch: Partial<Details>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
  };
  const delivery = form.method === 'delivery';

  const submit = async () => {
    const found: typeof errors = {};
    if (!form.name.trim()) found.name = t('required');
    if (!looksLikePhone(form.phone)) found.phone = t('badPhone');
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = t('badEmail');
    if (delivery && !form.emirate) found.emirate = t('chooseEmirate');
    if (delivery && !form.address.trim()) found.address = t('required');
    setErrors(found);
    if (Object.keys(found).length) return;
    saveDetails(form);
    setFailure('');

    if (!connected) {
      const items = cart.map((l) => {
        const item = variant(l.variantId);
        return `${l.qty} x ${item ? [pick(item.product.name), variantLabel(item.product, item.variant, pick)].filter(Boolean).join(', ') : l.variantId}${l.note ? ` (${l.note})` : ''}`;
      });
      for (const list of lists) items.push([`${t('cutTitle')}: ${pick(kinds[list.kind])}, ${specText(list, pick)}`, ...list.rows.map((r) => `- ${rowText(r, pick)}`), list.note].filter(Boolean).join('\n'));
      whatsapp([
        ...items, `${t('total')}: ${cart.length ? money(total) : t('priceSoon')}`, '', form.name.trim(), form.phone.trim(),
        delivery ? `${t('deliver')}: ${pick(emirates[form.emirate as Emirate])}, ${form.address.trim()}` : `${t('pickup')}: ${t(form.branch as 'rak' | 'uaq')}`, notes.trim(),
      ].filter((x, i) => x || i === items.length + 1).join('\n'));
      return;
    }

    const order = {
      name: form.name, phone: form.phone, email: form.email, method: form.method, address: form.address, notes, lang, lines: cart, lists,
      ...(delivery ? { emirate: form.emirate } : { branch: form.branch }),
    };
    const content = JSON.stringify(order);
    if (attempt.current.content !== content) attempt.current = { content, id: randomUUID() };
    setBusy(true);
    try {
      const result = await api.placeOrder({ ...order, id: attempt.current.id });
      setPlaced({ ...result, phone: form.phone, changed: Math.abs(result.total - total) > 0.05, items: cart.length > 0, cut: lists.length > 0 });
      finishOrder({ ref: result.ref, phone: form.phone, total: result.total, date: new Date().toISOString() });
    } catch (e) {
      setFailure(explain(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back title={t('checkout')}
      footer={
        <>
          {failure ? <Notice tone="red" text={failure} /> : Object.keys(errors).length ? <Notice tone="red" text={t('checkFields')} /> : null}
          <View style={s.between}><Text>{t('total')}</Text><Text kind="heading">{cart.length ? money(total) : t('priceSoon')}</Text></View>
          {cart.length > 0 && lists.length > 0 && <Text kind="small" tone="muted">{t('plusCut')}</Text>}
          <Button busy={busy} look={connected ? 'solid' : 'whatsapp'} icon={connected ? undefined : 'logo-whatsapp'} label={t(connected ? 'placeOrder' : 'sendWhatsapp')} onPress={submit} />
        </>
      }
    >
      <View style={{ gap: 14 }}>
        <Text kind="heading" accessibilityRole="header">{t('yourDetails')}</Text>
        <Field label={t('name')} value={form.name} onChangeText={(name) => set({ name })} error={errors.name} autoComplete="name" maxLength={100} />
        <Field label={t('phone')} value={form.phone} onChangeText={(phone) => set({ phone })} error={errors.phone} keyboardType="phone-pad" autoComplete="tel" maxLength={24} />
        <Field label={t('email')} value={form.email} onChangeText={(email) => set({ email })} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={120} />
      </View>
      <View style={{ gap: 14 }}>
        <Text kind="heading" accessibilityRole="header">{t('receive')}</Text>
        <Choice label={t('receive')} value={form.method} onChange={(method) => set({ method })} options={[{ value: 'delivery', label: t('deliver') }, { value: 'pickup', label: t('pickup') }]} />
        {delivery ? (
          <>
            <Text kind="strong">{t('emirate')}</Text>
            <Choice label={t('emirate')} value={form.emirate} onChange={(emirate) => set({ emirate })} options={Object.entries(emirates).map(([value, n]) => ({ value, label: pick(n) }))} />
            {errors.emirate && <Text kind="small" tone="red">{errors.emirate}</Text>}
            <Field label={t('address')} placeholder={t('addressPlaceholder')} value={form.address} onChangeText={(address) => set({ address })} error={errors.address} autoComplete="street-address" maxLength={300} multiline />
          </>
        ) : (
          <>
            <Text kind="strong">{t('branch')}</Text>
            <Choice label={t('branch')} value={form.branch} onChange={(branch) => set({ branch })} options={[{ value: 'rak', label: t('rak') }, { value: 'uaq', label: t('uaq') }]} />
            <Text kind="small" tone="muted">{t('hours')}</Text>
          </>
        )}
        <Field label={t('notes')} value={notes} onChangeText={setNotes} multiline maxLength={1000} />
      </View>
      <Notice text={t(connected ? 'payNote' : 'whatsappNote')} />
      <Text kind="small" tone="muted">{t('privacyNote')}</Text>
    </Screen>
  );
}
