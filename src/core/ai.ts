import { nearestOnTrack, pointAlong, trackLength } from './track';
import type { CarState, CarStats, DriveInput, Point, Track } from './types';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function angleTo(car: CarState, p: Point): number {
  const d = Math.atan2(p.y - car.y, p.x - car.x) - car.heading;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

/** Conduite de l'ordinateur : vise un point devant la voiture et ralentit avant les virages. */
export function aiInput(track: Track, car: CarState, stats: CarStats, skill: number): DriveInput {
  const along = nearestOnTrack(track, car).progress * trackLength(track);
  const speed = Math.hypot(car.vx, car.vy);
  const steer = clamp(angleTo(car, pointAlong(track, along + 90 + speed * 0.25)) * 3, -1, 1);

  // Plus le virage qui arrive est fermé, plus la vitesse visée baisse.
  const bend = Math.abs(angleTo(car, pointAlong(track, along + 120 + speed * 0.6)));
  const pace = 0.8 + 0.2 * clamp(skill, 0, 1);
  const target = stats.maxSpeed * pace * clamp(1.15 - bend * 0.7, 0.35, 1);

  return {
    throttle: speed < target ? 1 : 0,
    brake: speed > target * 1.15 ? 1 : 0,
    steer,
  };
}
