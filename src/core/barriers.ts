import { inZone, placeVenue, type Zone } from './scenery';
import { nearestOnTrack, pointAlong, RUNOFF, trackLength } from './track';
import type { CarState, Point, Track } from './types';

/** Point du terrain le plus proche de p. */
function nearestInZone(zone: Zone, p: Point): Point {
  const [dx, dy] = [p.x - zone.x, p.y - zone.y];
  const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
  const u = Math.max(-zone.length / 2, Math.min(zone.length / 2, dx * cos + dy * sin));
  const v = Math.max(-zone.depth / 2, Math.min(zone.depth / 2, dy * cos - dx * sin));
  return { x: zone.x + u * cos - v * sin, y: zone.y + u * sin + v * cos };
}

/**
 * Retient une voiture dans les glissières : sur la piste et ses dégagements, ou dans la voie du paddock.
 * Rend la voiture inchangée si elle est à l'intérieur.
 */
export function keepInside(track: Track, car: CarState): { car: CarState; impact: number } {
  const { distance, progress } = nearestOnTrack(track, car);
  const limit = track.roadWidth / 2 + RUNOFF - 14;
  const { lanes } = placeVenue(track);
  if (distance <= limit || lanes.some((lane) => inZone(lane, car))) return { car, impact: 0 };

  // Le point permis le plus proche : au bord de la piste, ou au bord de la voie du paddock.
  const center = pointAlong(track, progress * trackLength(track));
  const candidates = [
    { x: center.x + ((car.x - center.x) / distance) * limit, y: center.y + ((car.y - center.y) / distance) * limit },
    ...lanes.map((lane) => nearestInZone(lane, car)),
  ];
  const away = (p: Point) => Math.hypot(car.x - p.x, car.y - p.y);
  const spot = candidates.reduce((best, p) => (away(p) < away(best) ? p : best));
  const gap = away(spot);
  if (gap < 1e-6) return { car: { ...car, ...spot }, impact: 0 };
  const nx = (car.x - spot.x) / gap;
  const ny = (car.y - spot.y) / gap;
  const outward = Math.max(0, car.vx * nx + car.vy * ny);
  return {
    // La voiture glisse le long de la glissière : seule la vitesse vers l'extérieur est perdue, avec un petit rebond.
    car: { ...car, ...spot, vx: car.vx - nx * outward * 1.3, vy: car.vy - ny * outward * 1.3 },
    impact: outward,
  };
}
