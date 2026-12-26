import type { CarState, CarStats, DriveInput } from './types';

/** Rotation maximale à basse vitesse, en radians par seconde. */
const TURN_RATE = 2;
/** La voiture met un temps à pivoter, et un peu moins à se redresser. */
const TURN_IN = 4.5;
const TURN_OUT = 8;
/** Part de l'accélération perdue à vitesse maximale. */
const TOP_END_LOSS = 0.85;
const DRAG = 0.35;
const REVERSE_RATIO = 0.3;
const OFFROAD_SPEED_RATIO = 0.4;
const OFFROAD_DRAG = 6;
/** Effet des pentes, plus fort que le réel pour qu'on le sente au volant. */
const GRAVITY = 400;
/** Part de vitesse maximale gagnée ou perdue pour une pente de 100 %. */
const SLOPE_TOP_SPEED = 0.8;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Accélération latérale que les pneus supportent. Elle limite la vitesse dans les virages. */
export const cornering = (stats: CarStats): number => stats.grip * 800;

/**
 * Avance une voiture de dt secondes. Ne modifie pas l'état reçu.
 * `slope` : pente dans le sens de la voiture, 0,1 pour une montée de 10 %, négative en descente.
 */
export function stepCar(car: CarState, stats: CarStats, input: DriveInput, onRoad: boolean, dt: number, slope = 0): CarState {
  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  let forward = car.vx * cos + car.vy * sin;
  let side = -car.vx * sin + car.vy * cos;

  const pull = 1 - TOP_END_LOSS * clamp(forward / stats.maxSpeed, 0, 1) ** 2;
  forward += input.throttle * stats.acceleration * pull * dt;
  if (input.brake > 0) {
    // Le frein arrête la voiture, puis enclenche une marche arrière lente.
    const force = forward > 0 ? stats.braking : stats.acceleration * 0.6;
    forward -= input.brake * force * dt;
  }
  // À l'arrêt, la voiture reste en place au lieu de glisser dans la pente.
  forward -= GRAVITY * slope * clamp(Math.abs(forward) / 60, 0, 1) * dt;
  if (input.throttle === 0 && input.brake === 0) forward *= Math.exp(-DRAG * dt);

  const top = stats.maxSpeed * (1 - SLOPE_TOP_SPEED * clamp(slope, -0.15, 0.15));
  const limit = onRoad ? top : top * OFFROAD_SPEED_RATIO;
  if (forward > limit) {
    // On ralentit peu à peu au lieu de buter d'un coup, hors piste ou en bas d'une descente.
    forward = onRoad ? Math.max(limit, forward - 120 * dt) : limit + (forward - limit) * Math.exp(-OFFROAD_DRAG * dt);
  }
  forward = Math.max(forward, -stats.maxSpeed * REVERSE_RATIO);

  side *= Math.exp(-stats.grip * (onRoad ? 8 : 4) * dt);

  const vx = forward * cos - side * sin;
  const vy = forward * sin + side * cos;
  // Plus on va vite, moins on peut tourner : les pneus ne tiennent qu'une certaine force.
  const hold = cornering(stats) * (onRoad ? 1 : 0.5);
  const rate = Math.min(TURN_RATE, hold / Math.max(1, Math.abs(forward))) * clamp(forward / 140, -1, 1);
  const wanted = clamp(input.steer, -1, 1) * rate;
  const before = car.turn ?? 0;
  const response = Math.abs(wanted) > Math.abs(before) ? TURN_IN : TURN_OUT;
  const turn = before + (wanted - before) * (1 - Math.exp(-response * dt));
  return {
    x: car.x + vx * dt,
    y: car.y + vy * dt,
    heading: car.heading + turn * dt,
    vx,
    vy,
    turn,
  };
}
