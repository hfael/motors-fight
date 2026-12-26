import { cornering } from './physics';
import { boxAt, PIT_SPEED } from './pitStop';
import { fromStart, pitLane, pitsOf } from './pits';
import { beside, nearestOnTrack, pointAlong, shapeAt, trackLength } from './track';
import type { CarState, CarStats, DriveInput, Point, Track } from './types';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function angleTo(car: CarState, p: Point): number {
  const d = Math.atan2(p.y - car.y, p.x - car.x) - car.heading;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

const SPACING = 40;

/** Vitesse à ne pas dépasser maintenant pour pouvoir freiner avant chaque virage qui arrive. */
function safeSpeed(track: Track, along: number, speed: number, stats: CarStats): number {
  const reach = speed ** 2 / (2 * stats.braking * 0.6) + 120;
  let limit = stats.maxSpeed;
  for (let d = 0; d <= reach; d += SPACING) {
    const [a, b, c] = [-60, 0, 60].map((o) => pointAlong(track, along + d + o));
    const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    const curvature = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / 60;
    const corner = (cornering(stats) * 0.8) / Math.max(curvature, 1e-6);
    limit = Math.min(limit, Math.sqrt(corner + 2 * stats.braking * 0.6 * d));
  }
  return limit;
}

/** Conduite de l'ordinateur : vise un point devant la voiture et freine avant les virages. */
export function aiInput(track: Track, car: CarState, stats: CarStats, skill: number): DriveInput {
  const along = nearestOnTrack(track, car).progress * trackLength(track);
  const speed = Math.hypot(car.vx, car.vy);
  const steer = clamp(angleTo(car, pointAlong(track, along + 70 + speed * 0.35)) * 4 - (car.turn ?? 0) * 0.3, -1, 1);
  const target = safeSpeed(track, along, speed, stats) * (0.8 + 0.2 * clamp(skill, 0, 1));
  return {
    throttle: speed < target ? 1 : 0,
    brake: speed > target * 1.05 ? 1 : 0,
    steer,
  };
}

/** Distance avant et après la ligne de départ où l'on suit la voie des stands. */
export const pitReach = (track: Track): number => pitsOf(track).half + pitsOf(track).taper;

/** Passage aux stands de l'ordinateur : entre dans la voie, s'arrête à `boxFrom` si l'arrêt reste à faire, puis ressort. */
export function pitInput(track: Track, car: CarState, stats: CarStats, boxFrom: number, done: boolean): DriveInput {
  const along = nearestOnTrack(track, car).progress * trackLength(track);
  const from = fromStart(track, along);
  const speed = Math.hypot(car.vx, car.vy);
  const { side, half } = pitsOf(track);
  const box = boxAt(track, boxFrom);
  const offsetAt = (d: number): number => {
    const lane = pitLane(track, d);
    const cruise = Math.max((lane?.inner ?? -Infinity) + 38, track.roadWidth / 2 - 55);
    if (!lane || done) return cruise;
    // Glisse vers l'emplacement sur les 150 dernières unités.
    const k = clamp(1 - (box.from - d - 20) / 150, 0, 1);
    return cruise + (lane.outer - 46 - cruise) * k * k * (3 - 2 * k);
  };
  const ahead = from + 45 + speed * 0.25;
  const aim = !done && ahead > box.from + 30 ? box.from + 30 : ahead;
  const steer = clamp(angleTo(car, beside(shapeAt(track, aim), side * offsetAt(aim))) * 4 - (car.turn ?? 0) * 0.3, -1, 1);
  const slowTo = (v: number, distance: number) => Math.sqrt(v ** 2 + 2 * stats.braking * 0.6 * Math.max(0, distance));
  let target = Math.min(safeSpeed(track, along, speed, stats) * 0.9, 320);
  if (from < half + 50) target = Math.min(target, slowTo(PIT_SPEED, -half - 50 - from));
  if (!done) target = Math.min(target, slowTo(0, box.from - from - 4));
  return { throttle: speed < target * 0.97 ? 1 : 0, brake: speed > target * 1.03 || (!done && from >= box.from - 6 && speed > 1) ? 1 : 0, steer };
}
