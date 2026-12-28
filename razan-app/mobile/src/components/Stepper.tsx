import { TextInput, View } from 'react-native';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { MAX_QTY } from '@/lib/store';
import { color, font } from '@/lib/theme';
import { IconButton } from './ui';

export function Stepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.min(MAX_QTY, Math.max(1, parseInt(text, 10) || 1));
    setText(String(n));
    onChange(n);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.line, borderRadius: 6 }}>
      <IconButton name="remove" label={t('less')} disabled={value <= 1} onPress={() => onChange(value - 1)} />
      <TextInput
        accessibilityLabel={t('quantity')} value={text} onChangeText={(v) => setText(v.replace(/\D/g, ''))} onBlur={commit} onSubmitEditing={commit}
        keyboardType="number-pad" maxLength={3} selectTextOnFocus style={{ width: 44, height: 44, textAlign: 'center', fontFamily: font.medium, fontSize: 16, color: color.navy, padding: 0 }}
      />
      <IconButton name="add" label={t('moreQty')} disabled={value >= MAX_QTY} onPress={() => onChange(value + 1)} />
    </View>
  );
}
