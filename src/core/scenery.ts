import { nearestOnTrack, pointAlong, RUNOFF, trackLength } from './track';
import type { Point, Track } from './types';

export type Theme = 'coast' | 'industry' | 'provence' | 'mountain';
export type PropKind =
  | 'palm' | 'tree' | 'oak' | 'fir' | 'bush' | 'rock' | 'house' | 'parasol' | 'boat'
  | 'warehouse' | 'container' | 'tank' | 'pallet' | 'tires';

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

/** Au sud de cette ligne : la plage, puis la mer. */
export const BEACH_Y = 2790;
export const SEA_Y = 2960;

/** Zone décorée : le monde et ce que la caméra peut montrer autour. */
const AREA = { left: -500, right: 4500, top: -500, bottom: 3700 };
export const CURB_LENGTH = 26;

/** Place occupée au sol par chaque modèle à l'échelle 1, en rayon. */
export const RADIUS: Record<PropKind, number> = {
  palm: 34, tree: 38, oak: 36, fir: 30, bush: 18, rock: 18, house: 75, parasol: 20, boat: 40,
  warehouse: 150, container: 48, tank: 62, pallet: 18, tires: 16,
};

const themes: Record<string, Theme> = { littoral: 'coast', 'zone-industrielle': 'industry', provence: 'provence', montagne: 'mountain' };
export const themeOf = (track: Track): Theme => themes[track.id] ?? 'coast';

const COUNTS: Record<Theme, [PropKind, number][]> = {
  coast: [['house', 14], ['boat', 12], ['parasol', 34], ['palm', 50], ['tree', 130], ['oak', 50], ['rock', 50], ['bush', 130]],
  provence: [['house', 8], ['tree', 190], ['oak', 90], ['rock', 40], ['bush', 170]],
  mountain: [['house', 9], ['rock', 130], ['fir', 300], ['oak', 30], ['bush', 60]],
  industry: [['warehouse', 15], ['tank', 16], ['container', 75], ['oak', 90], ['pallet', 50], ['bush', 60]],
};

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
function fitsGround(kind: PropKind, y: number, theme: Theme): boolean {
  if (theme !== 'coast') return true;
  if (kind === 'boat') return y > SEA_Y + 60;
  if (kind === 'parasol') return y > BEACH_Y + 25 && y < SEA_Y - 25;
  return y < BEACH_Y - RADIUS[kind];
}

