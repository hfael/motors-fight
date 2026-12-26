import type { EngineProfile } from './engines';

/** Volume efficace visé, identique pour toutes les boucles. */
const LEVEL = 0.2;

/** Hasard reproductible, pour obtenir toujours le même moteur. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fabrique environ une seconde de moteur à régime constant, explosion par explosion, qui se répète sans raccord.
 * Un cycle dure deux tours ; chaque cylindre y explose une fois, à intervalles réguliers.
 */
export function renderEngineLoop(profile: EngineProfile, rpm: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const random = seeded(Math.round(rpm));
  const cycles = Math.max(4, Math.round(rpm / 120));
  const cycle = (120 / rpm) * sampleRate;
  const length = Math.round(cycles * cycle);
  const count = profile.cylinders.length;
  const gap = cycle / count;
  const source = new Float32Array(length);

  const decay = Math.min(0.0028 * sampleRate, gap * 0.45);
  const attack = 0.00025 * sampleRate;
  for (let i = 0; i < cycles * count; i++) {
    const bank = i % 2;
    const strength = profile.cylinders[i % count]! * (0.92 + 0.16 * random());
    // Le collecteur d'un banc est un peu plus long que l'autre.
    const start = i * gap + bank * profile.bankDelay * sampleRate + (random() - 0.5) * gap * 0.03;
    for (let n = 0; n < decay * 6; n++) {
      const pulse = (1 - Math.exp(-n / attack)) * Math.exp(-n / decay);
      const turbulence = (random() * 2 - 1) * profile.turbulence * Math.exp(-n / (decay * 1.6));
      const at = (((Math.floor(start) + n) % length) + length) % length;
      source[at]! += strength * (pulse + turbulence * pulse);
    }
  }
  let mean = 0;
  for (const x of source) mean += x / length;

  const out = new Float32Array(length);
  for (const [hz, width, gain] of profile.resonances) {
    if (hz > sampleRate * 0.45) continue;
    const r = Math.exp((-Math.PI * width) / sampleRate);
    const feedback = 2 * r * Math.cos((2 * Math.PI * hz) / sampleRate);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    // Premier passage pour installer la résonance, second pour l'enregistrer : la boucle se referme.
    for (let n = 0; n < length * 2; n++) {
      const x = source[n % length]! - mean;
      const y = (1 - r) * (x - x2) + feedback * y1 - r * r * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      if (n >= length) out[n - length]! += y * gain;
    }
  }

  let power = 0;
  for (const x of out) power += (x * x) / length;
  const scale = LEVEL / Math.sqrt(power);
  // Légère saturation, comme un échappement qui force.
  for (let n = 0; n < length; n++) out[n] = Math.tanh(out[n]! * scale * profile.drive) / profile.drive;
  return out;
}
