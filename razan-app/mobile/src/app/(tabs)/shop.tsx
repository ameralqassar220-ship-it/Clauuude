import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { ProductTile } from '@/components/ProductTile';
import { Button, Choice, Field, Screen, Text, whatsapp } from '@/components/ui';
import { categories, searchProducts, useCatalogue } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';

export default function Shop() {
  const { t } = useI18n();
  const { products } = useCatalogue();
  const params = useLocalSearchParams<{ category?: string }>();
  const [category, setCategory] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (params.category) {
      setCategory(Number(params.category));
      setQuery('');
    }
  }, [params]);
  const found = useMemo(() => searchProducts(products, query, category), [products, query, category]);

  return (
    <Screen title={t('shop')} scroll={false}>
      <FlatList
        data={found} keyExtractor={(p) => String(p.id)} renderItem={({ item }) => <ProductTile product={item} />}
        numColumns={2} columnWrapperStyle={{ justifyContent: 'space-between' }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32, gap: 28 }}
        ListHeaderComponent={
          <View style={{ gap: 14 }}>
            <Field label={t('search')} value={query} onChangeText={setQuery} returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
            <Choice<number | null> label={t('categories')} value={category} onChange={setCategory} options={[{ value: null, label: t('all') }, ...categories.map((c) => ({ value: c.id, label: t(c.label) }))]} />
          </View>
        }
        ListEmptyComponent={
          <View style={{ gap: 16 }}>
            <Text>{t('noResults')}</Text>
            <Button look="outline" label={t('clear')} onPress={() => { setQuery(''); setCategory(null); }} />
            <Button look="whatsapp" icon="logo-whatsapp" label={t('askWhatsapp')} onPress={() => whatsapp(query)} />
          </View>
        }
      />
    </Screen>
  );
}
