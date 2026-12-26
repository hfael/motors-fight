import { describe, expect, it } from 'vitest';
import { aiInput, pitInput, pitReach } from './ai';
import { keepInside } from './barriers';
import { computeStats, DEFAULT_SETUP } from './car';
import { stepCar } from './physics';
import { boxAt, limitPitSpeed, newPitStop, PENALTY_MS, PIT_SPEED, pitZone, servePit, SERVICE_MS, serviceProgress } from './pitStop';
import { fromStart, pitLane, pitsOf } from './pits';
import { slopeAt } from './terrain';
import { beside, nearestOnTrack, pointAlong, shapeAt, trackLength, TRACKS } from './track';
import type { CarState } from './types';

describe.each(TRACKS)('arrêt aux stands de $name', (track) => {
  it('range les emplacements devant les garages', () => {
    for (let d = -pitsOf(track).half; d <= pitsOf(track).half; d += 30) {
      const box = boxAt(track, d);
      expect(pitZone(track, box).zone).toBe('box');
      expect(Math.abs(box.from - d)).toBeLessThan(80);
    }
    expect(pitZone(track, pointAlong(track, 0)).zone).toBeNull();
  });

  it.each([0, 3])('l’ordinateur s’arrête, repart, et perd moins que la pénalité, améliorations %i', (level) => {
    const stats = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: level, tires: level, brakes: level } });
    const end = pitReach(track);
    const run = (pit: boolean) => {
      const start = -end - 1500;
      const s = shapeAt(track, start);
      let car: CarState = { x: s.x, y: s.y, heading: s.heading, vx: 0, vy: 0 };
      let stop = newPitStop();
      let hits = 0;
      let entry = 0;
      for (let i = 1; i < 60 * 90; i++) {
        const now = (i * 1000) / 60;
        const near = nearestOnTrack(track, car);
        const from = fromStart(track, near.progress * trackLength(track));
        if (from > end + 600) return { ms: now, stop, hits, entry };
        const inside = pit && from > -end - 250 && from < end;
        const { zone } = pitZone(track, car);
        const input = inside ? pitInput(track, car, stats, 38, stop.done) : aiInput(track, car, stats, 0.8);
        const onRoad = zone !== null || near.distance <= track.roadWidth / 2;
        car = stepCar(car, stats, input, onRoad, 1 / 60, slopeAt(track, car));
        if (zone === 'limited' || zone === 'box') {
          entry = Math.max(entry, Math.hypot(car.vx, car.vy));
          car = limitPitSpeed(car, 1 / 60);
        }
        const kept = keepInside(track, car);
        if (kept.impact > 20) hits++;
        car = kept.car;
        if (pit) ({ stop, car } = servePit(track, stop, car, now, 1 / 60));
      }
      return { ms: Infinity, stop, hits, entry };
    };
    const [stopped, straight] = [run(true), run(false)];
    expect(stopped.stop.done).toBe(true);
    expect(stopped.hits).toBe(0);
    expect(stopped.entry).toBeLessThan(PIT_SPEED * 1.25);
    expect(stopped.ms - straight.ms).toBeGreaterThan(SERVICE_MS);
    expect(stopped.ms - straight.ms).toBeLessThan(PENALTY_MS - 5000);
  });

  it('ne sert une voiture qu’une fois, et seulement à l’arrêt', () => {
    const box = boxAt(track, 0);
    const moving = { ...box, vx: 80, vy: 0 };
    expect(servePit(track, newPitStop(), moving, 0, 1 / 60).stop.startMs).toBeNull();
    const parked = { ...box, vx: 0, vy: 0 };
    const begun = servePit(track, newPitStop(), parked, 1000, 1 / 60).stop;
    expect(serviceProgress(begun, 1000 + SERVICE_MS / 2)).toBeCloseTo(0.5);
    const { stop } = servePit(track, begun, parked, 1000 + SERVICE_MS, 1 / 60);
    expect(stop).toEqual({ done: true, startMs: null });
    expect(servePit(track, stop, parked, 9000, 1 / 60).stop).toBe(stop);
    // Sur la voie rapide, le long du muret, personne ne s'occupe de la voiture.
    const lane = pitLane(track, 0)!;
    const fast = beside(shapeAt(track, 0), pitsOf(track).side * (lane.inner + 30));
    expect(servePit(track, newPitStop(), { ...fast, heading: 0, vx: 0, vy: 0 }, 0, 1 / 60).stop.startMs).toBeNull();
  });
});