export function placeProps(track: Track): Prop[] {
  const theme = themeOf(track);
  const random = seededRandom(track.id.length * 7919);
  const props = tireStacks(track);
  const zones = Object.values(placeVenue(track)).flat();
  for (const [kind, count] of COUNTS[theme]) {
    let placed = 0;
    for (let attempt = 0; attempt < count * 30 && placed < count; attempt++) {
      const scale = 0.85 + random() * 0.35;
      const radius = RADIUS[kind] * scale;
      // Les parasols et les bateaux visent directement leur bande, sinon presque aucun n'y tomberait.
      const top = theme === 'coast' && (kind === 'boat' || kind === 'parasol') ? BEACH_Y : AREA.top;
      const p = { x: AREA.left + random() * (AREA.right - AREA.left), y: top + random() * (AREA.bottom - top) };
      const straight = kind === 'warehouse' || kind === 'container' || kind === 'house';
      const angle = straight ? Math.floor(random() * 4) * (Math.PI / 2) : random() * Math.PI * 2;
      const variant = Math.floor(random() * 4);
      if (!fitsGround(kind, p.y, theme)) continue;
      if (nearestOnTrack(track, p).distance < track.roadWidth / 2 + RUNOFF + 25 + radius) continue;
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
const MAX_STANDS = 7;
/** Des glissières au premier rang. */
const RAIL_GAP = 16;

export function inZone(zone: Zone, p: Point, margin = 0): boolean {
  const [dx, dy] = [p.x - zone.x, p.y - zone.y];
  const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
  return Math.abs(dx * cos + dy * sin) < zone.length / 2 + margin && Math.abs(dy * cos - dx * sin) < zone.depth / 2 + margin;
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
  const clear = track.roadWidth / 2 + RUNOFF + RAIL_GAP - 6;
  const coast = themeOf(track) === 'coast';
  const taken: Zone[] = [];

  /** Réserve un terrain au bord de la piste, à `gap` des glissières. */
  const reserve = (along: number, side: number, size: { length: number; depth: number }, gap = RAIL_GAP): Zone | null => {
    const s = shapeAt(track, along);
    const p = beside(s, side * (track.roadWidth / 2 + RUNOFF + gap + size.depth / 2));
    const zone = { ...p, ...size, angle: side < 0 ? s.heading : s.heading + Math.PI };
    const free = zonePoints(zone).every((q) =>
      nearestOnTrack(track, q).distance > clear && !(coast && q.y > BEACH_Y) && !taken.some((other) => inZone(other, q, 20)));
    if (!free || taken.some((other) => zonePoints(other).some((q) => inZone(zone, q, 20)))) return null;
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

  const main = reserve(0, -1, { length: STAND_MODULE * 2, depth: STAND_DEPTH }) ?? reserve(0, 1, { length: STAND_MODULE * 2, depth: STAND_DEPTH });
  const stands = main ? [main] : [];
  const paddock = nearStart({ length: 520, depth: 260 });
  const parking = nearStart({ length: 420, depth: 190 }, RAIL_GAP + STAND_DEPTH + 30);

  // Les autres tribunes vont là où il se passe quelque chose : à l'extérieur des virages les plus serrés.
  const spots = Array.from({ length: Math.floor(length / 60) }, (_, i) => {
    const bends = [-180, -120, -60, 0, 60, 120, 180].map((d) => shapeAt(track, i * 60 + d).bend);
    return { along: i * 60, bend: bends.reduce((sum, b) => sum + b, 0) };
  }).sort((a, b) => Math.abs(b.bend) - Math.abs(a.bend));
  for (const { along, bend } of spots) {
    if (stands.length === MAX_STANDS) break;
    const p = shapeAt(track, along);
    if (stands.some((z) => Math.hypot(z.x - p.x, z.y - p.y) < 650)) continue;
    const side = -Math.sign(bend) || 1;
    const zone = [2, 1].reduce<Zone | null>((found, n) => found ?? reserve(along, side, { length: STAND_MODULE * n, depth: STAND_DEPTH }), null);
    if (zone) stands.push(zone);
  }

  const venue = { stands, paddock, parking };
  venues.set(track, venue);
  return venue;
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
  const fans: Fan[] = [];
  for (let along = 0; along < trackLength(track); along += 55) {
    const s = shapeAt(track, along);
    if (Math.abs(s.bend) < 0.06 || random() < 0.3) continue;
    const count = 2 + Math.floor(random() * 5);
    for (let i = 0; i < count; i++) {
      const offset = track.roadWidth / 2 + RUNOFF + 18 + random() * 26;
      const p = beside(shapeAt(track, along + i * 9 + random() * 5), -Math.sign(s.bend) * offset);
      if (nearestOnTrack(track, p).distance < track.roadWidth / 2 + RUNOFF + 12) continue;
      if (themeOf(track) === 'coast' && p.y > BEACH_Y) continue;
      if (zones.some((zone) => inZone(zone, p, 6))) continue;
      if (props.some((o) => o.kind !== 'bush' && Math.hypot(o.x - p.x, o.y - p.y) < RADIUS[o.kind] * o.scale * 0.7)) continue;
      fans.push({ ...p, angle: (s.bend > 0 ? s.heading : s.heading + Math.PI) + (random() - 0.5) * 0.6 });
    }
  }
  return fans;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Sens de la route à une distance du départ, et virage à cet endroit (positif = à droite). */
export function shapeAt(track: Track, along: number): Point & { heading: number; bend: number } {
  const p = pointAlong(track, along);
  const before = pointAlong(track, along - 60);
  const after = pointAlong(track, along + 60);
  return {
    ...p,
    heading: Math.atan2(after.y - before.y, after.x - before.x),
    bend: wrap(Math.atan2(after.y - p.y, after.x - p.x) - Math.atan2(p.y - before.y, p.x - before.x)),
  };
}

export function beside(s: Point & { heading: number }, offset: number): Point {
  return { x: s.x - Math.sin(s.heading) * offset, y: s.y + Math.cos(s.heading) * offset };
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
    if (nearestOnTrack(track, p).distance < track.roadWidth / 2 + RUNOFF - 12) continue;
    stacks.push({ ...p, kind: 'tires', angle: 0, scale: 1, variant: stacks.length % 2 });
  }
  return stacks;
}
