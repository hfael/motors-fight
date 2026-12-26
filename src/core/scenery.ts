import { nearestOnTrack, pointAlong, RUNOFF, trackLength } from './track';
import type { Point, Track } from './types';

export type Theme = 'coast' | 'industry' | 'provence' | 'mountain';
export type PropKind =
  | 'palm' | 'tree' | 'fir' | 'bush' | 'rock' | 'house' | 'parasol' | 'boat'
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
  palm: 34, tree: 38, fir: 30, bush: 18, rock: 18, house: 75, parasol: 20, boat: 40,
  warehouse: 150, container: 48, tank: 62, pallet: 18, tires: 16,
};

const themes: Record<string, Theme> = { littoral: 'coast', 'zone-industrielle': 'industry', provence: 'provence', montagne: 'mountain' };
export const themeOf = (track: Track): Theme => themes[track.id] ?? 'coast';

const COUNTS: Record<Theme, [PropKind, number][]> = {
  coast: [['house', 14], ['boat', 12], ['parasol', 34], ['palm', 50], ['tree', 170], ['rock', 50], ['bush', 130]],
  provence: [['house', 8], ['tree', 260], ['rock', 40], ['bush', 170]],
  mountain: [['house', 9], ['rock', 130], ['fir', 300], ['bush', 60]],
  industry: [['warehouse', 15], ['tank', 16], ['container', 75], ['tree', 70], ['pallet', 50], ['bush', 60]],
};

/** Hasard reproductible : le décor est le même à chaque course. */
function seededRandom(seed: number): () => number {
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
  const stand = grandstandSpot(track);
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
      if (Math.hypot(p.x - stand.x, p.y - stand.y) < STAND_LENGTH / 2 + 60 + radius) continue;
      if (props.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < radius + RADIUS[o.kind] * o.scale)) continue;
      props.push({ ...p, kind, angle, scale, variant });
      placed++;
    }
  }
  return props;
}

export const STAND_LENGTH = 460;

/** Tribune à l'extérieur de la ligne de départ. L'angle est celui de la route. */
export function grandstandSpot(track: Track): Point & { angle: number } {
  const s = shapeAt(track, 0);
  return { ...beside(s, -(track.roadWidth / 2 + RUNOFF + 90)), angle: s.heading };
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
