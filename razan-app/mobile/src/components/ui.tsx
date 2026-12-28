import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, View,
  type StyleProp, type TextProps, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/lib/i18n';
import { color, contact, font } from '@/lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const sizes = {
  hero: { fontSize: 27, lineHeight: 39, fontFamily: font.bold },
  title: { fontSize: 21, lineHeight: 31, fontFamily: font.bold },
  heading: { fontSize: 17, lineHeight: 26, fontFamily: font.bold },
  body: { fontSize: 15, lineHeight: 25, fontFamily: font.regular },
  strong: { fontSize: 15, lineHeight: 25, fontFamily: font.medium },
  small: { fontSize: 13, lineHeight: 21, fontFamily: font.regular },
};

// Phones align text to the layout direction by themselves; the web preview needs telling.
const webStart = Platform.OS === 'web' ? ({ textAlign: 'start' } as object) : null;

export function Text({ kind = 'body', tone = 'navy', center, style, ...rest }: TextProps & { kind?: keyof typeof sizes; tone?: keyof typeof color; center?: boolean }) {
  return <RNText maxFontSizeMultiplier={1.5} {...rest} style={[sizes[kind], { color: color[tone] }, webStart, center && { textAlign: 'center' }, style]} />;
}

export const Icon = ({ name, size = 22, tone = 'navy' }: { name: IconName; size?: number; tone?: keyof typeof color }) => (
  <Ionicons name={name} size={size} color={color[tone]} />
);

export function Chevron({ back, tone = 'muted', size = 20 }: { back?: boolean; tone?: keyof typeof color; size?: number }) {
  const { rtl } = useI18n();
  return <Icon name={Boolean(back) !== rtl ? 'chevron-back' : 'chevron-forward'} tone={tone} size={size} />;
}

type ButtonProps = { label: string; onPress: () => void; icon?: IconName; look?: 'solid' | 'outline' | 'whatsapp'; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> };
export function Button({ label, onPress, icon, look = 'solid', busy, disabled, style }: ButtonProps) {
  const tone = look === 'outline' ? 'navy' : 'white';
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled || busy), busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.button, s[look], (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style]}
    >
      {busy ? <ActivityIndicator color={color[tone]} /> : icon && <Icon name={icon} size={20} tone={tone} />}
      <Text kind="strong" tone={tone} center style={{ flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ name, label, onPress, disabled }: { name: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconButton, (pressed || disabled) && { opacity: 0.4 }]}>
      <Icon name={name} />
    </Pressable>
  );
}

export function Choice<T extends string | number | null>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.value)} style={[s.choice, on && s.choiceOn]}>
            <Text kind="small" tone={on ? 'white' : 'navy'} style={{ fontFamily: font.medium }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, error, hint, style, ...input }: TextInputProps & { label: string; error?: string; hint?: string }) {
  const { rtl } = useI18n();
  // Phone numbers and emails read left to right, even on Arabic screens.
  const ltr = ['phone-pad', 'email-address'].includes(input.keyboardType ?? '');
  return (
    <View style={{ gap: 6 }}>
      <Text kind="small" style={{ fontFamily: font.medium }}>{label}</Text>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={color.muted} maxFontSizeMultiplier={1.5} {...input}
        style={[
          s.input, { textAlign: rtl ? 'right' : 'left', writingDirection: rtl && !ltr ? 'rtl' : 'ltr' },
          input.multiline && { minHeight: 88, textAlignVertical: 'top' }, error ? { borderColor: color.red } : null, style,
        ]}
      />
      {error ? <Text kind="small" tone="red" accessibilityLiveRegion="polite">{error}</Text> : hint ? <Text kind="small" tone="muted">{hint}</Text> : null}
    </View>
  );
}

export function Notice({ text, tone = 'navy', action, onAction }: { text: string; tone?: 'navy' | 'red' | 'green'; action?: string; onAction?: () => void }) {
  return (
    <View style={[s.notice, { borderStartColor: color[tone] }]} accessibilityLiveRegion="polite">
      <Text kind="small" tone={tone}>{text}</Text>
      {action && onAction ? <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}><Text kind="small" style={s.link}>{action}</Text></Pressable> : null}
    </View>
  );
}

/** Screen with a title bar. `footer` stays fixed above the keyboard. */
export function Screen({ title, back, right, footer, children, scroll = true }: { title: string; back?: boolean; right?: ReactNode; footer?: ReactNode; children: ReactNode; scroll?: boolean }) {
  const { t } = useI18n();
  const inset = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} style={{ flex: 1, backgroundColor: color.white }}>
      <View style={[s.bar, { paddingTop: inset.top + 8 }]}>
        {back && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('back')} hitSlop={10} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={s.back}>
            <Chevron back tone="navy" size={26} />
          </Pressable>
        )}
        <Text kind="title" accessibilityRole="header" style={{ flex: 1 }}>{title}</Text>
        {right}
      </View>
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: 32 + (footer ? 0 : inset.bottom), gap: 20 }}>{children}</ScrollView>
      ) : children}
      {footer ? <View style={[s.footer, { paddingBottom: Math.max(inset.bottom, 12) }]}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

export const open = (url: string) => void Linking.openURL(url).catch(() => {});
export const whatsapp = (text = '', number = contact.whatsapp) => open(`https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`);

export const s = StyleSheet.create({
  button: { minHeight: 52, borderRadius: 6, paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  solid: { backgroundColor: color.navy },
  outline: { borderWidth: 1.5, borderColor: color.navy },
  whatsapp: { backgroundColor: color.green },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, borderColor: color.line, backgroundColor: color.white },
  choiceOn: { backgroundColor: color.navy, borderColor: color.navy },
  input: { minHeight: 50, borderWidth: 1, borderColor: color.muted, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, fontFamily: font.regular, color: color.navy, backgroundColor: color.white },
  notice: { backgroundColor: color.mist, borderStartWidth: 4, padding: 14, gap: 6 },
  link: { fontFamily: font.medium, textDecorationLine: 'underline' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 10, minHeight: 56, backgroundColor: color.white },
  back: { width: 32, height: 40, justifyContent: 'center', marginStart: -8 },
  footer: { borderTopWidth: 1, borderTopColor: color.line, paddingHorizontal: 20, paddingTop: 12, gap: 10, backgroundColor: color.white },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  divided: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: color.line },
});
