/** Sons courts fabriqués échantillon par échantillon : détonation dans le pot et pompage du turbo. */

/** Filtre résonant : laisse passer une bande autour de hz. La fréquence peut changer à chaque échantillon. */
function resonator(sampleRate: number): (x: number, hz: number, width: number) => number {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x, hz, width) => {
    const r = Math.exp((-Math.PI * width) / sampleRate);
    const y = (1 - r) * (x - x2) + 2 * r * Math.cos((2 * Math.PI * hz) / sampleRate) * y1 - r * r * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** Ramène le plus fort échantillon à 0,9 et adoucit la fin, pour ne pas claquer. */
function finish(wave: Float32Array<ArrayBuffer>, fade: number): Float32Array<ArrayBuffer> {
  let peak = 0;
  for (const x of wave) peak = Math.max(peak, Math.abs(x));
  for (let n = 0; n < wave.length; n++) wave[n] = ((wave[n]! * 0.9) / peak) * Math.min(1, (wave.length - 1 - n) / fade);
  return wave;
}

/** Résonances d'une ligne d'échappement : fréquence, largeur (hertz) et force. Le grave domine. */
const PIPE: readonly (readonly [hz: number, width: number, gain: number])[] = [
  [62, 26, 1.1], [118, 38, 1.3], [205, 60, 1.1], [345, 110, 0.6], [640, 240, 0.25],
];

/**
 * Essence qui explose dans le pot : la pression monte d'un coup, puis se creuse, et tout le tuyau résonne.
 * size va de 0 (petite, sèche) à 1 (grosse, longue et grave).
 */
export function renderPop(sampleRate: number, size: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(sampleRate * (0.22 + 0.2 * size)));
  const blast = 0.0022 + 0.0022 * size;
  const tune = 1.25 - 0.35 * size;
  const pipe = PIPE.map(([hz, width, gain]) => ({ filter: resonator(sampleRate), hz: hz * tune, width, gain }));
  let soft = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    const pressure = (1 - Math.exp(-t / 0.0002)) * (1 - t / blast) * Math.exp(-t / blast);
    // Gaz brûlants : un souffle étouffé, qui dure plus longtemps que le coup.
    soft += (random() * 2 - 1 - soft) * Math.min(1, (2 * Math.PI * 900) / sampleRate);
    const gas = soft * (0.9 * Math.exp(-t / 0.014) + 0.22 * Math.exp(-t / (0.05 + 0.05 * size)));
    const push = pressure + gas;
    let y = 0.35 * push;
    for (const p of pipe) y += p.filter(push, p.hz, p.width) * p.gain * 9;
    // Le pot sature : c'est ce qui rend le coup audible même sur de petites enceintes.
    out[n] = Math.tanh(1.6 * y);
  }
  return finish(out, sampleRate * 0.03);
}

/**
 * Pompage du turbo, le « stututu » : l'air comprimé reflue par bouffées à travers le compresseur.
 * C'est un sifflement haché, de plus en plus lent et grave à mesure que la turbine ralentit.
 */
export function renderFlutter(sampleRate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const seconds = 0.85;
  const out = new Float32Array(Math.round(sampleRate * seconds));
  const whistle = resonator(sampleRate);
  const air = resonator(sampleRate);
  const body = resonator(sampleRate);
  let beat = 0;
  let phase = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    const left = 1 - t / seconds;
    beat += (12 + 11 * left) / sampleRate;
    const inPuff = beat % 1;
    // Chaque bouffée s'ouvre vite et se referme en douceur, sans jamais couper tout à fait.
    const puff = 0.07 + 0.93 * Math.min(1, inPuff / 0.18) * Math.exp(-Math.max(0, inPuff - 0.18) * 4.5);
    const hz = (1500 + 1500 * left) * (1.1 - 0.22 * inPuff);
    phase += (2 * Math.PI * hz) / sampleRate;
    const noise = random() * 2 - 1;
    const y =
      0.2 * Math.sin(phase) +
      5 * whistle(noise, hz, 170) +
      1.1 * air(noise, hz * 0.55, 900) +
      2.2 * body(noise, 260 + 120 * left, 200);
    out[n] = y * puff * left ** 0.8 * Math.min(1, t / 0.008);
  }
  return finish(out, sampleRate * 0.05);
}
