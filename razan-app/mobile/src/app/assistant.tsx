import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { AiConsent } from '@/components/AiConsent';
import { Grid } from '@/components/ProductTile';
import { Button, Icon, Notice, Screen, Text, whatsapp } from '@/components/ui';
import { api, connected, explain, type ChatMessage } from '@/lib/api';
import { useCatalogue, type Product } from '@/lib/catalogue';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import type { Key } from '@/lib/strings';
import { color, font } from '@/lib/theme';

const starters: Key[] = ['ask1', 'ask2', 'ask3'];

export default function Assistant() {
  const { t, rtl } = useI18n();
  const { product } = useCatalogue();
  const { aiOk, chat, setChat } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const scroller = useRef<ScrollViewInstance>(null);

  const ask = async (question: string, history: ChatMessage[] = chat) => {
    if (!question.trim() || busy) return;
    const messages: ChatMessage[] = [...history, { role: 'user', text: question.trim() }];
    setChat(messages);
    setText('');
    setFailure('');
    setBusy(true);
    try {
      const answer = await api.ask(messages.slice(-12).map((m) => ({ role: m.role, text: m.text.slice(0, 2000) })));
      setChat([...messages, { role: 'assistant', text: answer.reply, productIds: answer.productIds, nextStep: answer.nextStep }]);
    } catch (e) {
      setFailure(explain(e, t));
    } finally {
      setBusy(false);
    }
  };
  const retry = () => {
    const last = chat.at(-1);
    if (last?.role === 'user') ask(last.text, chat.slice(0, -1));
  };
  const lastQuestion = chat.findLast((m) => m.role === 'user')?.text ?? '';
  const steps = {
    cut_to_size: <Button look="outline" icon="cut-outline" label={t('enterSizes')} onPress={() => router.push('/cut')} />,
    track_order: <Button look="outline" icon="receipt-outline" label={t('trackOrder')} onPress={() => router.navigate('/orders')} />,
    whatsapp: <Button look="whatsapp" icon="logo-whatsapp" label={t('askWhatsapp')} onPress={() => whatsapp(lastQuestion)} />,
    none: null,
  };

  if (!connected) return <Screen back title={t('assistant')}><Text>{t('aiOffline')}</Text><Button look="whatsapp" icon="logo-whatsapp" label={t('askWhatsapp')} onPress={() => whatsapp()} /></Screen>;
  if (!aiOk) return <Screen back title={t('assistant')}><AiConsent onDecline={() => (router.canGoBack() ? router.back() : router.replace('/'))} /></Screen>;
  return (
    <Screen
      back title={t('assistant')} scroll={false}
      footer={
        <View style={own.compose}>
          <TextInput
            accessibilityLabel={t('question')} placeholder={t('question')} placeholderTextColor={color.muted} value={text} onChangeText={setText} multiline maxLength={2000} maxFontSizeMultiplier={1.3}
            onKeyPress={(e) => {
              if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter') { e.preventDefault(); ask(text); }
            }}
            style={[own.input, { textAlign: rtl ? 'right' : 'left' }]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={t('send')} disabled={busy || !text.trim()} onPress={() => ask(text)} style={[own.send, (busy || !text.trim()) && { opacity: 0.4 }]}>
            <Icon name="arrow-up" tone="white" />
          </Pressable>
        </View>
      }
    >
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" onContentSizeChange={() => chat.length > 0 && scroller.current?.scrollToEnd({ animated: true })} style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 18 }}>
        <Text kind="small" tone="muted">{t('assistantNote')}</Text>
        {!chat.length && starters.map((k) => (
          <Pressable key={k} accessibilityRole="button" onPress={() => ask(t(k))} style={({ pressed }) => [own.starter, pressed && { opacity: 0.6 }]}><Text>{t(k)}</Text></Pressable>
        ))}
        {chat.map((m, i) => m.role === 'user' ? (
          <View key={i} style={own.question}><Text tone="white" selectable>{m.text}</Text></View>
        ) : (
          <View key={i} style={{ gap: 16 }} accessibilityLiveRegion={i === chat.length - 1 ? 'polite' : 'none'}>
            <Text selectable>{m.text}</Text>
            {m.productIds?.length ? <Grid products={m.productIds.map(product).filter((p): p is Product => Boolean(p))} /> : null}
            {steps[m.nextStep ?? 'none']}
          </View>
        ))}
        {busy && <ActivityIndicator accessibilityLabel={t('thinking')} color={color.navy} style={{ alignSelf: 'flex-start' }} />}
        {failure ? <Notice tone="red" text={failure} action={t('tryAgain')} onAction={retry} /> : null}
      </ScrollView>
    </Screen>
  );
}

const own = StyleSheet.create({
  starter: { borderWidth: 1, borderColor: color.line, borderRadius: 6, padding: 14 },
  question: { alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: color.navy, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderWidth: 1, borderColor: color.muted, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 11, fontFamily: font.regular, fontSize: 16, color: color.navy },
  send: { width: 48, height: 48, borderRadius: 6, backgroundColor: color.navy, alignItems: 'center', justifyContent: 'center' },
});
