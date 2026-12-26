import { describe, expect, it } from 'vitest';
import { computeStats, DEFAULT_SETUP } from './car';
import { stepCar } from './physics';
import { advance, formatTime, lapMessage, ranking, startProgress } from './race';
import type { CarState, DriveInput } from './types';

const stats = computeStats(DEFAULT_SETUP);
const still: CarState = { x: 0, y: 0, heading: 0, vx: 0, vy: 0 };
const speed = (c: CarState) => Math.hypot(c.vx, c.vy);

function drive(car: CarState, input: DriveInput, seconds: number, onRoad = true, slope = 0): CarState {
  for (let t = 0; t < seconds * 60; t++) car = stepCar(car, stats, input, onRoad, 1 / 60, slope);
  return car;
}

describe('stepCar', () => {
  it('atteint sa vitesse maximale sans la dépasser', () => {
    expect(speed(drive(still, { throttle: 1, brake: 0, steer: 0 }, 5))).toBeCloseTo(stats.maxSpeed);
  });
  it('ne tourne pas à l’arrêt et tourne à droite en roulant', () => {
    expect(drive(still, { throttle: 0, brake: 0, steer: 1 }, 1).heading).toBe(0);
    expect(drive(still, { throttle: 1, brake: 0, steer: 1 }, 1).heading).toBeGreaterThan(0);
  });
  it('tourne progressivement, et moins vite à grande vitesse', () => {
    const right = { throttle: 1, brake: 0, steer: 1 };
    const turnAfter = (car: CarState, seconds: number) => drive(car, right, seconds).heading;
    const slow = { ...still, vx: 150 };
    const fast = { ...still, vx: stats.maxSpeed };
    expect(turnAfter(fast, 0.1)).toBeLessThan(0.06);
    expect(turnAfter(fast, 0.5)).toBeLessThan(Math.PI / 6);
    expect(turnAfter(slow, 0.5)).toBeGreaterThan(turnAfter(fast, 0.5));
  });
  it('met plusieurs secondes à atteindre sa vitesse maximale', () => {
    expect(speed(drive(still, { throttle: 1, brake: 0, steer: 0 }, 3))).toBeLessThan(stats.maxSpeed);
  });
  it('ralentit hors piste', () => {
    const fast = drive(still, { throttle: 1, brake: 0, steer: 0 }, 5);
    expect(speed(drive(fast, { throttle: 1, brake: 0, steer: 0 }, 3, false))).toBeLessThan(stats.maxSpeed * 0.6);
  });
  it('freine jusqu’à l’arrêt puis recule', () => {
    const fast = drive(still, { throttle: 1, brake: 0, steer: 0 }, 3);
    expect(drive(fast, { throttle: 0, brake: 1, steer: 0 }, 3).vx).toBeLessThan(0);
  });
  it('ralentit en montée et prend de la vitesse en descente', () => {
    const full = { throttle: 1, brake: 0, steer: 0 };
    const [up, flat, down] = [0.1, 0, -0.1].map((slope) => speed(drive(still, full, 8, true, slope)));
    expect(up).toBeLessThan(flat * 0.96);
    expect(down).toBeGreaterThan(flat * 1.04);
    expect(speed(drive({ ...still, vx: down }, full, 2))).toBeCloseTo(flat);
  });
  it('repart en côte, et reste sur place à l’arrêt dans une pente', () => {
    expect(drive(still, { throttle: 0, brake: 0, steer: 0 }, 3, true, 0.15).x).toBeCloseTo(0);
    expect(speed(drive(still, { throttle: 1, brake: 0, steer: 0 }, 2, true, 0.15))).toBeGreaterThan(100);
  });
});

describe('course', () => {
  const lap = (p = startProgress(0.98), startMs = 0, laps = 3) => {
    for (let i = 0; i <= 105; i++) p = advance(p, (0.98 + i / 100) % 1, startMs + i * 100, laps);
    return p;
  };
  it('compte un tour complet et son temps', () => {
    const p = lap();
    expect(p.laps).toBe(1);
    expect(p.bestLapMs).toBeGreaterThan(10000);
  });
  it('ne compte pas deux fois un tour après une marche arrière', () => {
    let p = lap();
    for (const v of [0.02, 0.99, 0.97, 0.99, 0.01, 0.03]) p = advance(p, v, 20000, 3);
    expect(p.laps).toBe(1);
  });
  it('ignore un raccourci et le signale jusqu’au retour sur le parcours', () => {
    let p = advance(startProgress(0.1), 0.6, 1000, 3);
    expect(p.total).toBe(0.1);
    expect(p.offCourse).toBe(true);
    p = advance(p, 0.12, 2000, 3);
    expect(p.offCourse).toBe(false);
    expect(p.total).toBeCloseTo(0.12);
  });
  it('classe les arrivés avant les autres', () => {
    const base = startProgress(0);
    expect(ranking([{ ...base, total: 2 }, { ...base, total: 3, finishMs: 900 }, { ...base, total: 3, finishMs: 800 }])).toEqual([2, 1, 0]);
  });
  it('affiche les temps', () => {
    expect(formatTime(83456)).toBe('1:23.45');
  });
});

describe('message de fin de tour', () => {
  const p = (laps: number, lapStartMs: number, bestLapMs: number | null, finishMs: number | null = null) => ({ ...startProgress(0), laps, lapStartMs, bestLapMs, finishMs });

  it('annonce le tour et son temps, le meilleur tour et le dernier tour', () => {
    expect(lapMessage(p(0, 0, null), p(0, 0, null), 5)).toBeNull();
    expect(lapMessage(p(0, 0, null), p(1, 61_000, 61_000), 5)).toBe('Tour 1 bouclé en 1:01.00');
    expect(lapMessage(p(3, 200_000, 61_000), p(4, 260_000, 60_000), 5)).toBe('Tour 4 bouclé en 1:00.00\nVotre meilleur tour !\nDernier tour');
    expect(lapMessage(p(4, 260_000, 60_000), p(5, 320_000, 60_000, 320_000), 5)).toBeNull();
  });
});
