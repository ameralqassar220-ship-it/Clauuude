import { View } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { color, font } from '@/lib/theme';
import { Text } from './ui';

const look = {
  waiting: ['mist', 'muted'], quotation: ['mist', 'muted'], cancelled: ['mist', 'red'], ready: ['navy', 'white'], confirmed: ['navy', 'white'], out: ['copper', 'navy'], delivered: ['green', 'white'],
} as const;

export function StaffStatus({ status }: { status: keyof typeof look }) {
  const { t } = useI18n();
  const [bg, fg] = look[status];
  return <View style={{ backgroundColor: color[bg], borderRadius: 4, paddingHorizontal: 8, paddingVertical: 2 }}><Text tone={fg} style={{ fontSize: 12, lineHeight: 20, fontFamily: font.medium }}>{t(status)}</Text></View>;
}
