import type { CarState, CarStats, DriveInput } from './types';

const TURN_RATE = 2.8;
const DRAG = 0.35;
const REVERSE_RATIO = 0.3;
const OFFROAD_SPEED_RATIO = 0.4;
const OFFROAD_DRAG = 6;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Avance une voiture de dt secondes. Ne modifie pas l'état reçu. */
export function stepCar(car: CarState, stats: CarStats, input: DriveInput, onRoad: boolean, dt: number): CarState {
  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  let forward = car.vx * cos + car.vy * sin;
  let side = -car.vx * sin + car.vy * cos;

  forward += input.throttle * stats.acceleration * dt;
  if (input.brake > 0) {
    // Le frein arrête la voiture, puis enclenche une marche arrière lente.
    const force = forward > 0 ? stats.braking : stats.acceleration * 0.6;
    forward -= input.brake * force * dt;
  }
  if (input.throttle === 0 && input.brake === 0) forward *= Math.exp(-DRAG * dt);

  const limit = onRoad ? stats.maxSpeed : stats.maxSpeed * OFFROAD_SPEED_RATIO;
  if (forward > limit) {
    // Hors piste, on ralentit progressivement au lieu de buter d'un coup.
    forward = onRoad ? limit : limit + (forward - limit) * Math.exp(-OFFROAD_DRAG * dt);
  }
  forward = Math.max(forward, -stats.maxSpeed * REVERSE_RATIO);

  side *= Math.exp(-stats.grip * (onRoad ? 8 : 4) * dt);

  const vx = forward * cos - side * sin;
  const vy = forward * sin + side * cos;
  const turnRatio = clamp(forward / 140, -1, 1);
  return {
    x: car.x + vx * dt,
    y: car.y + vy * dt,
    heading: car.heading + clamp(input.steer, -1, 1) * TURN_RATE * turnRatio * dt,
    vx,
    vy,
  };
}
