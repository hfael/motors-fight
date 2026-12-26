import { describe, expect, it } from 'vitest';
import { aiInput, chooseLine } from './ai';
import { keepInside } from './barriers';
import { computeStats, DEFAULT_SETUP } from './car';
import { stepCar } from './physics';
import { advance, startProgress } from './race';
import { slopeAt } from './terrain';
import { beside, nearestOnTrack, pointAlong, RUNOFF, shapeAt, trackLength, TRACKS } from './track';
import type { CarState, Track } from './types';

/** Fait rouler l'ordinateur seul. Rend le temps de course et la part du temps hors piste. */
function simulate(track: Track, level: number, skill: number): { ms: number | null; offRoad: number } {
  const stats = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: level, tires: level, brakes: level } });
  const [a, b] = track.centerline;
  let car: CarState = { ...a, heading: Math.atan2(b.y - a.y, b.x - a.x), vx: 0, vy: 0 };
  let progress = startProgress(0);
  let off = 0;
  const maxSteps = 60 * 600;
  for (let i = 1; i <= maxSteps; i++) {
    const onRoad = nearestOnTrack(track, car).distance <= track.roadWidth / 2;
    if (!onRoad) off++;
    car = stepCar(car, stats, aiInput(track, car, stats, skill), onRoad, 1 / 60, slopeAt(track, car));
    progress = advance(progress, nearestOnTrack(track, car).progress, (i * 1000) / 60, track.laps);
    if (progress.finishMs !== null) return { ms: progress.finishMs, offRoad: off / i };
  }
  return { ms: null, offRoad: off / maxSteps };
}

describe.each(TRACKS)('circuit $name', (track) => {
  it('est un long tracé, avec du relief', () => {
    expect(trackLength(track)).toBeGreaterThan(18_000);
    const heights = track.relief.map(([, h]) => h);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(60);
    expect(track.relief[0][0]).toBe(0);
  });

  it('ne se croise pas et ne se touche pas', () => {
    const length = trackLength(track);
    const points = Array.from({ length: Math.floor(length / 60) }, (_, i) => pointAlong(track, i * 60));
    // Au-delà d'un virage serré, deux portions sont séparées par leurs deux dégagements.
    const apart = 1000;
    let closest = Infinity;
    for (let a = 0; a < points.length; a++) {
      for (let b = a + Math.ceil(apart / 60); b < points.length && (b - a) * 60 < length - apart; b++) {
        closest = Math.min(closest, Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y));
      }
    }
    expect(closest).toBeGreaterThan(track.roadWidth + RUNOFF * 2);
  });

  it('retrouve l’avancement d’un point de la piste', () => {
    for (const share of [0, 0.25, 0.6, 0.95]) {
      const found = nearestOnTrack(track, pointAlong(track, share * trackLength(track)));
      expect(found.progress).toBeCloseTo(share, 3);
      expect(found.distance).toBeCloseTo(0, 3);
    }
  });

  it('retient les voitures dans les glissières', () => {
    // Loin du paddock, un peu au-delà de la glissière de droite, là où aucune autre portion du circuit n'est plus proche.
    const out = track.roadWidth / 2 + RUNOFF + 40;
    const { heading, ...p } = Array.from({ length: 100 }, (_, i) => shapeAt(track, trackLength(track) / 4 + i * 60))
      .find((s) => nearestOnTrack(track, beside(s, out)).distance > out - 1)!;
    const [nx, ny] = [-Math.sin(heading), Math.cos(heading)];
    const inside: CarState = { x: p.x, y: p.y, heading: 0, vx: 10, vy: 0 };
    expect(keepInside(track, inside)).toEqual({ car: inside, impact: 0 });
    const { car, impact } = keepInside(track, { x: p.x + nx * out, y: p.y + ny * out, heading: 0, vx: nx * 300, vy: ny * 300 });
    expect(nearestOnTrack(track, car).distance).toBeLessThan(track.roadWidth / 2 + RUNOFF);
    expect(impact).toBeGreaterThan(0);
    expect(car.vx * nx + car.vy * ny).toBeLessThan(300);
  });

  it.each([0, 3])('l’ordinateur finit la course sur la piste, améliorations %i', (level) => {
    const slow = simulate(track, level, 0.6);
    const fast = simulate(track, level, 0.9);
    expect(slow.ms).not.toBeNull();
    expect(fast.ms!).toBeLessThan(slow.ms!);
    expect(fast.offRoad).toBeLessThan(0.02);
  });
});

describe('chooseLine', () => {
  const track = TRACKS[0];
  const me = { along: 500, offset: 0, speed: 400 };

  it('garde sa ligne quand la piste est libre', () => {
    expect(chooseLine(track, me, [], 14)).toEqual({ lane: 14, limit: Infinity });
    expect(chooseLine(track, me, [{ along: 420, offset: 0, speed: 400 }], 0).limit).toBe(Infinity);
  });

  it('déboîte derrière une voiture plus lente, même de part et d’autre de la ligne de départ', () => {
    for (const along of [500, trackLength(track) - 30]) {
      const { lane, limit } = chooseLine(track, { ...me, along }, [{ along: along + 100, offset: 0, speed: 250 }], 0);
      expect(Math.abs(lane)).toBeGreaterThanOrEqual(46);
      expect(Math.abs(lane)).toBeLessThan(track.roadWidth / 2);
      expect(limit).toBe(Infinity);
    }
  });

  it('ralentit si toute la largeur est prise', () => {
    const wall = [-60, 0, 60].map((offset) => ({ along: 580, offset, speed: 250 }));
    expect(chooseLine(track, me, wall, 0).limit).toBeLessThan(300);
  });
});
