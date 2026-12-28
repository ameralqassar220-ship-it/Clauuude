import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Stepper } from '@/components/Stepper';
import { Button, Choice, Field, Screen, Text, whatsapp, s } from '@/components/ui';
import { useCatalogue, variantLabel, type Product } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { color } from '@/lib/theme';

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const product = useCatalogue().product(Number(id));
  if (!product) return <Screen back title={t('unavailable')}><Button label={t('heroCta')} onPress={() => router.replace('/shop')} /></Screen>;
  return <Details key={id} product={product} />;
}

const capital = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

function Details({ product }: { product: Product }) {
  const { t, pick, money, lang } = useI18n();
  const { image, galleryImage } = useCatalogue();
  const { add } = useStore();
  const [chosen, setChosen] = useState(product.variants[0].values);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<number | null>(null);
  const [added, setAdded] = useState(false);

  const variant = product.variants.find((v) => v.values.length === chosen.length && v.values.every((x) => chosen.includes(x)));
  const choose = (attribute: Product['attributes'][number], value: number) => {
    const own = attribute.values.map((v) => v.id);
    setChosen((c) => [...c.filter((x) => !own.includes(x)), value]);
    setPhoto(null);
    setAdded(false);
  };
  const thumbs: { key: number | null; source: string }[] = [{ key: null, source: image(product, 256, variant) }, ...product.gallery.map((g) => ({ key: g, source: galleryImage(g, 256) }))];
  const name = pick(product.name);

  return (
    <Screen
      back title=""
      footer={
        added ? (
          <View style={s.between}>
            <Text kind="strong" tone="green" accessibilityLiveRegion="polite" style={{ flex: 1 }}>{t('added')}</Text>
            <Button label={t('viewCart')} onPress={() => router.navigate('/cart')} />
          </View>
        ) : (
          <View style={s.row}>
            <Stepper value={qty} onChange={setQty} />
            <Button
              style={{ flex: 1 }} disabled={!variant?.available} label={variant?.available ? t('addToCart') : t('unavailable')}
              onPress={() => { if (variant) { add({ variantId: variant.id, qty, note: note.trim() }); setAdded(true); } }}
            />
          </View>
        )
      }
    >
      <View style={{ gap: 10 }}>
        <View style={{ backgroundColor: color.mist, borderRadius: 4, overflow: 'hidden' }}>
          <Image accessibilityLabel={name} source={photo === null ? image(product, 1024, variant) : galleryImage(photo, 1024)} style={{ width: '100%', aspectRatio: 1 }} contentFit="contain" transition={150} />
        </View>
        {thumbs.length > 1 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {thumbs.map((th, i) => (
              <Pressable key={String(th.key)} accessibilityRole="button" accessibilityLabel={`${name} ${i + 1}`} onPress={() => setPhoto(th.key)}>
                <Image source={th.source} style={{ width: 58, height: 58, borderRadius: 4, borderWidth: 2, borderColor: photo === th.key ? color.navy : color.line }} contentFit="cover" />
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <View style={{ gap: 6 }}>
        <Text kind="title" accessibilityRole="header">{name}</Text>
        {variant ? (
          <View style={[s.row, { flexWrap: 'wrap', columnGap: 10, rowGap: 0 }]}>
            <Text kind="title">{money(variant.price)}</Text>
            {variant.was ? <Text tone="muted" style={{ textDecorationLine: 'line-through' }}>{money(variant.was)}</Text> : null}
            <Text kind="small" tone="muted">{t('taxIncluded')}</Text>
          </View>
        ) : <Text kind="strong" tone="muted">{t('unavailable')}</Text>}
      </View>

      {product.attributes.map((a) => a.values.length > 1 ? (
        <View key={a.id} style={{ gap: 8 }}>
          <Text kind="strong">{capital(pick(a.name))}</Text>
          <Choice label={pick(a.name)} value={a.values.find((v) => chosen.includes(v.id))?.id ?? 0} onChange={(v) => choose(a, v)} options={a.values.map((v) => ({ value: v.id, label: pick(v.name) }))} />
        </View>
      ) : (
        <Text key={a.id}>{capital(pick(a.name))}: {pick(a.values[0].name)}</Text>
      ))}

      {product.category === 1 && (
        <Field label={t('cutNote')} hint={t('cutHelp')} placeholder={t('cutPlaceholder')} value={note} onChangeText={(v) => { setNote(v); setAdded(false); }} multiline maxLength={500} />
      )}
      <Button
        look="outline" icon="logo-whatsapp" label={t('askWhatsapp')}
        onPress={() => whatsapp([name, variant && variantLabel(product, variant, pick)].filter(Boolean).join('\n'))}
      />

      {product.description[lang].length > 0 && (
        <View style={{ gap: 10 }}>
          <Text kind="heading" accessibilityRole="header">{t('details')}</Text>
          {product.description[lang].map((b, i) => b.type === 'li' ? (
            <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: 6, height: 2, marginTop: 12, backgroundColor: color.copperInk }} /><Text style={{ flex: 1 }}>{b.text}</Text>
            </View>
          ) : <Text key={i} kind={b.type === 'h' ? 'strong' : 'body'} style={b.type === 'h' && { marginTop: 8 }}>{b.text}</Text>)}
        </View>
      )}
    </Screen>
  );
}
