import { boundsOf, naturalHeight } from './relief';
import { edgeAt, outsideEdge, pitsOf } from './pits';
import { beside, nearestOnTrack, RUNOFF, shapeAt, trackLength } from './track';
import type { Point, Track } from './types';

export type Theme = 'coast' | 'industry' | 'provence' | 'mountain' | 'desert' | 'city' | 'forest';
export type PropKind =
  | 'palm' | 'tree' | 'oak' | 'fir' | 'bush' | 'rock' | 'house' | 'parasol' | 'boat'
  | 'warehouse' | 'container' | 'tank' | 'pallet' | 'tires'
  | 'cactus' | 'butte' | 'tent' | 'camel' | 'tower' | 'block';

export interface Prop extends Point {
  kind: PropKind;
  angle: number;
  scale: number;
  /** Choisit une couleur parmi celles du modèle. */
  variant: number;
}

/** Portion de vibreur, au bord de la route. */
export interface Curb extends Point {
  angle: number;
  red: boolean;
}

export const CURB_LENGTH = 26;

/** Au bord de la mer : la plage commence à `beach`, l'eau à `sea`. Au sud du circuit, donc en y croissant. */
export function shoreOf(track: Track): { beach: number; sea: number } | null {
  if (themeOf(track) !== 'coast') return null;
  const beach = boundsOf(track).bottom + track.roadWidth / 2 + RUNOFF + 330;
  return { beach, sea: beach + 170 };
}

/** Place occupée au sol par chaque modèle à l'échelle 1, en rayon. */
export const RADIUS: Record<PropKind, number> = {
  palm: 34, tree: 38, oak: 36, fir: 30, bush: 18, rock: 18, house: 75, parasol: 20, boat: 40,
  warehouse: 150, container: 48, tank: 62, pallet: 18, tires: 16,
  cactus: 16, butte: 120, tent: 42, camel: 26, tower: 105, block: 125,
};

const themes: Record<string, Theme> = { littoral: 'coast', 'zone-industrielle': 'industry', provence: 'provence', montagne: 'mountain', desert: 'desert', metropole: 'city', foret: 'forest' };
export const themeOf = (track: Track): Theme => themes[track.id] ?? 'coast';

/** Nombre d'éléments pour 10 000 unités de piste. */
const COUNTS: Record<Theme, [PropKind, number][]> = {
  coast: [['house', 8], ['boat', 9], ['parasol', 26], ['palm', 40], ['tree', 110], ['oak', 45], ['rock', 40], ['bush', 100]],
  provence: [['house', 5], ['tree', 165], ['oak', 75], ['rock', 35], ['bush', 130]],
  mountain: [['house', 5], ['rock', 80], ['fir', 230], ['oak', 25], ['bush', 50]],
  industry: [['warehouse', 11], ['tank', 11], ['container', 55], ['oak', 75], ['pallet', 35], ['bush', 45]],
  desert: [['butte', 9], ['tent', 7], ['camel', 9], ['palm', 60], ['cactus', 60], ['rock', 110], ['bush', 35]],
  city: [['tower', 30], ['block', 34], ['oak', 50], ['palm', 45], ['bush', 60]],
  forest: [['house', 5], ['oak', 330], ['fir', 90], ['rock', 45], ['bush', 110]],
};
/** Distance à la piste au-delà de laquelle le décor ne se verrait presque plus. */
const REACH = 1250;

/** Hasard reproductible : le décor est le même à chaque course. */
export function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** La bonne bande de terrain : bateaux en mer, parasols sur la plage, le reste sur la terre. */
function fitsGround(kind: PropKind, y: number, track: Track): boolean {
  const shore = shoreOf(track);
  if (!shore) return true;
  if (kind === 'boat') return y > shore.sea + 60;
  if (kind === 'parasol') return y > shore.beach + 25 && y < shore.sea - 25;
  return y < shore.beach - 60 - RADIUS[kind];
}

