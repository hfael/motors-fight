import { describe, expect, it } from 'vitest';
import { keepInside } from './barriers';
import { edgeAt, pitLane, pitsOf, pitWall } from './pits';
import { placeProps, placeVenue, zonePoints } from './scenery';
import { beside, nearestOnTrack, shapeAt, TRACKS } from './track';
import type { CarState } from './types';

describe.each(TRACKS)('voie des stands de $name', (track) => {
  const { side, half, taper } = pitsOf(track);
  const end = half + taper;
  const road = track.roadWidth / 2;
  const at = (along: number, offset: number, speed = 0): CarState => {
    const s = shapeAt(track, along);
    const out = side * speed;
    return { ...beside(s, side * offset), heading: s.heading, vx: -Math.sin(s.heading) * out, vy: Math.cos(s.heading) * out };
  };
  const offsetOf = (car: CarState) => nearestOnTrack(track, car).distance;

  it('se parcourt sans toucher une barrière, de la piste à la piste', () => {
    for (let d = -end; d <= end; d += 10) {
      const lane = pitLane(track, d)!;
      const car = at(d, (lane.inner + lane.outer) / 2);
      expect(keepInside(track, car)).toEqual({ car, impact: 0 });
    }
    // Elle commence et finit sur la route.
    for (const d of [-end, end]) expect(pitLane(track, d)!.outer).toBeLessThan(road + 5);
  });

  it('se détache en douceur, sans angle brusque', () => {
    for (let d = -end; d < end; d += 10) {
      expect(Math.abs(pitLane(track, d + 10)!.outer - pitLane(track, d)!.outer) / 10).toBeLessThan(0.55);
    }
  });

  it('a un muret infranchissable des deux côtés', () => {
    const wall = pitWall(track, 0)!;
    const fromTrack = keepInside(track, at(0, wall - 3, 300));
    expect(offsetOf(fromTrack.car)).toBeLessThan(wall);
    expect(fromTrack.impact).toBeGreaterThan(200);
    const fromPits = keepInside(track, at(0, wall + 3, -300));
    expect(offsetOf(fromPits.car)).toBeGreaterThan(wall);
    expect(fromPits.impact).toBeGreaterThan(200);
  });

  it('retient la voiture devant les garages', () => {
    const { outer } = pitLane(track, 0)!;
    const { car, impact } = keepInside(track, at(0, outer + 5, 200));
    expect(offsetOf(car)).toBeLessThan(outer);
    expect(impact).toBeGreaterThan(100);
  });

  it('reste loin des autres portions du circuit, et rien ne pousse dessus', () => {
    for (let d = -end; d <= end; d += 20) {
      const edge = edgeAt(track, d, side) + 4;
      expect(offsetOf(at(d, edge))).toBeGreaterThan(edge - 6);
    }
    const solid = [...placeProps(track).filter((p) => p.kind !== 'tires'), ...Object.values(placeVenue(track)).flat().flatMap(zonePoints)];
    const inLane: CarState[] = [];
    for (let d = -end; d <= end; d += 20) {
      const lane = pitLane(track, d)!;
      for (const k of [0, 0.5, 1]) inLane.push(at(d, lane.inner + (lane.outer - lane.inner) * k));
    }
    for (const p of solid) for (const q of inLane) if (Math.abs(p.x - q.x) < 5 && Math.abs(p.y - q.y) < 5) expect.fail('objet sur la voie');
  });
});
