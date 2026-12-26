import type { CarState, Point, Track } from './types';

const POINTS_PER_SECTION = 12;

/** Relie les points de passage par une courbe fermée et lisse (Catmull-Rom). */
function smoothLoop(points: [number, number][]): Point[] {
  const at = (i: number) => points[(i + points.length) % points.length];
  return points.flatMap((_, i) => {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return Array.from({ length: POINTS_PER_SECTION }, (_, step) => {
      const t = step / POINTS_PER_SECTION;
      const mix = (k: 0 | 1) =>
        0.5 *
        (2 * b[k] +
          (c[k] - a[k]) * t +
          (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t ** 2 +
          (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      return { x: mix(0), y: mix(1) };
    });
  });
}

export const TRACKS: Track[] = [
  {
    id: 'littoral',
    name: 'Littoral',
    laps: 3,
    roadWidth: 220,
    centerline: smoothLoop([
      [1900, 500], [2600, 480], [3250, 620], [3550, 1150], [3350, 1700],
      [2750, 1850], [2350, 2250], [1700, 2450], [950, 2300], [550, 1750],
      [600, 1050], [1100, 580],
    ]),
  },
  {
    id: 'zone-industrielle',
    name: 'Zone industrielle',
    laps: 3,
    roadWidth: 190,
    centerline: smoothLoop([
      [1500, 2600], [900, 2580], [430, 2250], [450, 1650], [950, 1400],
      [1050, 950], [700, 600], [1100, 320], [1800, 400], [2050, 900],
      [2000, 1500], [2400, 1800], [2750, 1450], [2700, 800], [3100, 420],
      [3550, 750], [3600, 1500], [3450, 2250], [2900, 2580], [2200, 2620],
    ]),
  },
  {
    id: 'provence',
    name: 'Provence',
    laps: 3,
    roadWidth: 200,
    centerline: smoothLoop([
      [1500, 2600], [2200, 2570], [3000, 2600], [3550, 2350], [3600, 1800],
      [3150, 1500], [2600, 1650], [2100, 1450], [2250, 1000], [2900, 900],
      [3450, 600], [3000, 320], [2100, 380], [1300, 350], [600, 500],
      [420, 1100], [900, 1400], [1000, 1850], [450, 2150], [700, 2550],
    ]),
  },
  {
    id: 'montagne',
    name: 'Montagne',
    laps: 3,
    roadWidth: 170,
    centerline: smoothLoop([
      [1100, 2640], [1900, 2560], [2130, 2150], [1500, 1960], [930, 1800],
      [950, 1370], [1600, 1300], [2350, 1400], [2700, 1800], [2750, 2350],
      [3250, 2600], [3650, 2200], [3500, 1600], [3150, 1200], [3500, 750],
      [3300, 350], [2600, 400], [2100, 800], [1500, 700], [900, 380],
      [400, 700], [380, 1500], [330, 2250], [560, 2600],
    ]),
  },
];

interface Measured {
  /** Distance depuis le départ jusqu'à chaque point. */
  starts: number[];
  length: number;
}

const measures = new WeakMap<Track, Measured>();

function measure(track: Track): Measured {
  let m = measures.get(track);
  if (!m) {
    const starts: number[] = [];
    let length = 0;
    track.centerline.forEach((p, i, line) => {
      const next = line[(i + 1) % line.length];
      starts.push(length);
      length += Math.hypot(next.x - p.x, next.y - p.y);
    });
    m = { starts, length };
    measures.set(track, m);
  }
  return m;
}

export function trackLength(track: Track): number {
  return measure(track).length;
}

/** Distance à la ligne centrale, et avancement de 0 à 1 dans le tour. */
export function nearestOnTrack(track: Track, p: Point): { distance: number; progress: number } {
  const line = track.centerline;
  const { starts, length } = measure(track);
  let distance = Infinity;
  let along = 0;
  for (let i = 0; i < line.length; i++) {
    const a = line[i];
    const b = line[(i + 1) % line.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const size = dx * dx + dy * dy;
    const t = size === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / size));
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (d < distance) {
      distance = d;
      along = starts[i] + t * Math.sqrt(size);
    }
  }
  return { distance, progress: (along / length) % 1 };
}

/** Largeur de la zone de dégagement, entre la route et les glissières. */
export const RUNOFF = 130;

/** Retient une voiture dans les glissières. Rend la voiture inchangée si elle est à l'intérieur. */
export function keepInside(track: Track, car: CarState): { car: CarState; impact: number } {
  const { distance, progress } = nearestOnTrack(track, car);
  const limit = track.roadWidth / 2 + RUNOFF - 14;
  if (distance <= limit) return { car, impact: 0 };
  const center = pointAlong(track, progress * trackLength(track));
  const nx = (car.x - center.x) / distance;
  const ny = (car.y - center.y) / distance;
  const outward = Math.max(0, car.vx * nx + car.vy * ny);
  return {
    // La voiture glisse le long de la glissière : seule la vitesse vers l'extérieur est perdue, avec un petit rebond.
    car: {
      ...car,
      x: center.x + nx * limit,
      y: center.y + ny * limit,
      vx: car.vx - nx * outward * 1.3,
      vy: car.vy - ny * outward * 1.3,
    },
    impact: outward,
  };
}

/** Point de la ligne centrale à une distance donnée du départ. */
export function pointAlong(track: Track, along: number): Point {
  const line = track.centerline;
  const { starts, length } = measure(track);
  const d = ((along % length) + length) % length;
  let i = starts.length - 1;
  while (starts[i] > d) i--;
  const a = line[i];
  const b = line[(i + 1) % line.length];
  const size = Math.hypot(b.x - a.x, b.y - a.y);
  const t = size === 0 ? 0 : (d - starts[i]) / size;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
