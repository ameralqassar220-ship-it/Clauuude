import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { AiConsent } from '@/components/AiConsent';
import { Button, Choice, Field, Icon, IconButton, Notice, Screen, Text, s } from '@/components/ui';
import { api, connected, explain } from '@/lib/api';
import {
  colors, colorsFor, fromMm, glasses, handles, handlesFor, kinds, readNumber, sides, sizeProblem, systems, systemsFor, toMm, units,
  type CutList, type Glass, type Kind, type Scan, type Side, type Unit,
} from '@/lib/cutting';
import { useI18n, type Localised } from '@/lib/i18n';
import { CameraDenied, getPhoto, type Photo } from '@/lib/photo';
import { useStore } from '@/lib/store';
import type { Key } from '@/lib/strings';
import { color, font } from '@/lib/theme';

type Row = { key: number; height: string; width: string; qty: string; side: Side | null; note: string; unsure: boolean };
type Spec = Pick<CutList, 'kind' | 'system' | 'handle' | 'color' | 'glass' | 'note'>;
const MAX_ROWS = 100;
let nextKey = 0;
const blank = (side: Side | null = null): Row => ({ key: nextKey++, height: '', width: '', qty: '1', side, note: '', unsure: false });
const isBlank = (r: Row) => !r.height.trim() && !r.width.trim();

/** Drops choices that the picked system does not come in. */
const tidy = (spec: Spec): Spec => {
  const system = spec.kind !== 'glass' && spec.system && systemsFor(spec.kind).includes(spec.system) ? spec.system : null;
  const handle = spec.handle && handlesFor(system).includes(spec.handle) ? spec.handle : null;
  const finish = spec.color && colorsFor(system, handle).includes(spec.color) ? spec.color : null;
  return { ...spec, system, handle, color: spec.kind === 'glass' ? null : finish, glass: spec.kind === 'profile' ? null : spec.glass };
};

