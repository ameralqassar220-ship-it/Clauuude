import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Chevron, Choice, Icon, Screen, Text, open, whatsapp, s, type IconName } from '@/components/ui';
import { useI18n, type Lang } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { contact } from '@/lib/theme';

function Row({ icon, label, detail, onPress }: { icon: IconName; label: string; detail?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, s.divided, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} />
      <View style={{ flex: 1 }}><Text kind="strong">{label}</Text>{detail ? <Text kind="small" tone="muted">{detail}</Text> : null}</View>
      <Chevron />
    </Pressable>
  );
}

export default function More() {
  const { t, lang, setLang } = useI18n();
  const { staff } = useStore();
  return (
    <Screen title={t('more')}>
      <View style={{ gap: 10 }}>
        <Text kind="heading">{t('language')}</Text>
        <Choice<Lang> label={t('language')} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} />
      </View>
      <View>
        <Text kind="heading">{t('contactUs')}</Text>
        <Text kind="small" tone="muted">{t('hours')}</Text>
        <Row icon="chatbubble-ellipses-outline" label={t('assistant')} onPress={() => router.push('/assistant')} />
        <Row icon="logo-whatsapp" label={t('whatsapp')} detail={'\u200E+971 50 201 9281'} onPress={() => whatsapp()} />
        <Row icon="call-outline" label={t('call')} detail={'\u200E+971 50 201 9281'} onPress={() => open(`tel:${contact.phone}`)} />
        <Row icon="mail-outline" label={t('emailUs')} detail={contact.email} onPress={() => open(`mailto:${contact.email}`)} />
        <Row icon="globe-outline" label={t('website')} detail="razanuae.com" onPress={() => open(contact.web)} />
      </View>
      <View>
        <Row icon="document-text-outline" label={t('terms')} onPress={() => open(contact.terms)} />
        {contact.privacy ? <Row icon="lock-closed-outline" label={t('privacy')} onPress={() => open(contact.privacy)} /> : null}
        <Row icon="people-outline" label={t('staffArea')} detail={staff?.name} onPress={() => router.push('/staff')} />
      </View>
    </Screen>
  );
}
