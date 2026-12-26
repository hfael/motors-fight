import { beside, nearestOnTrack, RUNOFF, shapeAt, trackLength } from './track';
import type { Point, Track } from './types';

/**
 * Voie des stands, le long de la ligne droite du départ. Comme sur un vrai circuit : elle se détache de la piste
 * en douceur, longe un muret, passe devant les garages, puis rejoint la piste après la ligne.
 * Les écarts se mesurent depuis la ligne centrale de la piste, du côté des stands.
 */
export interface Pits {
  /** Côté de la piste : -1 à gauche, 1 à droite, dans le sens de la course. */
  side: -1 | 1;
  /** Demi-longueur du bâtiment, centré sur la ligne de départ. */
  half: number;
  /** Longueur de l'entrée, et de la sortie. */
  taper: number;
}

const PITS: Record<string, Pits> = {
  littoral: { side: -1, half: 380, taper: 800 },
  'zone-industrielle': { side: 1, half: 380, taper: 800 },
  provence: { side: -1, half: 380, taper: 800 },
  montagne: { side: -1, half: 304, taper: 620 },
  desert: { side: -1, half: 380, taper: 800 },
  metropole: { side: -1, half: 304, taper: 560 },
  foret: { side: -1, half: 380, taper: 800 },
};
export const pitsOf = (track: Track): Pits => PITS[track.id] ?? PITS.littoral;

/** Largeur de la voie, environ 12 mètres, et bande entre la piste et la voie, avec le muret. */
export const PIT_WIDTH = 150;
const PIT_GAP = 55;
/** Largeur de la voie à l'endroit où elle quitte la piste. */
const MOUTH = 110;
/** La voie reste parallèle à la piste un peu au-delà du bâtiment. */
const MARGIN = 50;
/** Demi-épaisseur du muret, et place gardée entre une barrière et le centre d'une voiture. */
export const WALL = 5;
const CLEARANCE = 14;

/** Position le long du tour, comptée depuis la ligne de départ : négative avant, positive après. */
export function fromStart(track: Track, along: number): number {
  const length = trackLength(track);
  const d = ((along % length) + length) % length;
  return d > length / 2 ? d - length : d;
}

/** Bords de la voie des stands à cet endroit du tour, ou null s'il n'y en a pas. */
export function pitLane(track: Track, along: number): { inner: number; outer: number } | null {
  const { half, taper } = pitsOf(track);
  const t = 1 - (Math.abs(fromStart(track, along)) - half - MARGIN) / taper;
  if (t <= 0) return null;
  const k = t >= 1 ? 1 : t * t * (3 - 2 * t);
  const road = track.roadWidth / 2;
  return { inner: road - MOUTH + (MOUTH + PIT_GAP) * k, outer: road + (PIT_GAP + PIT_WIDTH) * k };
}

/** Écart du muret, là où la voie est assez loin de la piste pour en avoir un. */
export function pitWall(track: Track, along: number): number | null {
  const lane = pitLane(track, along);
  return lane && lane.inner > track.roadWidth / 2 + 36 ? lane.inner - WALL - 2 : null;
}

/** Bord du sol roulable d'un côté de la piste : le dégagement, ou la voie des stands si elle va plus loin. */
export function edgeAt(track: Track, along: number, side: number): number {
  const runoff = track.roadWidth / 2 + RUNOFF;
  const lane = side === pitsOf(track).side ? pitLane(track, along) : null;
  return Math.max(runoff, lane?.outer ?? 0);
}

/** Place d'un point par rapport à la piste : avancement en unités, côté, écart à la ligne centrale. */
export function locateOnTrack(track: Track, p: Point): { along: number; side: -1 | 1; distance: number } {
  const { distance, progress } = nearestOnTrack(track, p);
  const along = progress * trackLength(track);
  const s = shapeAt(track, along);
  const right = beside(s, 1);
  return { along, distance, side: (p.x - s.x) * (right.x - s.x) + (p.y - s.y) * (right.y - s.y) < 0 ? -1 : 1 };
}

/** Distance d'un point au bord du sol roulable. Négative à l'intérieur. */
export function outsideEdge(track: Track, p: Point): number {
  const { along, side, distance } = locateOnTrack(track, p);
  return distance - edgeAt(track, along, side);
}

/** Écart permis le plus proche pour une voiture : entre les barrières, et d'un côté ou de l'autre du muret. */
export function allowedOffset(track: Track, along: number, side: -1 | 1, distance: number): number {
  const offset = Math.min(distance, edgeAt(track, along, side) - CLEARANCE);
  const wall = side === pitsOf(track).side ? pitWall(track, along) : null;
  const room = WALL + CLEARANCE;
  if (wall === null || Math.abs(offset - wall) >= room) return offset;
  return offset < wall ? wall - room : wall + room;
}