export default function CutToSize() {
  const params = useLocalSearchParams<{ edit?: string }>();
  const { t, pick, lang } = useI18n();
  const { lists, saveList, aiOk } = useStore();
  const index = params.edit === undefined ? null : Number(params.edit);
  const [saved] = useState(() => (index === null ? undefined : lists[index]));
  const [spec, setSpec] = useState<Spec>(saved ?? { kind: 'door', system: null, handle: null, color: null, glass: null, note: '' });
  const [unit, setUnit] = useState<Unit | null>(saved?.unit ?? 'mm');
  const [rows, setRows] = useState<Row[]>(() => saved
    ? saved.rows.map((r) => ({ key: nextKey++, height: fromMm(r.height, saved.unit), width: r.width === null ? '' : fromMm(r.width, saved.unit), qty: String(r.qty), side: r.side, note: r.note, unsure: false }))
    : [blank()]);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [large, setLarge] = useState(false);
  const [scan, setScan] = useState<Pick<Scan, 'comment' | 'total_pieces_written' | 'is_cutting_list'> | null>(null);
  const [asking, setAsking] = useState<'camera' | 'library' | null>(null);
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState('');
  const [checked, setChecked] = useState(false);
  const busy = useRef(false);

  const change = (patch: Partial<Spec>) => setSpec((old) => tidy({ ...old, ...patch }));
  const setRow = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, unsure: false, ...patch } : r)));

  const read = async (from: 'camera' | 'library') => {
    if (busy.current) return;
    busy.current = true;
    setAsking(null);
    setFailure('');
    try {
      const picture = await getPhoto(from, 2000, 0.8);
      if (!picture) return;
      setReading(true);
      setPhoto(picture);
      setScan(null);
      const found = await api.scan(picture.base64, lang);
      const kept = rows.filter((r) => !isBlank(r));
      setScan(kept.length ? { ...found, total_pieces_written: null } : found);
      if (!found.rows.length) return;
      // A second page joins the first one. If its unit differs it is converted; if unknown, the customer checks each row.
      const convert = kept.length > 0 && unit !== null && found.unit !== null && found.unit !== unit;
      const number = (v: number | null) => (v === null ? '' : convert ? fromMm(toMm(v, found.unit!), unit!) : String(v));
      const added = found.rows.map((r) => ({
        key: nextKey++, height: number(r.height), width: number(r.width), qty: r.qty === null ? '' : String(r.qty), side: r.side, note: r.note.slice(0, 300),
        unsure: r.unsure || (kept.length > 0 && found.unit === null),
      }));
      setRows([...kept, ...added].slice(0, MAX_ROWS));
      if (!kept.length) {
        setUnit(found.unit);
        setSpec((old) => tidy({ ...old, kind: found.kind ?? old.kind, system: found.system ?? old.system, handle: found.handle ?? old.handle, color: found.color ?? old.color, glass: found.glass ?? old.glass }));
      }
      setChecked(false);
    } catch (e) {
      setFailure(e instanceof CameraDenied ? t('cameraDenied') : explain(e, t));
    } finally {
      busy.current = false;
      setReading(false);
    }
  };
  const start = (from: 'camera' | 'library') => (aiOk ? read(from) : setAsking(from));

  const flat = spec.kind === 'profile';
  const used = rows.filter((r) => !isBlank(r));
  const problem = (r: Row): Key | null => {
    const height = readNumber(r.height);
    const width = flat ? null : readNumber(r.width);
    const qty = readNumber(r.qty);
    if (Number.isNaN(height) || Number.isNaN(width ?? 0)) return 'badSize';
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return 'badQty';
    return unit && sizeProblem(spec.kind, toMm(height, unit), width === null ? null : toMm(width, unit));
  };
  const total = used.reduce((n, r) => n + (readNumber(r.qty) || 0), 0);
  const tallest = unit ? Math.max(0, ...used.map((r) => toMm(readNumber(r.height) || 0, unit))) : 0;
  const missing = {
    unit: !unit, system: spec.kind !== 'glass' && !spec.system, handle: handlesFor(spec.system).length > 0 && !spec.handle,
    color: spec.kind !== 'glass' && !spec.color, glass: !flat && !spec.glass, note: !flat && spec.glass === 'other' && !spec.note.trim(),
  };
  const blocker: Key | null = !used.length ? 'noSizes'
    : used.some((r) => r.unsure) ? 'confirmRows'
    : Object.values(missing).some(Boolean) || used.some(problem) ? 'checkFields' : null;

  const submit = () => {
    setChecked(true);
    if (blocker || !unit) return;
    saveList({
      ...spec, note: spec.note.trim(), unit,
      rows: used.map((r) => ({
        height: toMm(readNumber(r.height), unit), width: flat ? null : toMm(readNumber(r.width), unit), qty: readNumber(r.qty),
        side: spec.kind === 'door' ? r.side : null, note: r.note.trim(),
      })),
    }, index);
    router.dismissTo('/cart');
  };

  const pickOne = <T extends string>(title: Key, names: Record<T, Localised>, options: T[], value: T | null, onChange: (v: T) => void, wrong: boolean) => (
    <View style={{ gap: 8 }}>
      <Text kind="strong">{t(title)}</Text>
      <Choice<T | null> label={t(title)} value={value} onChange={(v) => v && onChange(v)} options={options.map((o) => ({ value: o, label: pick(names[o]) }))} />
      {checked && wrong && <Text kind="small" tone="red">{t('chooseOne')}</Text>}
    </View>
  );
  const cell = (r: Row, field: 'height' | 'width' | 'qty', label: Key, wide: boolean) => (
    <TextInput
      accessibilityLabel={t(label)} value={r[field]} onChangeText={(v) => setRow(r.key, { [field]: v })} keyboardType={field === 'qty' ? 'number-pad' : 'decimal-pad'} maxLength={9}
      maxFontSizeMultiplier={1.2} selectTextOnFocus style={[own.cell, { flex: wide ? 1 : undefined, width: wide ? undefined : 52 }, r.unsure && { borderColor: color.copperInk, borderWidth: 2 }]}
    />
  );

  return (
    <Screen
      back title={t('cutTitle')}
      footer={
        <>
          {checked && blocker && <Notice tone="red" text={t(blocker)} />}
          <View style={s.between}><Text>{t('pieces')}</Text><Text kind="heading">{total}</Text></View>
          <Button disabled={reading} label={t(saved ? 'saveChanges' : 'addToCart')} onPress={submit} />
        </>
      }
    >
      {connected && (asking ? <AiConsent onAgree={() => read(asking)} onDecline={() => setAsking(null)} /> : (
        <View style={own.scan}>
          <Text kind="heading">{t(photo ? 'scanAnother' : 'scanTitle')}</Text>
          {!photo && <Text kind="small">{t('scanText')}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button style={{ flex: 1 }} disabled={reading} icon="camera-outline" label={t('takePhoto')} onPress={() => start('camera')} />
            <Button style={{ flex: 1 }} disabled={reading} look="outline" icon="image-outline" label={t('choosePhoto')} onPress={() => start('library')} />
          </View>
        </View>
      ))}
      {failure ? <Notice tone="red" text={failure} /> : null}
      {photo && (
        <View style={{ gap: 10 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('enlarge')} onPress={() => setLarge(!large)} style={{ backgroundColor: color.mist }}>
            <Image source={photo.uri} style={large ? { width: '100%', aspectRatio: photo.width / photo.height } : { width: '100%', height: 220 }} contentFit="contain" />
          </Pressable>
          {reading ? <View style={s.row} accessibilityLiveRegion="polite"><ActivityIndicator color={color.navy} /><Text style={{ flex: 1 }}>{t('reading')}</Text></View> : <Text kind="small" tone="muted">{t('enlarge')}</Text>}
        </View>
      )}
      {scan && <Notice tone={scan.is_cutting_list ? 'navy' : 'red'} text={[scan.is_cutting_list && t('scanned'), scan.comment].filter(Boolean).join(' ')} />}
      {scan?.total_pieces_written != null && scan.total_pieces_written !== total && <Notice tone="red" text={`${t('totalDiffers')} ${scan.total_pieces_written}`} />}

      {pickOne<Kind>('whatToCut', kinds, Object.keys(kinds) as Kind[], spec.kind, (kind) => change({ kind }), false)}
      {spec.kind !== 'glass' && pickOne('system', systems, systemsFor(spec.kind), spec.system, (system) => change({ system }), missing.system)}
      {handlesFor(spec.system).length > 0 && pickOne('handle', handles, handlesFor(spec.system), spec.handle, (handle) => change({ handle }), missing.handle)}
      {spec.system && pickOne('finish', colors, colorsFor(spec.system, spec.handle), spec.color, (c) => change({ color: c }), missing.color)}
      {!flat && pickOne<Glass>('glassType', glasses, Object.keys(glasses) as Glass[], spec.glass, (glass) => change({ glass }), missing.glass)}

      <View style={{ gap: 12 }}>
        {pickOne<Unit>('unit', units, Object.keys(units) as Unit[], unit, setUnit, false)}
        {!unit && <Notice tone="red" text={t('chooseUnit')} />}
        {spec.kind === 'door' && tallest > 0 && tallest < 300 && <Notice tone="red" text={t('looksSmall')} />}
        <View style={[s.row, { gap: 8 }]}>
          <View style={{ width: 22 }} />
          <Text kind="small" center style={{ flex: 1 }}>{t(flat ? 'length' : 'height')}</Text>
          {!flat && <><View style={{ width: 10 }} /><Text kind="small" center style={{ flex: 1 }}>{t('width')}</Text></>}
          <Text kind="small" center style={{ width: 52 }}>{t('qty')}</Text>
          <View style={{ width: 44 }} />
        </View>
        {rows.map((r, i) => {
          const wrong = !isBlank(r) && checked ? problem(r) : null;
          return (
            <View key={r.key} style={[own.row, r.unsure && own.unsure]}>
              <View style={[s.row, { gap: 8 }]}>
                <Text kind="small" tone="muted" center style={{ width: 22 }}>{i + 1}</Text>
                {cell(r, 'height', flat ? 'length' : 'height', true)}
                {!flat && <><Text kind="small" center style={{ width: 10 }}>×</Text>{cell(r, 'width', 'width', true)}</>}
                {cell(r, 'qty', 'qty', false)}
                <IconButton name="trash-outline" label={t('remove')} onPress={() => setRows((all) => (all.length > 1 ? all.filter((x) => x.key !== r.key) : [blank()]))} />
              </View>
              {spec.kind === 'door' && spec.system !== 'sliding' && (
                <Choice<Side | null> label={t('hingeSide')} value={r.side} onChange={(side) => setRow(r.key, { side: side === r.side ? null : side, unsure: r.unsure })} options={(['left', 'right'] as Side[]).map((v) => ({ value: v, label: pick(sides[v]) }))} />
              )}
              <TextInput
                accessibilityLabel={t('rowNote')} placeholder={t('rowNote')} placeholderTextColor={color.muted} value={r.note} onChangeText={(note) => setRow(r.key, { note, unsure: r.unsure })} maxLength={300}
                maxFontSizeMultiplier={1.3} multiline style={[own.note, { textAlign: lang === 'ar' ? 'right' : 'left' }]}
              />
              {wrong && <Text kind="small" tone="red">{t(wrong)}</Text>}
              {r.unsure && (
                <Pressable accessibilityRole="button" onPress={() => setRow(r.key, {})} style={[s.between, { minHeight: 44 }]}>
                  <Text kind="small" tone="copperInk" style={{ flex: 1 }}>{t('unsure')}</Text>
                  <View style={[s.row, { gap: 4 }]}><Icon name="checkmark" size={18} /><Text kind="small" style={s.link}>{t('isCorrect')}</Text></View>
                </Pressable>
              )}
            </View>
          );
        })}
        <Button look="outline" icon="add" disabled={rows.length >= MAX_ROWS} label={t('addSize')} onPress={() => setRows((all) => [...all, blank(all.at(-1)?.side)])} />
      </View>

      <Field label={t('listNote')} hint={t('listNoteHint')} error={checked && missing.note ? t('describeGlass') : undefined} value={spec.note} onChangeText={(note) => change({ note })} multiline maxLength={300} />
      <Notice text={t('cutTerms')} />
    </Screen>
  );
}

const own = StyleSheet.create({
  scan: { backgroundColor: color.mist, marginHorizontal: -20, padding: 20, gap: 12 },
  row: { gap: 10, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: color.line },
  unsure: { borderStartWidth: 4, borderStartColor: color.copperInk, paddingStart: 10 },
  cell: { minWidth: 0, height: 48, borderWidth: 1, borderColor: color.muted, borderRadius: 6, textAlign: 'center', fontFamily: font.medium, fontSize: 16, color: color.navy, paddingHorizontal: 4, paddingVertical: 0 },
  note: { minHeight: 44, paddingVertical: 10, fontFamily: font.regular, fontSize: 14, color: color.navy },
});
