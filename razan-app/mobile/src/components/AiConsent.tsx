import { View } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { Button, Text } from './ui';

/** Asked once, before anything is sent to the AI provider. */
export function AiConsent({ onAgree, onDecline }: { onAgree?: () => void; onDecline: () => void }) {
  const { t } = useI18n();
  const { allowAi } = useStore();
  return (
    <View style={{ gap: 14 }} accessibilityLiveRegion="polite">
      <Text kind="heading">{t('aiTitle')}</Text>
      <Text>{t('aiText')}</Text>
      <Button label={t('aiAgree')} onPress={() => { allowAi(); onAgree?.(); }} />
      <Button look="outline" label={t('aiDecline')} onPress={onDecline} />
    </View>
  );
}
