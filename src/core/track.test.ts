import { describe, expect, it } from 'vitest';
import { aiInput } from './ai';
import { computeStats, DEFAULT_SETUP } from './car';
import { stepCar } from './physics';
import { advance, startProgress } from './race';
import { keepInside, nearestOnTrack, pointAlong, RUNOFF, trackLength, TRACKS } from './track';
import type { CarState, Track } from './types';

/** Fait rouler l'ordinateur seul. Rend le temps de course et la part du temps hors piste. */
function simulate(track: Track, level: number, skill: number): { ms: number | null; offRoad: number } {
  const stats = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: level, tires: level, brakes: level } });
  const [a, b] = track.centerline;
  let car: CarState = { ...a, heading: Math.atan2(b.y - a.y, b.x - a.x), vx: 0, vy: 0 };
  let progress = startProgress(0);
  let off = 0;
  const maxSteps = 60 * 180;
  for (let i = 1; i <= maxSteps; i++) {
    const onRoad = nearestOnTrack(track, car).distance <= track.roadWidth / 2;
    if (!onRoad) off++;
    car = stepCar(car, stats, aiInput(track, car, stats, skill), onRoad, 1 / 60);
    progress = advance(progress, nearestOnTrack(track, car).progress, (i * 1000) / 60, track.laps);
    if (progress.finishMs !== null) return { ms: progress.finishMs, offRoad: off / i };
  }
  return { ms: null, offRoad: off / maxSteps };
}

describe.each(TRACKS)('circuit $name', (track) => {
  it('reste dans le monde', () => {
    const margin = track.roadWidth / 2;
    for (const p of track.centerline) {
      expect(p.x).toBeGreaterThan(margin);
      expect(p.x).toBeLessThan(4000 - margin);
      expect(p.y).toBeGreaterThan(margin);
      expect(p.y).toBeLessThan(3000 - margin);
    }
  });

  it('ne se croise pas et ne se touche pas', () => {
    const length = trackLength(track);
    for (let a = 0; a < length; a += 40) {
      for (let b = a + track.roadWidth * 2.5; b < length && b - a < length - track.roadWidth * 2.5; b += 40) {
        const p = pointAlong(track, a);
        const q = pointAlong(track, b);
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(track.roadWidth + 20);
      }
    }
  });

  it('retrouve l’avancement d’un point de la piste', () => {
    for (const share of [0, 0.25, 0.6, 0.95]) {
      const found = nearestOnTrack(track, pointAlong(track, share * trackLength(track)));
      expect(found.progress).toBeCloseTo(share, 3);
      expect(found.distance).toBeCloseTo(0, 3);
    }
  });

  it('retient les voitures dans les glissières', () => {
    const p = track.centerline[0];
    const inside: CarState = { ...p, heading: 0, vx: 10, vy: 0 };
    expect(keepInside(track, inside)).toEqual({ car: inside, impact: 0 });
    const { car, impact } = keepInside(track, { x: p.x, y: 2990, heading: 0, vx: 0, vy: 300 });
    expect(nearestOnTrack(track, car).distance).toBeLessThan(track.roadWidth / 2 + RUNOFF);
    expect(impact).toBeGreaterThan(0);
    expect(car.vy).toBeLessThan(300);
  });

  it.each([0, 3])('l’ordinateur finit la course sur la piste, améliorations %i', (level) => {
    const slow = simulate(track, level, 0.6);
    const fast = simulate(track, level, 0.9);
    expect(slow.ms).not.toBeNull();
    expect(fast.ms!).toBeLessThan(slow.ms!);
    expect(fast.offRoad).toBeLessThan(0.02);
  });
});
