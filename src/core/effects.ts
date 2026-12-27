/** Sons courts fabriqués échantillon par échantillon : détonation dans le pot et pompage du turbo. */

/** Filtre résonant : laisse passer une bande autour de hz. La fréquence peut changer à chaque échantillon. */
export function resonator(sampleRate: number): (x: number, hz: number, width: number) => number {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x, hz, width) => {
    const r = Math.exp((-Math.PI * width) / sampleRate);
    const y = (1 - r) * (x - x2) + 2 * r * Math.cos((2 * Math.PI * hz) / sampleRate) * y1 - r * r * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** Ramène le plus fort échantillon à 0,9 et adoucit la fin, pour ne pas claquer. */
export function finish(wave: Float32Array<ArrayBuffer>, fade: number): Float32Array<ArrayBuffer> {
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

/** Résonances d'une clé à chocs : la douille et l'écrou en acier. */
const STEEL: readonly (readonly [hz: number, width: number, gain: number])[] = [
  [1350, 90, 0.8], [2650, 130, 1], [4100, 200, 0.7], [6300, 420, 0.35],
];

/** Visseuse pneumatique : le moteur à air s'emballe, puis le marteau frappe l'écrou en rafale. */
export function renderWheelGun(sampleRate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const seconds = 0.62;
  const spin = 0.12;
  const out = new Float32Array(Math.round(sampleRate * seconds));
  const steel = STEEL.map(([hz, width, gain]) => ({ filter: resonator(sampleRate), hz, width, gain }));
  const air = resonator(sampleRate);
  let phase = 0;
  let beat = 0;
  let soft = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    const speed = Math.min(1, t / spin);
    // Moteur à palettes : une note nasillarde qui monte, puis peine sous les chocs.
    const hz = 160 + 420 * speed - (t > spin ? 70 : 0);
    phase += hz / sampleRate;
    const vane = 2 * (phase % 1) - 1;
    const noise = random() * 2 - 1;
    soft += (vane - soft) * Math.min(1, (2 * Math.PI * 2200) / sampleRate);
    let blow = 0;
    if (t > spin) {
      beat += (31 - 5 * (t / seconds)) / sampleRate;
      blow = noise * Math.exp(-((beat % 1) / 31) / 0.0012);
    }
    let y = 0.16 * soft * speed + 1.4 * air(noise, 3200 + 1500 * speed, 2600) * speed;
    for (const s of steel) y += s.filter(blow, s.hz, s.width) * s.gain * 7;
    out[n] = Math.tanh(1.3 * y);
  }
  return finish(out, sampleRate * 0.05);
}

/** Écho du plein air : les murs, les tribunes et le sol renvoient un peu de son, de plus en plus sourd. */
export function renderOutdoors(sampleRate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(sampleRate * 0.9));
  let soft = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    soft += (random() * 2 - 1 - soft) * Math.min(1, (2 * Math.PI * (600 + 4200 * Math.exp(-t / 0.12))) / sampleRate);
    out[n] = soft * Math.exp(-t / 0.17) * Math.min(1, t / 0.012);
  }
  // Premiers rebonds, bien distincts.
  for (const [at, gain] of [[0.019, 0.9], [0.041, 0.6], [0.083, 0.45]] as const) out[Math.round(at * sampleRate)]! += gain;
  return finish(out, sampleRate * 0.1);
}

/**
 * Démarrage du moteur, avant qu'il tourne seul.
 * crank : démarreur électrique, qui peine à chaque compression. launcher : lanceur branché à l'arrière d'une monoplace.
 * turbine : une détonation, puis un hurlement de réacteur qui monte.
 */
export function renderStarter(sampleRate: number, kind: 'crank' | 'launcher' | 'turbine', random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const seconds = { crank: 0.85, launcher: 0.9, turbine: 2.2 }[kind];
  const out = new Float32Array(Math.round(sampleRate * seconds));
  const body = resonator(sampleRate);
  const howl = resonator(sampleRate);
  const high = resonator(sampleRate);
  let phase = 0;
  let turn = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    const at = t / seconds;
    const noise = random() * 2 - 1;
    if (kind === 'crank') {
      // Onze compressions par seconde : le démarreur ralentit et force à chacune.
      turn += 11 / sampleRate;
      const effort = 0.5 + 0.5 * Math.cos(2 * Math.PI * turn);
      phase += (330 + 90 * (1 - effort)) / sampleRate;
      const teeth = 2 * (phase % 1) - 1;
      out[n] = (0.35 * teeth + 6 * body(teeth * 0.3 + noise * 0.5, 1150, 260)) * (0.45 + 0.55 * effort) + 0.5 * effort ** 6 * Math.sin(2 * Math.PI * 58 * t);
    } else if (kind === 'launcher') {
      phase += (140 + 760 * at ** 1.4) / sampleRate;
      const teeth = 2 * (phase % 1) - 1;
      out[n] = 0.4 * teeth + 5 * body(teeth * 0.4 + noise * 0.3, 700 + 1500 * at, 300);
    } else {
      const hz = 240 + 1500 * at ** 1.7;
      phase += hz / sampleRate;
      const roar = 7 * howl(noise, hz, 60 + 120 * at) + 4 * high(noise, hz * 2.02, 160) + 2.5 * body(noise, 130, 90);
      const bang = Math.exp(-t / 0.05) * (noise + Math.sin(2 * Math.PI * 70 * t));
      out[n] = (roar + 0.12 * Math.sin(2 * Math.PI * phase)) * at ** 0.7 * (1 - at) ** 0.6 * 1.6 + bang;
    }
    out[n]! *= Math.min(1, t / 0.01);
  }
  return finish(out, sampleRate * 0.25);
}