export function placeProps(track: Track): Prop[] {
  const area = boundsOf(track, REACH);
  const shore = shoreOf(track);
  const random = seededRandom(track.id.length * 7919);
  const props = tireStacks(track);
  const zones: Zone[] = [...Object.values(placeVenue(track)).flat(), ...placeFields(track)];
  for (const [kind, density] of COUNTS[themeOf(track)]) {
    const count = Math.round((density * trackLength(track)) / 10000);
    let placed = 0;
    for (let attempt = 0; attempt < count * 30 && placed < count; attempt++) {
      const scale = 0.85 + random() * 0.35;
      const radius = RADIUS[kind] * scale;
      // Les parasols et les bateaux visent directement leur bande, sinon presque aucun n'y tomberait.
      const top = shore && (kind === 'boat' || kind === 'parasol') ? shore.beach : area.top;
      const p = { x: area.left + random() * (area.right - area.left), y: top + random() * (area.bottom - top) };
      const straight = kind === 'warehouse' || kind === 'container' || kind === 'house' || kind === 'tower' || kind === 'block';
      const angle = straight ? Math.floor(random() * 4) * (Math.PI / 2) : random() * Math.PI * 2;
      const variant = Math.floor(random() * 4);
      if (!fitsGround(kind, p.y, track)) continue;
      const { distance } = nearestOnTrack(track, p);
      if (distance < track.roadWidth / 2 + RUNOFF + 25 + radius || (distance > REACH && kind !== 'boat')) continue;
      if (outsideEdge(track, p) < 25 + radius) continue;
      if (zones.some((zone) => inZone(zone, p, radius + 8))) continue;
      if (props.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < radius + RADIUS[o.kind] * o.scale)) continue;
      props.push({ ...p, kind, angle, scale, variant });
      placed++;
    }
  }
  return props;
}

/** Terrain rectangulaire réservé. L'avant (+z du modèle) regarde la piste. */
export interface Zone extends Point {
  /** Angle du grand côté, le long de la piste. */
  angle: number;
  length: number;
  depth: number;
}

export interface Venue {
  stands: Zone[];
  paddock: Zone[];
  parking: Zone[];
}

/** Longueur d'un élément de tribune. Une tribune en compte un ou deux. */
export const STAND_MODULE = 230;
const STAND_DEPTH = 150;
const MAX_STANDS = 9;
/** Une tribune ou un paddock ne se pose pas sur une pente plus forte, en hauteur d'un bout à l'autre. */
const MAX_STEP = 42;
/** Des glissières au premier rang. */
const RAIL_GAP = 16;

/** Profondeur du paddock, garages compris. */
const PADDOCK_DEPTH = 330;

export function inZone(zone: Zone, p: Point, margin = 0): boolean {
  const [dx, dy] = [p.x - zone.x, p.y - zone.y];
  const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
  return Math.abs(dx * cos + dy * sin) < zone.length / 2 + margin && Math.abs(dy * cos - dx * sin) < zone.depth / 2 + margin;
}

/** Distance d'un point au bord du terrain, 0 à l'intérieur. */
export function outsideZone(zone: Zone, p: Point): number {
  const [dx, dy] = [p.x - zone.x, p.y - zone.y];
  const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
  return Math.hypot(Math.max(0, Math.abs(dx * cos + dy * sin) - zone.length / 2), Math.max(0, Math.abs(dy * cos - dx * sin) - zone.depth / 2));
}

/** Points répartis sur tout le terrain, bords compris. */
export function zonePoints(zone: Zone): Point[] {
  const [columns, rows] = [Math.ceil(zone.length / 40), Math.ceil(zone.depth / 40)];
  const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
  return Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) => {
    const u = ((i % (columns + 1)) / columns - 0.5) * zone.length;
    const v = (Math.floor(i / (columns + 1)) / rows - 0.5) * zone.depth;
    return { x: zone.x + u * cos - v * sin, y: zone.y + u * sin + v * cos };
  });
}

const venues = new WeakMap<Track, Venue>();

