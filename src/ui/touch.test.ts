import { describe, expect, it } from 'vitest';
import { PixelBudget } from '../three/quality';
import { steerAt } from './touch';

describe('volant tactile', () => {
  it('reste droit quand le pouce est au milieu', () => {
    expect(steerAt(0)).toBe(0);
    expect(steerAt(0.02)).toBe(0);
  });

  it('braque de plus en plus, autant à gauche qu’à droite, sans dépasser 1', () => {
    expect(steerAt(0.15)).toBeGreaterThan(0.2);
    expect(steerAt(0.15)).toBeLessThan(steerAt(0.25));
    expect(steerAt(-0.25)).toBeCloseTo(-steerAt(0.25));
    expect(steerAt(0.5)).toBe(1);
    expect(steerAt(-3)).toBe(-1);
  });
});

describe('finesse de l’image', () => {
  const run = (budget: PixelBudget, frames: number, ms: number) => {
    let pixels: number | null = null;
    for (let i = 0; i < frames; i++) pixels = budget.tick(i * ms) ?? pixels;
    return pixels;
  };

  it('ne change pas quand l’appareil suit', () => {
    expect(run(new PixelBudget(1.5, 0.8), 600, 16.7)).toBeNull();
  });

  it('baisse par étapes quand il ne suit pas, sans passer sous la limite', () => {
    expect(run(new PixelBudget(1.5, 0.8), 60, 40)).toBeCloseTo(1.275);
    const slow = new PixelBudget(1.5, 0.8);
    expect(run(slow, 2000, 40)).toBe(0.8);
    expect(slow.strained).toBe(true);
  });

  it('ignore les arrêts, comme un changement d’onglet', () => {
    expect(run(new PixelBudget(1.5, 0.8), 200, 400)).toBeNull();
  });
});
