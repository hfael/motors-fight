import { describe, expect, it } from 'vitest';
import { renderFlutter, renderOutdoors, renderPop, renderWheelGun } from './effects';

const RATE = 22050;

/** Hasard reproductible, pour que les mesures ne changent pas d'un essai à l'autre. */
function seeded(): () => number {
  let a = 1;
  return () => (a = (a * 16807) % 2147483647) / 2147483647;
}

/** Énergie entre deux fréquences, mesurée tous les 20 Hz. */
function energy(wave: Float32Array, from: number, to: number): number {
  let total = 0;
  for (let hz = from; hz < to; hz += 20) {
    let [re, im] = [0, 0];
    for (let n = 0; n < wave.length; n++) {
      re += wave[n]! * Math.cos((2 * Math.PI * hz * n) / RATE);
      im += wave[n]! * Math.sin((2 * Math.PI * hz * n) / RATE);
    }
    total += re * re + im * im;
  }
  return total;
}

const rms = (wave: Float32Array) => Math.sqrt(wave.reduce((s, x) => s + x * x, 0) / wave.length);

describe('retour d’échappement', () => {
  it.each([0, 0.5, 1])('taille %f : grave, brutal au départ, sans saturer ni claquer à la fin', (size) => {
    const wave = renderPop(RATE, size, seeded());
    expect(energy(wave, 40, 400)).toBeGreaterThan(energy(wave, 400, 8000) * 3);
    expect(Math.max(...wave.map(Math.abs))).toBeCloseTo(0.9, 2);
    expect(rms(wave.slice(0, RATE * 0.05))).toBeGreaterThan(rms(wave.slice(-RATE * 0.05)) * 5);
    expect(wave.at(-1)).toBeCloseTo(0);
  });
});

describe('pompage du turbo', () => {
  const wave = renderFlutter(RATE, seeded());

  it('siffle surtout entre 1 et 4 kHz', () => {
    expect(energy(wave, 1000, 4000)).toBeGreaterThan(energy(wave, 4000, 9000) * 5);
    expect(energy(wave, 1000, 4000)).toBeGreaterThan(energy(wave, 40, 1000));
  });

  it('se hache en une douzaine de bouffées de plus en plus espacées', () => {
    const step = Math.round(RATE * 0.004);
    const level = Array.from({ length: Math.floor(wave.length / step) }, (_, i) => rms(wave.slice(i * step, (i + 1) * step)));
    const smooth = level.map((_, i) => (level[i - 1] ?? 0) + level[i]! + (level[i + 1] ?? 0));
    const peaks = smooth.flatMap((v, i) => (v > 0.02 && v === Math.max(...smooth.slice(Math.max(0, i - 6), i + 7)) ? [i] : []));
    expect(peaks.length).toBeGreaterThanOrEqual(8);
    expect(peaks.length).toBeLessThanOrEqual(16);
    const gaps = peaks.slice(1).map((p, i) => p - peaks[i]!);
    expect(gaps.at(-1)!).toBeGreaterThan(gaps[0]!);
  });
});

describe('visseuse pneumatique', () => {
  const wave = renderWheelGun(RATE, seeded());

  it('est métallique et s’éteint sans claquer', () => {
    expect(energy(wave, 1000, 7000)).toBeGreaterThan(energy(wave, 40, 1000));
    expect(wave.at(-1)).toBeCloseTo(0);
  });
});

it('l’écho du plein air s’éteint en moins d’une seconde', () => {
  const wave = renderOutdoors(RATE, seeded());
  expect(wave.length).toBeLessThan(RATE);
  expect(rms(wave.slice(0, RATE * 0.1))).toBeGreaterThan(rms(wave.slice(-RATE * 0.1)) * 10);
});
