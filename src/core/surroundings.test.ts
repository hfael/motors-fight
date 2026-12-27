import { describe, expect, it } from 'vitest';
import { renderCheer, renderMurmur } from './crowd';
import { chooseHeard, doppler, fade, sideOf } from './surroundings';
import type { CarState } from './types';

const car = (x: number, y: number, vx = 0): CarState => ({ x, y, heading: 0, vx, vy: 0 });
const rms = (wave: Float32Array) => Math.sqrt(wave.reduce((s, x) => s + x * x, 0) / wave.length);

function seeded(): () => number {
  let a = 1;
  return () => (a = (a * 16807) % 2147483647) / 2147483647;
}

describe('voitures autour du joueur', () => {
  it('faiblissent avec la distance, jusqu’au silence', () => {
    expect(fade(0, 130, 1500)).toBe(1);
    expect(fade(130, 130, 1500)).toBeCloseTo(0.5);
    expect(fade(600, 130, 1500)).toBeLessThan(0.2);
    expect(fade(1500, 130, 1500)).toBe(0);
  });

  it('viennent du bon côté : y descend à l’écran, donc vers la droite du pilote', () => {
    expect(sideOf(car(0, 0), car(0, 200))).toBeCloseTo(1);
    expect(sideOf(car(0, 0), car(0, -200))).toBeCloseTo(-1);
    expect(sideOf(car(0, 0), car(300, 0))).toBeCloseTo(0);
    expect(sideOf({ ...car(0, 0), heading: Math.PI }, car(0, 200))).toBeCloseTo(-1);
  });

  it('sont plus aiguës en approche, plus graves en s’éloignant', () => {
    expect(doppler(car(0, 0), car(-500, 0, 600))).toBeGreaterThan(1.1);
    expect(doppler(car(0, 0), car(500, 0, 600))).toBeLessThan(0.9);
    expect(doppler(car(0, 0, 400), car(300, 0, 400))).toBeCloseTo(1);
  });

  it('les plus proches sont choisies, sans hésiter entre deux distances voisines', () => {
    expect(chooseHeard([900, 100, 2000, 300], new Set(), 2)).toEqual([1, 3]);
    expect(chooseHeard([310, 100, 300], new Set([0]), 2)).toEqual([1, 0]);
    expect(chooseHeard([5000], new Set([0]), 2)).toEqual([]);
  });
});

describe('public', () => {
  it('bavarde en boucle sans raccord ni saturation', () => {
    const wave = renderMurmur(12000, 2, seeded());
    const steps = wave.map((x, n) => Math.abs(x - wave[(n + 1) % wave.length]!));
    expect(steps.at(-1)!).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)));
    expect(Math.max(...wave.map(Math.abs))).toBeLessThan(1);
    expect(rms(wave)).toBeGreaterThan(0.1);
  });

  it('crie fort au milieu et se tait à la fin', () => {
    const wave = renderCheer(12000, seeded());
    expect(rms(wave.slice(6000, 18000))).toBeGreaterThan(rms(wave.slice(-3000)) * 3);
    expect(wave.at(-1)).toBeCloseTo(0);
  });
});
