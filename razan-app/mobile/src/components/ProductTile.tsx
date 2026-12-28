import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useCatalogue, type Product } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';
import { color } from '@/lib/theme';
import { Text } from './ui';

export function ProductTile({ product }: { product: Product }) {
  const { pick, money, t } = useI18n();
  const { image } = useCatalogue();
  const prices = product.variants.map((v) => v.price);
  const low = Math.min(...prices);
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(`/product/${product.id}`)} style={({ pressed }) => [{ width: '47.8%', gap: 8 }, pressed && { opacity: 0.75 }]}>
      <View style={{ backgroundColor: color.mist, borderRadius: 4, overflow: 'hidden' }}>
        <Image source={image(product, 512)} style={{ width: '100%', aspectRatio: 1 }} contentFit="contain" transition={150} />
      </View>
      <Text kind="small" numberOfLines={3}>{pick(product.name)}</Text>
      <Text kind="strong">{low < Math.max(...prices) ? `${t('from')} ` : ''}{money(low)}</Text>
    </Pressable>
  );
}

export const Grid = ({ products }: { products: Product[] }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 28 }}>
    {products.map((p) => <ProductTile key={p.id} product={p} />)}
  </View>
);
