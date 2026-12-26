import { fromStart, locateOnTrack, pitLane, pitsOf } from './pits';
import { beside, shapeAt } from './track';
import type { CarState, Track } from './types';

/** Arrêt obligatoire : une fois par course, au tour choisi par le pilote. */
export const SERVICE_MS = 4000;
/** Temps ajouté à l'arrivée si l'arrêt n'a pas été fait. Plus long que l'arrêt lui-même. */
export const PENALTY_MS = 30_000;
/** 60 km/h, en unités par seconde. */
export const PIT_SPEED = 133;

/** Un emplacement par garage, comme dans venue.ts, au milieu du cadre jaune. */
const BAY = 76;
const BOX_FROM_GARAGE = 46;
/** Les lignes jaunes de limitation sont un peu avant et après le bâtiment. */
const LIMIT_MARGIN = 50;
/** Vitesse sous laquelle les mécaniciens prennent la voiture. */
const STOPPED = 25;

export interface PitStop {
  done: boolean;
  /** Début du changement de pneus, null en dehors. */
  startMs: number | null;
}
export const newPitStop = (): PitStop => ({ done: false, startMs: null });

/** Avancement du changement de pneus, de 0 à 1. */
export function serviceProgress(stop: PitStop, nowMs: number): number {
  if (stop.done) return 1;
  return stop.startMs === null ? 0 : Math.min(1, Math.max(0, (nowMs - stop.startMs) / SERVICE_MS));
}

/** Où se trouve la voiture : hors des stands, dans la voie, ou sur un emplacement devant les garages. */
export function pitZone(track: Track, p: { x: number; y: number }): { zone: 'lane' | 'limited' | 'box' | null; from: number } {
  const { along, side, distance } = locateOnTrack(track, p);
  const from = fromStart(track, along);
  const lane = side === pitsOf(track).side ? pitLane(track, along) : null;
  if (!lane || distance < lane.inner || distance > lane.outer) return { zone: null, from };
  const { half } = pitsOf(track);
  if (Math.abs(from) > half + LIMIT_MARGIN) return { zone: 'lane', from };
  const box = Math.abs(from) <= half && distance >= lane.outer - BOX_FROM_GARAGE * 1.9;
  return { zone: box ? 'box' : 'limited', from };
}

/** Emplacement le plus proche de cette distance à la ligne de départ. */
export function boxAt(track: Track, from: number): { x: number; y: number; heading: number; from: number } {
  const { side, half } = pitsOf(track);
  const last = Math.floor((half * 2 + 20) / BAY / 2);
  const i = Math.min(last - 1, Math.max(-last, Math.floor(from / BAY)));
  const at = (i + 0.5) * BAY;
  const s = shapeAt(track, at);
  return { ...beside(s, side * (pitLane(track, at)!.outer - BOX_FROM_GARAGE)), heading: s.heading, from: at };
}

/** Limiteur de vitesse des stands : freine fort au-dessus de 60 km/h. */
export function limitPitSpeed(car: CarState, dt: number): CarState {
  const speed = Math.hypot(car.vx, car.vy);
  if (speed <= PIT_SPEED) return car;
  const k = Math.max(PIT_SPEED, speed - 700 * dt) / speed;
  return { ...car, vx: car.vx * k, vy: car.vy * k };
}

/** Prend en charge une voiture arrêtée devant un garage, la tient pendant le changement de pneus, puis la libère. */
export function servePit(track: Track, stop: PitStop, car: CarState, nowMs: number, dt: number): { stop: PitStop; car: CarState } {
  if (stop.done) return { stop, car };
  if (stop.startMs === null) {
    if (Math.hypot(car.vx, car.vy) > STOPPED || pitZone(track, car).zone !== 'box') return { stop, car };
    return { stop: { done: false, startMs: nowMs }, car };
  }
  if (nowMs - stop.startMs >= SERVICE_MS) return { stop: { done: true, startMs: null }, car };
  // La voiture se range droit dans son cadre, en douceur.
  const box = boxAt(track, pitZone(track, car).from);
  const k = 1 - Math.exp(-6 * dt);
  const turn = Math.atan2(Math.sin(box.heading - car.heading), Math.cos(box.heading - car.heading));
  return { stop, car: { x: car.x + (box.x - car.x) * k, y: car.y + (box.y - car.y) * k, heading: car.heading + turn * k, vx: 0, vy: 0, turn: 0 } };
}