/** Tribunes, paddock et parking. Aucun ne déborde sur la piste, les dégagements ou un autre terrain. */
export function placeVenue(track: Track): Venue {
  const known = venues.get(track);
  if (known) return known;
  const length = trackLength(track);
  const shore = shoreOf(track);
  const taken: Zone[] = [];

  /** Réserve un terrain au bord du sol roulable, à `gap` des glissières. */
  const reserve = (along: number, side: number, size: { length: number; depth: number }, gap = RAIL_GAP): Zone | null => {
    const s = shapeAt(track, along);
    const p = beside(s, side * (edgeAt(track, along, side) + gap + size.depth / 2));
    const zone = { ...p, ...size, angle: side < 0 ? s.heading : s.heading + Math.PI };
    const points = zonePoints(zone);
    const free = points.every((q) =>
      outsideEdge(track, q) > Math.min(gap, RAIL_GAP) - 6 && !(shore && q.y > shore.beach - 60) && !taken.some((other) => inZone(other, q, 20)));
    if (!free || taken.some((other) => zonePoints(other).some((q) => inZone(zone, q, 20)))) return null;
    const heights = points.map((q) => naturalHeight(track, q));
    if (Math.max(...heights) - Math.min(...heights) > MAX_STEP) return null;
    taken.push(zone);
    return zone;
  };
  /** Premier emplacement libre, en s'éloignant peu à peu de la ligne de départ. */
  const nearStart = (size: { length: number; depth: number }, gap?: number): Zone[] => {
    for (let d = 0; d < length / 2; d += 40) {
      for (const along of [d, -d]) for (const side of [1, -1]) {
        const zone = reserve(along, side, size, gap);
        if (zone) return [zone];
      }
    }
    return [];
  };

  // Les garages donnent sur la voie des stands. En face, de l'autre côté de la piste, la grande tribune.
  const { side, half } = pitsOf(track);
  const pits = reserve(0, side, { length: half * 2 + 60, depth: PADDOCK_DEPTH }, 8);
  const main = reserve(0, -side, { length: STAND_MODULE * 2, depth: STAND_DEPTH });
  const stands = main ? [main] : [];
  const paddock = pits ? [pits] : [];
  const parking = nearStart({ length: 420, depth: 190 }, RAIL_GAP + STAND_DEPTH + 30);

  // Les autres tribunes vont là où il se passe quelque chose : à l'extérieur des virages les plus serrés.
  const spots = Array.from({ length: Math.floor(length / 60) }, (_, i) => {
    const bends = [-180, -120, -60, 0, 60, 120, 180].map((d) => shapeAt(track, i * 60 + d).bend);
    return { along: i * 60, bend: bends.reduce((sum, b) => sum + b, 0) };
  }).sort((a, b) => Math.abs(b.bend) - Math.abs(a.bend));
  for (const { along, bend } of spots) {
    if (stands.length === MAX_STANDS) break;
    const p = shapeAt(track, along);
    if (stands.some((z) => Math.hypot(z.x - p.x, z.y - p.y) < 900)) continue;
    const side = -Math.sign(bend) || 1;
    const zone = [2, 1].reduce<Zone | null>((found, n) => found ?? reserve(along, side, { length: STAND_MODULE * n, depth: STAND_DEPTH }), null);
    if (zone) stands.push(zone);
  }

  const venue = { stands, paddock, parking };
  venues.set(track, venue);
  return venue;
}

/** Terrain cultivé, ou village. */
export interface Field extends Zone {
  kind: 'lavender' | 'vine' | 'wheat' | 'village';
}

/** Champs et villages de chaque paysage : genre, nombre, longueur, profondeur, et distance au circuit. */
const FIELDS: Record<Theme, [Field['kind'], count: number, length: number, depth: number, near: number, far: number][]> = {
  coast: [['village', 1, 760, 520, 700, 1900], ['vine', 5, 420, 270, 40, 420]],
  provence: [['village', 1, 760, 520, 600, 1900], ['lavender', 8, 460, 290, 30, 380], ['vine', 3, 420, 270, 40, 500], ['wheat', 3, 380, 240, 40, 500]],
  mountain: [['village', 1, 760, 520, 500, 1900]],
  industry: [],
  desert: [['village', 1, 760, 520, 500, 1900]],
  city: [],
  forest: [['village', 1, 760, 520, 500, 1900], ['wheat', 3, 380, 240, 40, 500]],
};

const fieldsOf = new WeakMap<Track, Field[]>();

