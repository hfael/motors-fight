import { cornering } from './physics';
import { nearestOnTrack, pointAlong, trackLength } from './track';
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
    const corner = (cornering(stats) * 0.85) / Math.max(curvature, 1e-6);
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
