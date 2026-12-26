
/** Force de chaque cylindre dans l'ordre d'allumage : aucun n'est tout à fait identique aux autres. */
const CYLINDERS: readonly number[] = [1, 0.86, 0.97, 0.8, 1.04, 0.9, 0.93, 0.84];

/** Résonances de l'échappement : fréquence, largeur (hertz) et force. */
const RESONANCES: readonly (readonly [hz: number, width: number, gain: number])[] = [
  [105, 60, 0.9],
  [230, 110, 1],
  [470, 190, 0.85],
  [860, 320, 0.6],
  [1500, 600, 0.4],
  [2700, 1100, 0.22],
];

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
 * Fabrique environ une seconde de V8 à régime constant, explosion par explosion, qui se répète sans raccord.
 * Un cycle dure deux tours et compte huit explosions à intervalles réguliers, comme sur un V8 à vilebrequin plat.
 */
export function renderEngineLoop(rpm: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const random = seeded(Math.round(rpm));
  const cycles = Math.max(4, Math.round(rpm / 120));
  const cycle = (120 / rpm) * sampleRate;
  const length = Math.round(cycles * cycle);
  const gap = cycle / 8;
  const source = new Float32Array(length);

  const decay = Math.min(0.0028 * sampleRate, gap * 0.45);
  const attack = 0.00025 * sampleRate;
  for (let i = 0; i < cycles * 8; i++) {
    const bank = i % 2;
    const strength = CYLINDERS[i % 8]! * (0.92 + 0.16 * random());
    // Le collecteur d'un banc est un peu plus long que l'autre.
    const start = i * gap + bank * 0.0004 * sampleRate + (random() - 0.5) * gap * 0.03;
    for (let n = 0; n < decay * 6; n++) {
      const pulse = (1 - Math.exp(-n / attack)) * Math.exp(-n / decay);
      const turbulence = (random() * 2 - 1) * 0.55 * Math.exp(-n / (decay * 1.6));
      const at = (((Math.floor(start) + n) % length) + length) % length;
      source[at]! += strength * (pulse + turbulence * pulse);
    }
  }
  let mean = 0;
  for (const x of source) mean += x / length;

  const out = new Float32Array(length);
  for (const [hz, width, gain] of RESONANCES) {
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
  for (let n = 0; n < length; n++) out[n] = Math.tanh(out[n]! * scale * 1.6) / 1.6;
  return out;
}
