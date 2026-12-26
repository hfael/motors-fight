import { nearestOnTrack, pointAlong, trackLength } from './track';
import type { Point, Track } from './types';

/** Zone couverte par le décor autour du circuit. */
export interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function boundsOf(track: Track, margin = 0): Area {
  const xs = track.centerline.map((p) => p.x);
  const ys = track.centerline.map((p) => p.y);
  return { left: Math.min(...xs) - margin, right: Math.max(...xs) + margin, top: Math.min(...ys) - margin, bottom: Math.max(...ys) + margin };
}

/** De 0 à 1 en douceur, quand v passe de `from` à `to`. */
export function smoothstep(v: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Hauteur voulue de la route à cet avancement, en passant doucement d'une valeur à la suivante. */
function profile(track: Track, progress: number): number {
  const { relief } = track;
  let i = relief.length - 1;
  while (relief[i][0] > progress) i--;
  const [from, a] = relief[i];
  const [to, b] = relief[i + 1] ?? [1, relief[0][1]];
  return a + (b - a) * smoothstep(progress, from, to);
}

interface Sample extends Point {
  height: number;
}

const samples = new WeakMap<Track, Sample[]>();

function samplesOf(track: Track): Sample[] {
  let list = samples.get(track);
  if (!list) {
    const count = Math.round(trackLength(track) / 150);
    list = Array.from({ length: count }, (_, i) => ({ ...pointAlong(track, (i / count) * trackLength(track)), height: profile(track, i / count) }));
    samples.set(track, list);
  }
  return list;
}

/** Distance sur laquelle deux portions voisines mélangent leurs hauteurs. */
const SOFTNESS = 170;
/** Hauteur des ondulations loin de la piste. */
const WAVES: Record<string, number> = { montagne: 85, desert: 70, foret: 75, metropole: 8 };

/**
 * Relief naturel, avant d'aplanir les tribunes et le paddock. C'est une seule surface lisse :
 * deux portions de piste voisines ne forment donc jamais une marche. Loin de la piste, le terrain ondule davantage.
 */
export function naturalHeight(track: Track, p: Point): number {
  let sum = 0;
  let total = 0;
  for (const s of samplesOf(track)) {
    const weight = 1 / ((s.x - p.x) ** 2 + (s.y - p.y) ** 2 + SOFTNESS ** 2) ** 2;
    sum += weight * s.height;
    total += weight;
  }
  const wild = smoothstep(nearestOnTrack(track, p).distance, 350, 1500);
  const waves = Math.sin(p.x / 310) * Math.cos(p.y / 370) + 0.6 * Math.sin(p.x / 170 + p.y / 210);
  return sum / total + wild * waves * (WAVES[track.id] ?? 38);
}
