import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { StaffStatus } from '@/components/StaffStatus';
import { Button, Field, Notice, Screen, Text, open, whatsapp, s } from '@/components/ui';
import { explain, type DeliveryDetail, type staffApi } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { digitsOnly } from '@/lib/phone';
import { useStore } from '@/lib/store';
import { color } from '@/lib/theme';

export default function DeliveryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, date, time } = useI18n();
  const { staff, asStaff } = useStore();
  const [d, setD] = useState<DeliveryDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const [needsOffice, setNeedsOffice] = useState(false);

  const run = useCallback(async (work: (c: ReturnType<typeof staffApi>) => Promise<DeliveryDetail>) => {
    setBusy(true);
    setFailure('');
    try {
      const next = await asStaff(work);
      setD(next);
      setNeedsOffice(Boolean(next.needsOffice));
    } catch (e) {
      setFailure(explain(e, t));
    } finally {
      setBusy(false);
    }
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(() => run((c) => c.delivery(id)), [run, id]);
  useEffect(() => void load(), [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const takePhoto = async () => {
    setFailure('');
    try {
      if (Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setFailure(t('cameraDenied'));
      const shot = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 0.8 });
      if (shot.canceled) return;
      // Small enough to send over a weak mobile signal, and still clear.
      const rendered = await ImageManipulator.manipulate(shot.assets[0].uri).resize({ width: 1280 }).renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
      if (saved.base64) setPhoto({ uri: saved.uri, base64: saved.base64.replace(/^data:[^,]*,/, '') });
    } catch {
      setFailure(t('e_other'));
    }
  };

  if (!staff) return <Redirect href="/staff" />;
  if (!d) {
    return (
      <Screen back title={t('deliveries')}>
        {failure ? <Notice tone="red" text={failure} action={t('tryAgain')} onAction={load} /> : <ActivityIndicator color={color.navy} />}
      </Screen>
    );
  }
  const active = d.status === 'ready' || d.status === 'out';
  return (
    <Screen
      back title={d.order ?? d.ref} right={<StaffStatus status={d.status} />}
      footer={
        active && !needsOffice ? (
          <>
            {failure ? <Notice tone="red" text={failure} /> : null}
            {d.status === 'ready'
              ? <Button busy={busy} label={t('start')} onPress={() => run((c) => c.start(id))} />
              : <Button busy={busy} disabled={!receivedBy.trim()} label={t('markDelivered')} onPress={() => run((c) => c.complete(id, { receivedBy: receivedBy.trim(), photo: photo?.base64 }))} />}
          </>
        ) : null
      }
    >
      {needsOffice && <Notice text={t('needsOffice')} />}
      {d.status === 'waiting' && <Notice text={t('notReady')} />}
      {!active && failure ? <Notice tone="red" text={failure} /> : null}
      <View style={{ gap: 4 }}>
        <Text kind="title">{d.customer}</Text>
        <Text>{d.address || t('noAddress')}</Text>
        {(d.done ?? d.scheduled) && <Text tone="muted">{date((d.done ?? d.scheduled)!)}, {time((d.done ?? d.scheduled)!)}</Text>}
        {d.driver && <Text kind="small" tone="muted">{t('driver')}: {d.driver}</Text>}
      </View>
      <View style={{ gap: 10 }}>
        {d.address ? <Button look="outline" icon="navigate-outline" label={t('map')} onPress={() => open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.address}, UAE`)}`)} /> : null}
        {d.phone ? (
          <View style={s.row}>
            <Button style={{ flex: 1 }} look="outline" icon="call-outline" label={t('call')} onPress={() => open(`tel:${d.phone!.replace(/[^\d+]/g, '')}`)} />
            <Button style={{ flex: 1 }} look="outline" icon="logo-whatsapp" label={t('whatsapp')} onPress={() => whatsapp('', digitsOnly(d.phone!).replace(/^00/, '').replace(/^0/, '971'))} />
          </View>
        ) : <Text tone="muted">{t('noPhone')}</Text>}
      </View>
      {d.note ? <Notice text={d.note} /> : null}
      <View>
        <Text kind="heading">{t('items')}</Text>
        {d.items.map((item, i) => (
          <View key={i} style={[s.divided, { flexDirection: 'row', gap: 14, paddingVertical: 12 }]}>
            <Text kind="heading" style={{ minWidth: 34 }}>{item.qty}</Text>
            <View style={{ flex: 1 }}>
              <Text>{item.name}</Text>
              {d.status !== 'delivered' && item.ready < item.qty && <Text kind="small" tone="red">{item.ready} {t('readyQty')}</Text>}
            </View>
          </View>
        ))}
      </View>
      {d.status === 'ready' && <Text kind="small" tone="muted">{t('startHint')}</Text>}
      {d.status === 'out' && !needsOffice && (
        <View style={{ gap: 14 }}>
          <Text kind="heading">{t('handOver')}</Text>
          <Field label={t('receivedBy')} value={receivedBy} onChangeText={setReceivedBy} autoComplete="off" maxLength={100} />
          {photo && <Image accessibilityLabel={t('proofPhoto')} source={photo.uri} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 4 }} contentFit="cover" />}
          <Button look="outline" icon="camera-outline" label={t(photo ? 'retakePhoto' : 'takePhoto')} onPress={takePhoto} />
        </View>
      )}
    </Screen>
  );
}
