import { allowedOffset, locateOnTrack } from './pits';
import { pointAlong } from './track';
import type { CarState, Track } from './types';

/**
 * Retient une voiture entre les barrières : glissières, muret des stands et garages.
 * Rend la voiture inchangée si elle est à l'intérieur.
 */
export function keepInside(track: Track, car: CarState): { car: CarState; impact: number } {
  if (!Number.isFinite(car.x + car.y)) return { car, impact: 0 };
  const { along, side, distance } = locateOnTrack(track, car);
  const allowed = allowedOffset(track, along, side, distance);
  if (allowed === distance) return { car, impact: 0 };
  const center = pointAlong(track, along);
  const [ox, oy] = [(car.x - center.x) / distance, (car.y - center.y) / distance];
  // Direction de la barrière touchée, vue de la voiture.
  const into = Math.sign(distance - allowed);
  const toward = Math.max(0, (car.vx * ox + car.vy * oy) * into);
  return {
    // La voiture glisse le long de la barrière : seule la vitesse qui va contre elle est perdue, avec un petit rebond.
    car: {
      ...car,
      x: center.x + ox * allowed,
      y: center.y + oy * allowed,
      vx: car.vx - ox * into * toward * 1.3,
      vy: car.vy - oy * into * toward * 1.3,
    },
    impact: toward,
  };
}
