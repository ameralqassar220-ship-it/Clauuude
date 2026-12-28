// Cut-to-size lists: what a customer may order, and how it reads on the Odoo quotation.
import { ApiError } from './errors.js';

export const KINDS = { door: 'Glass doors', glass: 'Glass only', profile: 'Aluminium profiles' };
export const SYSTEMS = { slim: 'Slim 2x2 hinged', air: 'Air-Hinge 2.5x2.5', sliding: 'Slim sliding', marty: 'Marty handle profile (18mm panels)', gola: 'Gola L handle', shelf: 'Glass shelf profile', hanger: 'Hanger pipe' };
const DOOR_SYSTEMS = ['slim', 'air', 'sliding'];
const WITH_HANDLE = ['slim', 'air'];
export const HANDLES = { full: 'Full handle', half: 'Half handle', orbit: 'Orbit handle', none: 'No handle' };
export const COLORS = { black: 'Matt Black', gold: 'Matt Gold', champagne: 'Matt Champagne', silver: 'Silver', bronze: 'Matt Bronze', brown: 'Matt Brown' };
export const GLASS = {
  clear: 'Clear', frosted: 'Frosted', fluted_clear: 'Fluted clear', fluted_grey: 'Fluted grey', fluted_brown: 'Fluted brown',
  tinted_grey: 'Tinted grey', tinted_bronze: 'Tinted bronze', tinted_black: 'Tinted black', reflective: 'Reflective', mesh: 'Mesh fabric', mirror: 'Mirror', other: 'Other (see note)',
};
export const SIDES = { left: 'hinges left', right: 'hinges right' };

// From razanuae.com: profiles come in 3 m lengths; full glass sheets are 3.21 x 2.25 m or 3.66 x 2.14 m.
const PROFILE_MAX = 3000;
const SHEETS = [[3210, 2250], [3660, 2140]];
const MIN = 20;

const bad = (field) => new ApiError(400, 'invalid', field);
const option = (value, options, needed) => {
  if (value == null || value === '') {
    if (needed) throw bad('lists');
    return null;
  }
  if (!Object.hasOwn(options, value)) throw bad('lists');
  return value;
};
const note = (value) => {
  if (value != null && (typeof value !== 'string' || value.length > 300)) throw bad('lists');
  return value?.trim() ?? '';
};
const size = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad('lists');
  const mm = Math.round(value * 10) / 10;
  if (mm < MIN) throw new ApiError(400, 'size_out_of_range');
  return mm;
};

export function parseLists(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 10) throw bad('lists');
  return input.map((l) => {
    const kind = option(l?.kind, KINDS, true);
    const framed = kind !== 'glass';
    const system = framed ? option(l.system, SYSTEMS, true) : null;
    if (kind === 'door' && !DOOR_SYSTEMS.includes(system)) throw bad('lists');
    if (!Array.isArray(l.rows) || !l.rows.length || l.rows.length > 100) throw bad('lists');
    return {
      kind,
      system,
      handle: WITH_HANDLE.includes(system) ? option(l.handle, HANDLES, true) : null,
      color: framed ? option(l.color, COLORS, true) : null,
      glass: kind !== 'profile' ? option(l.glass, GLASS, true) : null,
      note: note(l.note),
      rows: l.rows.map((r) => {
        if (!Number.isInteger(r?.qty) || r.qty < 1 || r.qty > 999) throw bad('lists');
        const height = size(r.height);
        const width = kind === 'profile' ? null : size(r.width);
        const [long, short] = [Math.max(height, width ?? 0), Math.min(height, width ?? 0)];
        const fits = framed ? long <= PROFILE_MAX : true;
        if (!fits || (width && !SHEETS.some(([a, b]) => long <= a && short <= b))) throw new ApiError(400, 'size_out_of_range');
        return { height, width, qty: r.qty, side: kind === 'door' ? option(r.side, SIDES, false) : null, note: note(r.note) };
      }),
    };
  });
}

export function describeList(list, number) {
  const pieces = list.rows.reduce((n, r) => n + r.qty, 0);
  const spec = [KINDS[list.kind], SYSTEMS[list.system], HANDLES[list.handle], list.color && `profile ${COLORS[list.color]}`, list.glass && `glass ${GLASS[list.glass]}`];
  return [
    `Cutting list ${number}: ${spec.filter(Boolean).join(', ')}`,
    ...list.rows.map((r, i) => {
      const dims = r.width === null ? `${r.height} mm long` : `H ${r.height} x W ${r.width} mm`;
      return `${i + 1}) ${dims}, qty ${r.qty}${r.side ? `, ${SIDES[r.side]}` : ''}${r.note ? ` (${r.note})` : ''}`;
    }),
    `Total pieces: ${pieces}`,
    list.note && `Customer note: ${list.note}`,
  ].filter(Boolean).join('\n');
}
