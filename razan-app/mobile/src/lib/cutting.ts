import type { Localised } from './i18n';

// Keys and limits match server/src/cutting.js, which has the final say.
export const kinds = { door: { en: 'Glass doors', ar: 'أبواب زجاجية' }, glass: { en: 'Glass only', ar: 'زجاج فقط' }, profile: { en: 'Aluminium profiles', ar: 'قطاعات ألمنيوم' } };
export const systems = {
  slim: { en: 'Slim 2x2 hinged', ar: 'سليم 2x2 مفصلي' }, air: { en: 'Air-Hinge 2.5x2.5', ar: 'إير هنج 2.5x2.5' }, sliding: { en: 'Slim sliding', ar: 'سليم سحاب' },
  marty: { en: 'Marty handle', ar: 'مقبض مارتي' }, gola: { en: 'Gola handle', ar: 'مقبض جولا' }, shelf: { en: 'Glass shelf', ar: 'رف زجاجي' }, hanger: { en: 'Hanger pipe', ar: 'ماسورة تعليق' },
};
export const handles = { full: { en: 'Full handle', ar: 'مقبض كامل' }, half: { en: 'Half handle', ar: 'نصف مقبض' }, orbit: { en: 'Orbit handle', ar: 'مقبض أوربت' }, none: { en: 'No handle', ar: 'بدون مقبض' } };
export const colors = {
  black: { en: 'Matt Black', ar: 'أسود مطفي' }, gold: { en: 'Matt Gold', ar: 'ذهبي مطفي' }, champagne: { en: 'Matt Champagne', ar: 'شامبين مطفي' },
  silver: { en: 'Silver', ar: 'فضي' }, bronze: { en: 'Matt Bronze', ar: 'برونزي مطفي' }, brown: { en: 'Matt Brown', ar: 'بني مطفي' },
};
export const glasses = {
  clear: { en: 'Clear', ar: 'شفاف' }, frosted: { en: 'Frosted', ar: 'مثلج' }, fluted_clear: { en: 'Fluted clear', ar: 'مضلع شفاف' }, fluted_grey: { en: 'Fluted grey', ar: 'مضلع رمادي' },
  fluted_brown: { en: 'Fluted brown', ar: 'مضلع بني' }, tinted_grey: { en: 'Tinted grey', ar: 'ملون رمادي' }, tinted_bronze: { en: 'Tinted bronze', ar: 'ملون برونزي' }, tinted_black: { en: 'Tinted black', ar: 'ملون أسود' },
  reflective: { en: 'Reflective', ar: 'عاكس' }, mesh: { en: 'Mesh fabric', ar: 'شبك قماشي' }, mirror: { en: 'Mirror', ar: 'مرآة' }, other: { en: 'Other', ar: 'نوع آخر' },
};
export const sides = { left: { en: 'Hinges left', ar: 'المفصلات يسار' }, right: { en: 'Hinges right', ar: 'المفصلات يمين' } };
export const units = { mm: { en: 'mm', ar: 'مم' }, cm: { en: 'cm', ar: 'سم' }, m: { en: 'm', ar: 'م' }, inch: { en: 'inch', ar: 'إنش' } };

export type Kind = keyof typeof kinds;
export type System = keyof typeof systems;
export type Handle = keyof typeof handles;
export type Color = keyof typeof colors;
export type Glass = keyof typeof glasses;
export type Side = keyof typeof sides;
export type Unit = keyof typeof units;

/** Sizes are always kept in millimetres; `unit` only remembers how the customer typed them. */
export type CutList = {
  kind: Kind; system: System | null; handle: Handle | null; color: Color | null; glass: Glass | null; note: string; unit: Unit;
  rows: { height: number; width: number | null; qty: number; side: Side | null; note: string }[];
};
export type Scan = {
  is_cutting_list: boolean; unit: Unit | null; kind: Kind | null; system: System | null; handle: Handle | null; color: Color | null; glass: Glass | null;
  total_pieces_written: number | null; comment: string;
  rows: { height: number | null; width: number | null; qty: number | null; side: Side | null; note: string; unsure: boolean }[];
};

const MM: Record<Unit, number> = { mm: 1, cm: 10, m: 1000, inch: 25.4 };
export const toMm = (value: number, unit: Unit) => Math.round(value * MM[unit] * 10) / 10;
export const fromMm = (mm: number, unit: Unit) => String(Number((mm / MM[unit]).toFixed(unit === 'mm' ? 1 : unit === 'cm' ? 2 : 4)));

/** Reads a typed number, including Arabic digits and decimal commas. */
export const readNumber = (text: string) => {
  const plain = text.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,٫]/, '.');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(plain) ? Number(plain) : NaN;
};

export const systemsFor = (kind: Kind) => (kind === 'door' ? ['slim', 'air', 'sliding'] : Object.keys(systems)) as System[];
export const handlesFor = (system: System | null) => (system === 'slim' ? ['full', 'half', 'orbit', 'none'] : system === 'air' ? ['full', 'half', 'none'] : []) as Handle[];
/** Finishes listed on razanuae.com for each profile. */
export const colorsFor = (system: System | null, handle: Handle | null): Color[] => {
  if (system === 'gola') return ['black', 'champagne', 'silver'];
  if (system !== 'slim') return ['black', 'gold', 'champagne', ...(system === 'air' && handle === 'half' ? ['silver' as const] : [])];
  return ['black', 'gold', 'champagne', 'silver', ...(handle === 'full' ? ['bronze' as const] : handle === 'none' ? ['brown' as const] : [])];
};

const PROFILE_MAX = 3000;
const SHEETS = [[3210, 2250], [3660, 2140]];
export function sizeProblem(kind: Kind, height: number, width: number | null): 'tooSmall' | 'tooLong' | 'tooBig' | null {
  const long = Math.max(height, width ?? 0);
  const short = Math.min(height, width ?? Infinity);
  if (short < 20) return 'tooSmall';
  if (kind !== 'glass' && long > PROFILE_MAX) return 'tooLong';
  return width !== null && !SHEETS.some(([a, b]) => long <= a && short <= b) ? 'tooBig' : null;
}

export const pieces = (list: CutList) => list.rows.reduce((n, r) => n + r.qty, 0);
export const specText = (list: CutList, pick: (v: Localised) => string) =>
  [list.system && systems[list.system], list.handle && handles[list.handle], list.color && colors[list.color], list.glass && glasses[list.glass]]
    .filter((v): v is Localised => Boolean(v)).map(pick).join(', ');
/** Starts in the reader's direction; the isolate (U+2066 to U+2069) keeps "height x width" in that order in Arabic. */
export const rowText = (r: CutList['rows'][number], pick: (v: Localised) => string) =>
  `${pick({ en: '', ar: '\u200F' })}${r.qty} × \u2066${r.height}${r.width === null ? '' : ` x ${r.width}`}\u2069 ${pick(units.mm)}${r.side ? `, ${pick(sides[r.side])}` : ''}${r.note ? ` (${r.note})` : ''}`;
