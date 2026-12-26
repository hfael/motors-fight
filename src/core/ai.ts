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

/** Place d'une voiture : avancement en unités, écart à la ligne centrale (positif à droite) et vitesse. */
export interface Place {
  along: number;
  offset: number;
  speed: number;
}

/** Trajectoire choisie : écart à la ligne centrale, et vitesse à ne pas dépasser. */
export interface Line {
  lane: number;
  limit: number;
}

/** Largeur prise par une voiture, avec sa marge. */
const CAR_WIDTH = 46;

/** Dans le trafic : garde sa ligne, déboîte pour doubler si la place est libre, sinon suit sans pousser. */
export function chooseLine(track: Track, me: Place, others: Place[], home: number): Line {
  const length = trackLength(track);
  const edge = track.roadWidth / 2 - 24;
  const near = others.map((o) => {
    const gap = (((o.along - me.along) % length) + length) % length;
    return { ...o, gap: gap > length / 2 ? gap - length : gap };
  });
  const reach = 90 + me.speed * 0.4;
  const inWay = (lane: number) => near.filter((o) => o.gap > 0 && o.gap < reach && Math.abs(o.offset - lane) < CAR_WIDTH && o.speed < me.speed + 25);
  const beside = (lane: number) => near.some((o) => Math.abs(o.gap) < 62 && Math.abs(o.offset - lane) < CAR_WIDTH && Math.abs(o.offset - me.offset) >= CAR_WIDTH * 0.6);
  const free = (lane: number) => Math.abs(lane) <= edge && !beside(lane) && inWay(lane).length === 0;
  if (free(home)) return { lane: home, limit: Infinity };
  const lanes = near.filter((o) => Math.abs(o.gap) < reach).flatMap((o) => [o.offset - CAR_WIDTH - 4, o.offset + CAR_WIDTH + 4]).filter(free);
  if (lanes.length > 0) return { lane: lanes.reduce((a, b) => (Math.abs(b - me.offset) < Math.abs(a - me.offset) ? b : a)), limit: Infinity };
  const lane = clamp(me.offset, -edge, edge);
  const ahead = inWay(lane).sort((a, b) => a.gap - b.gap)[0];
  return { lane, limit: ahead && ahead.gap < 110 ? Math.max(60, ahead.speed + (ahead.gap - 72) * 1.5) : Infinity };
}

/** Conduite de l'ordinateur : vise un point devant la voiture et freine avant les virages. */
export function aiInput(track: Track, car: CarState, stats: CarStats, skill: number, { lane, limit }: Line = { lane: 0, limit: Infinity }): DriveInput {
  const along = nearestOnTrack(track, car).progress * trackLength(track);
  const speed = Math.hypot(car.vx, car.vy);
  const steer = clamp(angleTo(car, beside(shapeAt(track, along + 70 + speed * 0.35), lane)) * 4 - (car.turn ?? 0) * 0.3, -1, 1);
  const target = Math.min(limit, safeSpeed(track, along, speed, stats) * (0.8 + 0.2 * clamp(skill, 0, 1)));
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
