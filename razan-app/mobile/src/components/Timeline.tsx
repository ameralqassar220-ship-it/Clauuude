import { View } from 'react-native';
import type { CustomerStatus } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { color } from '@/lib/theme';
import { Icon, Text } from './ui';

const steps = ['received', 'confirmed', 'ready', 'out', 'delivered'] as const;

export function Timeline({ status }: { status: CustomerStatus }) {
  const { t } = useI18n();
  if (status === 'cancelled') return <Text kind="strong" tone="red">{t('cancelled')}</Text>;
  const at = steps.indexOf(status);
  return (
    <View accessible accessibilityLabel={t(status)}>
      {steps.map((step, i) => (
        <View key={step} style={{ flexDirection: 'row', gap: 14, minHeight: i === steps.length - 1 ? 26 : 44 }}>
          <View style={{ alignItems: 'center', width: 22 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: i <= at ? color.navy : color.white, borderWidth: 2, borderColor: i <= at ? color.navy : color.line }}>
              {i <= at && <Icon name="checkmark" size={13} tone="copper" />}
            </View>
            {i < steps.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: i < at ? color.navy : color.line }} />}
          </View>
          <Text kind={i === at ? 'strong' : 'body'} tone={i <= at ? 'navy' : 'muted'} style={{ marginTop: -2 }}>{t(step)}</Text>
        </View>
      ))}
    </View>
  );
}
