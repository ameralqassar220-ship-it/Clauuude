import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Stepper } from '@/components/Stepper';
import { Button, IconButton, Notice, Screen, Text, s } from '@/components/ui';
import { kinds, pieces, rowText, specText } from '@/lib/cutting';
import { useCatalogue, variantLabel } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';
import { MAX_LISTS, useStore } from '@/lib/store';
import { color } from '@/lib/theme';

export default function Cart() {
  const { t, pick, money } = useI18n();
  const { variant, image } = useCatalogue();
  const { cart, lists, setQty, remove, removeList } = useStore();
  const lines = cart.map((line) => ({ line, item: variant(line.variantId) }));
  const blocked = lines.some((l) => !l.item?.variant.available);
  const total = lines.reduce((sum, l) => sum + (l.item?.variant.price ?? 0) * l.line.qty, 0);

  if (!cart.length && !lists.length) {
    return (
      <Screen title={t('cart')}>
        <Text kind="heading">{t('cartEmpty')}</Text>
        <Text>{t('cartEmptyText')}</Text>
        <Button label={t('heroCta')} onPress={() => router.navigate('/shop')} />
        <Button look="outline" icon="cut-outline" label={t('cutTitle')} onPress={() => router.push('/cut')} />
      </Screen>
    );
  }
  return (
    <Screen
      title={t('cart')}
      footer={
        <>
          {blocked && <Notice tone="red" text={t('removeUnavailable')} />}
          <View style={s.between}><Text>{t('total')}</Text><Text kind="heading">{cart.length ? money(total) : t('priceSoon')}</Text></View>
          {cart.length > 0 && lists.length > 0 && <Text kind="small" tone="muted">{t('plusCut')}</Text>}
          <Button disabled={blocked} label={t('checkout')} onPress={() => router.push('/checkout')} />
        </>
      }
    >
      <View>
        {lines.map(({ line, item }, i) => (
          <View key={`${line.variantId}-${line.note}`} style={[s.divided, { flexDirection: 'row', gap: 14 }]}>
            <Image source={item && image(item.product, 256, item.variant)} style={{ width: 84, height: 84, borderRadius: 4, backgroundColor: color.mist }} contentFit="contain" />
            <View style={{ flex: 1, gap: 6 }}>
              <Pressable accessibilityRole="link" disabled={!item} onPress={() => item && router.push(`/product/${item.product.id}`)}>
                <Text kind="strong">{item ? pick(item.product.name) : t('unavailable')}</Text>
              </Pressable>
              {item && item.product.attributes.length > 0 && <Text kind="small" tone="muted">{variantLabel(item.product, item.variant, pick)}</Text>}
              {line.note ? <Text kind="small" tone="muted">{line.note}</Text> : null}
              {item && !item.variant.available && <Text kind="small" tone="red">{t('unavailable')}</Text>}
              {item && <Text kind="strong">{money(item.variant.price * line.qty)}</Text>}
              <View style={s.between}>
                {item ? <Stepper value={line.qty} onChange={(n) => setQty(i, n)} /> : <View />}
                <IconButton name="trash-outline" label={t('remove')} onPress={() => remove(i)} />
              </View>
            </View>
          </View>
        ))}
        {lists.map((list, i) => (
          <View key={`list-${i}`} style={[s.divided, { gap: 6 }]}>
            <View style={s.between}>
              <Text kind="strong" style={{ flex: 1 }}>{t('cutTitle')}: {pick(kinds[list.kind])}</Text>
              <Text kind="small">{t('pieces')}: {pieces(list)}</Text>
            </View>
            <Text kind="small" tone="muted">{specText(list, pick)}</Text>
            {list.rows.slice(0, 4).map((r, n) => <Text key={n} kind="small">{rowText(r, pick)}</Text>)}
            {list.rows.length > 4 && <Text kind="small" tone="muted">+{list.rows.length - 4}</Text>}
            <View style={s.between}>
              <Text kind="strong">{t('priceSoon')}</Text>
              <View style={{ flexDirection: 'row' }}>
                <IconButton name="create-outline" label={t('edit')} onPress={() => router.push({ pathname: '/cut', params: { edit: String(i) } })} />
                <IconButton name="trash-outline" label={t('remove')} onPress={() => removeList(i)} />
              </View>
            </View>
          </View>
        ))}
      </View>
      <Button look="outline" icon="cut-outline" disabled={lists.length >= MAX_LISTS} label={t('cutTitle')} onPress={() => router.push('/cut')} />
    </Screen>
  );
}
