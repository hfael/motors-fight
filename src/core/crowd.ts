import { finish, resonator } from './effects';

type Wave = Float32Array<ArrayBuffer>;

/** Voyelles : fréquence, largeur (hertz) et force de leurs trois résonances. */
const VOWELS: readonly (readonly (readonly [hz: number, width: number, gain: number])[])[] = [
  [[740, 110, 1], [1240, 130, 0.6], [2600, 220, 0.25]],
  [[450, 90, 1], [1850, 150, 0.4], [2550, 220, 0.25]],
  [[460, 90, 1], [860, 110, 0.7], [2450, 220, 0.15]],
  [[330, 80, 1], [780, 100, 0.5], [2300, 220, 0.1]],
];

/** Cordes vocales : un coup sec à chaque période, plus doux qu'une dent de scie. */
const buzz = (phase: number) => {
  const at = phase - Math.floor(phase);
  return at < 0.6 ? Math.sin((Math.PI * at) / 0.6) ** 2 - 0.3 : -0.3;
};

/**
 * Public qui bavarde, en boucle sans raccord : des dizaines de voix qui parlent par syllabes, avec des silences.
 * Personne ne se distingue, on entend une foule.
 */
export function renderMurmur(sampleRate: number, seconds = 5, random: () => number = Math.random): Wave {
  const length = Math.round(sampleRate * seconds);
  const groups = VOWELS.map(() => new Float32Array(length));
  for (let voice = 0; voice < 44; voice++) {
    const group = groups[voice % groups.length]!;
    // Nombre entier de périodes et de syllabes dans la boucle : elle se referme sans claquer.
    const cycles = Math.round((random() < 0.5 ? 105 + 55 * random() : 185 + 80 * random()) * seconds);
    const syllables = Math.round((3 + 2.5 * random()) * seconds);
    const levels = Array.from({ length: syllables }, (_, i) => (Math.sin((i / syllables) * 4 * Math.PI + voice) > -0.2 ? 0.3 + 0.7 * random() : 0));
    const [sway, offset] = [0.5 + random(), random()];
    for (let n = 0; n < length; n++) {
      const t = n / length;
      const at = t * syllables;
      const level = levels[Math.floor(at)]!;
      if (level === 0) continue;
      group[n]! += buzz(cycles * t + sway * Math.sin(2 * Math.PI * 3 * t + voice) + offset) * level * Math.sin(Math.PI * (at % 1));
    }
  }
  const out = new Float32Array(length);
  VOWELS.forEach((vowel, i) => {
    for (const [hz, width, gain] of vowel) {
      const filter = resonator(sampleRate);
      // Premier passage pour installer la résonance, second pour l'enregistrer.
      for (let n = 0; n < length * 2; n++) {
        const y = filter(groups[i]![n % length]!, hz, width) * gain;
        if (n >= length) out[n - length]! += y;
      }
    }
  });
  return level(out);
}

/** Public qui se lève et crie : une clameur qui monte et retombe, des mains qui claquent et quelques sifflets. */
export function renderCheer(sampleRate: number, random: () => number = Math.random): Wave {
  const seconds = 3.4;
  const length = Math.round(sampleRate * seconds);
  const out = new Float32Array(length);
  const groups = VOWELS.map(() => new Float32Array(length));
  for (let voice = 0; voice < 60; voice++) {
    const group = groups[voice % 3]!;
    const base = random() < 0.55 ? 170 + 90 * random() : 290 + 140 * random();
    const start = 0.45 * random() ** 2;
    const hold = 1.1 + 1.7 * random();
    const strength = 0.4 + 0.6 * random();
    let phase = random();
    for (let n = Math.round(start * sampleRate); n < length; n++) {
      const t = (n / sampleRate - start) / hold;
      if (t >= 1) break;
      // Le cri monte vite, tient, puis redescend.
      phase += (base * (0.8 + 0.35 * Math.min(1, t * 5) - 0.3 * t * t) * (1 + 0.012 * Math.sin(38 * t * hold + voice))) / sampleRate;
      group[n]! += (buzz(phase) + (random() - 0.5) * 0.35) * strength * Math.min(1, t * 9) * (1 - t) ** 0.7;
    }
  }
  VOWELS.forEach((vowel, i) => {
    for (const [hz, width, gain] of vowel) {
      const filter = resonator(sampleRate);
      for (let n = 0; n < length; n++) out[n]! += filter(groups[i]![n]!, hz * 1.12, width * 1.3) * gain;
    }
  });
  level(out);
  // Les mains : chacune applaudit à son rythme.
  for (let hands = 0; hands < 26; hands++) {
    const filter = resonator(sampleRate);
    const [hz, gap] = [800 + 1100 * random(), 0.17 + 0.09 * random()];
    const loud = 0.4 + 0.6 * random();
    let next = 0.3 + 0.5 * random();
    let since = 1;
    for (let n = 0; n < length; n++) {
      const t = n / sampleRate;
      if (t >= next) [since, next] = [0, t + gap * (0.9 + 0.2 * random())];
      const blow = since < 0.03 ? (random() * 2 - 1) * Math.exp(-since / 0.0035) : 0;
      since += 1 / sampleRate;
      out[n]! += filter(blow, hz, 420) * 3 * loud * Math.min(1, (seconds - t) / 1.2);
    }
  }
  // Deux ou trois sifflent avec les doigts.
  for (let i = 0; i < 3; i++) {
    const [start, hold, hz] = [0.3 + 1.6 * random(), 0.35 + 0.3 * random(), 1900 + 700 * random()];
    let phase = 0;
    for (let n = Math.round(start * sampleRate); n < length; n++) {
      const t = (n / sampleRate - start) / hold;
      if (t >= 1) break;
      phase += (hz * (0.8 + 0.5 * Math.sin(Math.PI * t))) / sampleRate;
      out[n]! += 0.05 * Math.sin(2 * Math.PI * phase) * Math.sin(Math.PI * t);
    }
  }
  return finish(out, sampleRate * 0.5);
}

/** Même volume moyen pour tout le monde, sans pointe qui dépasse. */
function level(wave: Wave): Wave {
  let power = 0;
  for (const x of wave) power += (x * x) / wave.length;
  const scale = 0.17 / Math.sqrt(power);
  for (let n = 0; n < wave.length; n++) wave[n] = Math.tanh(wave[n]! * scale);
  return wave;
}
