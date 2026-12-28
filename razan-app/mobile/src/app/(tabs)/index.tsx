import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Grid } from '@/components/ProductTile';
import { Button, Chevron, Icon, Text, whatsapp, s } from '@/components/ui';
import { categories, useCatalogue, type Product } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';
import { connected } from '@/lib/api';
import { useStore } from '@/lib/store';
import { color } from '@/lib/theme';

const systems = [2284, 3758, 3367, 3514];
const cabinets = [3666, 3671];

/** The arches of the Razan mark, laid over the foot of the photo. */
const Arches = () => (
  <Svg width="100%" height={92} viewBox="0 0 390 92" preserveAspectRatio="none" style={{ position: 'absolute', bottom: -1 }}>
    <Path d="M0 74 L118 26 Q195 -4 272 26 L390 74 V92 H0Z" fill={color.navy} />
    {[0, 20, 40].map((y) => <Path key={y} d={`M-6 ${77 + y} L118 ${27 + y * 1.1} Q195 ${-3 + y * 1.25} 272 ${27 + y * 1.1} L396 ${77 + y}`} stroke={color.copper} strokeWidth={5} fill="none" />)}
  </Svg>
);

export default function Home() {
  const { t, lang, setLang } = useI18n();
  const catalogue = useCatalogue();
  const { orders } = useStore();
  const inset = useSafeAreaInsets();
  const find = (ids: number[]) => ids.map(catalogue.product).filter((p): p is Product => Boolean(p));
  const shop = (category: number) => router.navigate({ pathname: '/shop', params: { category: String(category) } });

  const bought = [...new Set(orders.flatMap((o) => o.cart ?? []).map((l) => catalogue.variant(l.variantId)?.product))].filter((p): p is Product => Boolean(p)).slice(0, 4);

  const section = (title: string, category: number, ids: number[]) => (
    <View style={{ gap: 16 }}>
      <View style={s.between}>
        <Text kind="title" accessibilityRole="header" style={{ flex: 1 }}>{title}</Text>
        <Pressable accessibilityRole="link" hitSlop={10} onPress={() => shop(category)} style={[s.row, { gap: 2 }]}>
          <Text kind="small">{t('seeAll')}</Text><Chevron size={16} />
        </Pressable>
      </View>
      <Grid products={find(ids)} />
    </View>
  );

  const cutCard = (
    <View style={{ backgroundColor: color.mist, padding: 20, gap: 12, marginHorizontal: -20 }}>
      <Text kind="title" accessibilityRole="header">{t('cutTitle')}</Text>
      <Text>{t('cutCardText')}</Text>
      <Button icon="cut-outline" label={t('enterSizes')} onPress={() => router.push('/cut')} />
      <Button look="outline" icon="logo-whatsapp" label={t('sendSizes')} onPress={() => whatsapp()} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: color.white }}>
      <View style={[s.between, { paddingTop: inset.top + 6, paddingBottom: 8, paddingHorizontal: 20 }]}>
        <View style={s.row}>
          <Image source={require('@assets/mark.png')} style={{ width: 34, height: 34 }} />
          <Text kind="title">{lang === 'ar' ? 'رزان' : 'Razan'}</Text>
        </View>
        <View style={[s.row, { gap: 18 }]}>
        {connected && (
          <Pressable accessibilityRole="link" hitSlop={6} onPress={() => router.push('/assistant')} style={[s.row, { gap: 6, minHeight: 40 }]}>
            <Icon name="chatbubble-ellipses-outline" size={20} /><Text kind="strong">{t('assistant')}</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setLang(lang === 'ar' ? 'en' : 'ar')} style={{ minHeight: 40, justifyContent: 'center' }}>
          <Text kind="strong">{lang === 'ar' ? 'English' : 'العربية'}</Text>
        </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <View>
          <Image source={require('@assets/photos/hero.jpg')} style={{ width: '100%', height: 300 }} contentFit="cover" />
          <Arches />
        </View>
        <View style={{ backgroundColor: color.navy, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 18 }}>
          <Text kind="hero" tone="white" accessibilityRole="header">{t('heroTitle')}</Text>
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/shop')} style={({ pressed }) => [s.button, { backgroundColor: color.copper }, pressed && { opacity: 0.85 }]}>
            <Text kind="strong">{t('heroCta')}</Text>
          </Pressable>
        </View>

        <View style={{ paddingHorizontal: 20, paddingTop: 28, gap: 36 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {categories.map((c) => {
              const cover = catalogue.product(c.cover) ?? catalogue.products.find((p) => p.category === c.id);
              return (
              <Pressable key={c.id} accessibilityRole="link" onPress={() => shop(c.id)} style={({ pressed }) => [{ width: '23%', gap: 8 }, pressed && { opacity: 0.7 }]}>
                <Image source={cover && catalogue.image(cover, 256)} style={{ width: '100%', aspectRatio: 0.8, borderRadius: 4, backgroundColor: color.mist }} contentFit="cover" />
                <Text kind="small" center style={{ fontSize: 11.5, lineHeight: 18 }}>{t(c.label)}</Text>
              </Pressable>
              );
            })}
          </View>
          {bought.length > 0 && <View style={{ gap: 16 }}><Text kind="title" accessibilityRole="header">{t('boughtBefore')}</Text><Grid products={bought} /></View>}
          {cutCard}
          {section(t('popular'), 1, systems)}
          {section(t('cabinets'), 12, cabinets)}
          <View style={{ gap: 14 }}>
            <View style={s.row}><Icon name="car-outline" tone="copperInk" /><Text style={{ flex: 1 }}>{t('delivery')}</Text></View>
            <View style={s.row}><Icon name="cut-outline" tone="copperInk" /><Text style={{ flex: 1 }}>{t('cut')}</Text></View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