/** Champs et villages posés autour du circuit, sans toucher la piste, les tribunes ni la plage. */
export function placeFields(track: Track): Field[] {
  const known = fieldsOf.get(track);
  if (known) return known;
  const random = seededRandom(track.id.length * 6151);
  const shore = shoreOf(track);
  const venue = Object.values(placeVenue(track)).flat();
  const fields: Field[] = [];
  for (const [kind, count, length, depth, near, far] of FIELDS[themeOf(track)]) {
    for (let attempt = 0, placed = 0; attempt < 900 && placed < count; attempt++) {
      const s = shapeAt(track, random() * trackLength(track));
      const side = random() < 0.5 ? -1 : 1;
      const p = beside(s, side * (track.roadWidth / 2 + RUNOFF + depth / 2 + near + random() * (far - near)));
      const zone: Field = { kind, x: p.x, y: p.y, angle: s.heading, length, depth };
      const points = zonePoints(zone);
      if (points.some((q) => (shore && q.y > shore.beach - 120) || outsideEdge(track, q) < near * 0.6 || venue.some((other) => inZone(other, q, 60)) || fields.some((other) => inZone(other, q, 40)))) continue;
      const heights = points.map((q) => naturalHeight(track, q));
      if (Math.max(...heights) - Math.min(...heights) > (kind === 'village' ? 110 : 90)) continue;
      fields.push(zone);
      placed++;
    }
  }
  fieldsOf.set(track, fields);
  return fields;
}

/** Un spectateur debout derrière les glissières. */
export interface Fan extends Point {
  angle: number;
}

/** Petits groupes de spectateurs debout à l'extérieur des virages. */
export function placeFans(track: Track): Fan[] {
  const random = seededRandom(track.id.length * 104729);
  const zones = Object.values(placeVenue(track)).flat();
  const props = placeProps(track);
  const shore = shoreOf(track);
  const fans: Fan[] = [];
  for (let along = 0; along < trackLength(track); along += 55) {
    const s = shapeAt(track, along);
    if (Math.abs(s.bend) < 0.06 || random() < 0.3) continue;
    const count = 2 + Math.floor(random() * 5);
    for (let i = 0; i < count; i++) {
      const offset = track.roadWidth / 2 + RUNOFF + 18 + random() * 26;
      const p = beside(shapeAt(track, along + i * 9 + random() * 5), -Math.sign(s.bend) * offset);
      if (outsideEdge(track, p) < 12) continue;
      if (shore && p.y > shore.beach - 60) continue;
      if (zones.some((zone) => inZone(zone, p, 6))) continue;
      if (props.some((o) => o.kind !== 'bush' && Math.hypot(o.x - p.x, o.y - p.y) < RADIUS[o.kind] * o.scale * 0.7)) continue;
      fans.push({ ...p, angle: (s.bend > 0 ? s.heading : s.heading + Math.PI) + (random() - 0.5) * 0.6 });
    }
  }
  return fans;
}

export function placeCurbs(track: Track): Curb[] {
  const curbs: Curb[] = [];
  const steps = Math.floor(trackLength(track) / CURB_LENGTH);
  for (let i = 0; i < steps; i++) {
    const s = shapeAt(track, i * CURB_LENGTH);
    if (Math.abs(s.bend) < 0.08) continue;
    for (const side of [-1, 1]) {
      curbs.push({ ...beside(s, (side * track.roadWidth) / 2), angle: s.heading, red: i % 2 === 0 });
    }
  }
  return curbs;
}

/** Piles de pneus à l'extérieur des virages les plus serrés. */
function tireStacks(track: Track): Prop[] {
  const stacks: Prop[] = [];
  for (let along = 0; along < trackLength(track); along += 40) {
    const s = shapeAt(track, along);
    if (Math.abs(s.bend) < 0.2) continue;
    const p = beside(s, -Math.sign(s.bend) * (track.roadWidth / 2 + RUNOFF - 4));
    if (nearestOnTrack(track, p).distance < track.roadWidth / 2 + RUNOFF - 12 || outsideEdge(track, p) < -12) continue;
    stacks.push({ ...p, kind: 'tires', angle: 0, scale: 1, variant: stacks.length % 2 });
  }
  return stacks;
}
