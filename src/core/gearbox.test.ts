import { describe, expect, it } from 'vitest';
import { ENGINES } from './engines';
import { Gearbox } from './gearbox';

const FRAME = 1 / 60;

describe.each(Object.entries(ENGINES))('boîte de %s', (_, profile) => {
  it('monte puis redescend tous les rapports, un par un', () => {
    const box = new Gearbox(profile);
    const seen = [box.gear];
    for (const target of [1, 0]) {
      for (let t = 0; t < 12; t += FRAME) {
        const before = box.gear;
        const shift = box.update(target, target, FRAME);
        expect(box.gear - before).toBe(shift === 'up' ? 1 : shift === 'down' ? -1 : 0);
        if (shift) seen.push(box.gear);
      }
    }
    const up = profile.gears.map((_, i) => i);
    expect(seen).toEqual([...up, ...up.slice(0, -1).reverse()]);
  });

  it('garde le régime entre le ralenti et le maximum', () => {
    const box = new Gearbox(profile);
    expect(box.rpm).toBe(profile.idleRpm);
    for (const ratio of [NaN, -1, 0, 0.3, 1, 5, 0.1]) {
      for (let i = 0; i < 60; i++) {
        box.update(ratio, 1, FRAME);
        expect(box.rpm).toBeGreaterThanOrEqual(profile.idleRpm);
        expect(box.rpm).toBeLessThanOrEqual(profile.maxRpm);
      }
    }
  });
});
