import type { Theme } from '../core/scenery';
import type { Mood } from './mood';

type Rgb = [number, number, number];

/** Une rangée de relief à l'horizon, de la plus lointaine à la plus proche. */
export interface Range {
  radius: number;
  height: number;
  /** Crêtes pointues, ou collines arrondies. */
  sharp: boolean;
  /** Sommets rabotés à plat, comme dans un désert de roche. */
  mesa?: boolean;
  low: number;
  high: number;
  /** Couleur au sommet, neige ou falaise, et hauteur où elle commence, de 0 à 1. */
  cap?: [color: number, from: number];
  /** Part de brume, de 0 à 1. */
  haze: number;
}

/** Ce qui pousse au bord de la piste, avec sa densité et ses teintes. */
export interface Growth {
  kind: 'grass' | 'dry' | 'lavender' | 'poppy' | 'broom' | 'alpine' | 'fern' | 'steppe';
  density: number;
}

/** Ambiance d'un paysage : couleurs, relief lointain, sol et dégagements. */
export interface Look {
  haze: number;
  /** Distances où la brume commence, et où elle cache tout. */
  fog?: [near: number, far: number];
  mood?: Mood;
  /** Image du sol. */
  ground: 'grass' | 'gravel' | 'sand' | 'asphalt';
  /** Maisons isolées et villages. */
  homes: 'farm' | 'chalet' | 'mud';
  ranges: Range[];
  /** Deux teintes du sol, mélangées en grandes taches, puis la terre nue et sa part. */
  soil: { from: Rgb; to: Rgb; bare: Rgb; amount: number };
  growth: Growth[];
  /** Dégagements : bandes peintes, gravier, ou bitume bordé de couleurs. */
  runoff: 'ricard' | 'gravel' | 'tarmac' | 'alpine' | 'oasis' | 'street';
  balloons: number;
}

export const LOOKS: Record<Theme, Look> = {
  coast: {
    ground: 'grass',
    homes: 'farm',
    haze: 0xcfe0ea,
    ranges: [
      { radius: 7600, height: 1250, sharp: true, low: 0x6d7f86, high: 0x9a9a92, cap: [0xc9c4b6, 0.62], haze: 0.38 },
      { radius: 6300, height: 760, sharp: false, low: 0x4f6a45, high: 0x7d8a5e, haze: 0.25 },
      { radius: 5200, height: 400, sharp: false, low: 0x41603a, high: 0x74824c, haze: 0.12 },
    ],
    soil: { from: [0.66, 0.92, 0.6], to: [1.22, 1.08, 0.78], bare: [0.62, 0.5, 0.34], amount: 0.3 },
    growth: [{ kind: 'grass', density: 1.1 }, { kind: 'dry', density: 0.3 }, { kind: 'broom', density: 0.35 }],
    runoff: 'ricard',
    balloons: 3,
  },
  industry: {
    ground: 'gravel',
    homes: 'farm',
    haze: 0xcdd6da,
    ranges: [
      { radius: 7600, height: 620, sharp: false, low: 0x66757c, high: 0x828e90, haze: 0.41 },
      { radius: 6000, height: 340, sharp: false, low: 0x55664f, high: 0x76816a, haze: 0.26 },
    ],
    soil: { from: [0.92, 0.95, 0.88], to: [1.1, 1.06, 0.98], bare: [0.46, 0.5, 0.34], amount: 0.5 },
    growth: [{ kind: 'dry', density: 0.9 }, { kind: 'grass', density: 0.4 }],
    runoff: 'tarmac',
    balloons: 0,
  },
  provence: {
    ground: 'grass',
    homes: 'farm',
    haze: 0xd6e2e6,
    ranges: [
      // Longue barre de calcaire clair, comme la Sainte-Victoire.
      { radius: 7400, height: 1500, sharp: true, low: 0x66775f, high: 0x9c9684, cap: [0xd2cab8, 0.5], haze: 0.28 },
      { radius: 6200, height: 640, sharp: false, low: 0x55703f, high: 0x8a9058, haze: 0.21 },
      { radius: 5200, height: 360, sharp: false, low: 0x4a6a38, high: 0x8b8e4e, haze: 0.10 },
    ],
    soil: { from: [0.95, 0.98, 0.7], to: [1.28, 1.08, 0.74], bare: [0.74, 0.5, 0.32], amount: 0.42 },
    growth: [{ kind: 'dry', density: 0.8 }, { kind: 'grass', density: 0.5 }, { kind: 'lavender', density: 0.55 }, { kind: 'poppy', density: 0.45 }],
    runoff: 'gravel',
    balloons: 5,
  },
  mountain: {
    ground: 'grass',
    homes: 'chalet',
    haze: 0xc9dae8,
    ranges: [
      { radius: 7800, height: 3100, sharp: true, low: 0x5b6c7c, high: 0x8b939c, cap: [0xf6f9fc, 0.42], haze: 0.26 },
      { radius: 6600, height: 1900, sharp: true, low: 0x42584c, high: 0x858b88, cap: [0xeef3f6, 0.68], haze: 0.16 },
      { radius: 5300, height: 760, sharp: false, low: 0x2f4d37, high: 0x4e6b45, haze: 0.07 },
    ],
    soil: { from: [0.46, 0.86, 0.46], to: [0.72, 1.02, 0.52], bare: [0.44, 0.42, 0.38], amount: 0.2 },
    growth: [{ kind: 'grass', density: 1.3 }, { kind: 'alpine', density: 0.8 }],
    runoff: 'alpine',
    balloons: 4,
  },
  desert: {
    haze: 0xe2a87c,
    fog: [2200, 9500],
    // Fin d'après-midi : soleil bas, ombres longues, ciel orange et mauve.
    mood: {
      sky: [0x35508f, 0xc98a86, 0xf7bd78],
      sun: { from: [-700, 330, -440], color: 0xffb870, intensity: 3.4, disc: 1 },
      fill: { sky: 0xa9a6dc, ground: 0xb0764a, intensity: 1.05 },
      shine: 0.4,
      clouds: { amount: 0.42, lit: 0xffd9a0, dark: 0x9a6680 },
      night: false,
      grade: { shadows: [0, -0.004, 0.026], lights: [0.014, 0.004, -0.01], contrast: 0.2, saturation: 1.02, air: 0.26 },
      wet: 0,
      drift: { colors: [0xe0b884, 0xc99a68, 0xf0d0a0], size: 2.6, speed: 150, fall: 6 },
    },
    ground: 'sand',
    homes: 'mud',
    ranges: [
      { radius: 7700, height: 1250, sharp: true, mesa: true, low: 0x9a5a48, high: 0xc47a58, cap: [0xdc9668, 0.7], haze: 0.44 },
      { radius: 6400, height: 760, sharp: true, mesa: true, low: 0xa85a3a, high: 0xc8703f, cap: [0xe09a62, 0.75], haze: 0.24 },
      { radius: 5300, height: 420, sharp: false, low: 0xc89058, high: 0xe6b478, haze: 0.1 },
    ],
    soil: { from: [0.92, 0.72, 0.5], to: [1.12, 0.86, 0.6], bare: [0.62, 0.34, 0.2], amount: 0.5 },
    growth: [{ kind: 'steppe', density: 0.5 }, { kind: 'dry', density: 0.14 }],
    runoff: 'oasis',
    balloons: 6,
  },
  city: {
    haze: 0x2a3054,
    fog: [2400, 9000],
    // Nuit : les projecteurs éclairent d'en haut, la ville brille autour.
    mood: {
      sky: [0x050816, 0x10183a, 0x39406e],
      sun: { from: [-260, 860, -220], color: 0xc9dcff, intensity: 1.25, disc: 0 },
      fill: { sky: 0x4a5c9c, ground: 0x2c2a38, intensity: 0.95 },
      shine: 0.14,
      clouds: { amount: 0.3, lit: 0x4a4a70, dark: 0x1a1f3c },
      night: true,
      // Il vient de pleuvoir : la ville se reflète dans la piste.
      grade: { shadows: [-0.012, 0, 0.03], lights: [0.02, 0.006, -0.012], contrast: 0.3, saturation: 1.16, air: 0.3 },
      wet: 0.8,
    },
    ground: 'asphalt',
    homes: 'farm',
    ranges: [{ radius: 7800, height: 520, sharp: false, low: 0x1a2140, high: 0x232c50, haze: 0.3 }],
    soil: { from: [0.95, 0.98, 1.05], to: [1.3, 1.3, 1.36], bare: [0.1, 0.17, 0.09], amount: 0.85 },
    growth: [{ kind: 'grass', density: 0.35 }],
    runoff: 'street',
    balloons: 0,
  },
  forest: {
    haze: 0xd9cfc0,
    fog: [1500, 7600],
    // Matin d'octobre : lumière dorée et brume dans les creux.
    mood: {
      sky: [0x6d92b8, 0xb4c2c8, 0xefe0c4],
      sun: { from: [-560, 470, -420], color: 0xffd9a2, intensity: 3.1, disc: 0.55 },
      fill: { sky: 0xc6d2e0, ground: 0x7a5c3a, intensity: 1.05 },
      shine: 0.4,
      clouds: { amount: 0.56, lit: 0xfff0d8, dark: 0xa8aab4 },
      night: false,
      grade: { shadows: [-0.008, 0.002, 0.014], lights: [0.03, 0.014, -0.02], contrast: 0.26, saturation: 1.08, air: 0.75 },
      wet: 0.35,
      drift: { colors: [0xc8501c, 0xe08a24, 0xe6b83a, 0x9a4a20], size: 6, speed: 46, fall: 34 },
    },
    ground: 'grass',
    homes: 'chalet',
    ranges: [
      { radius: 7600, height: 1100, sharp: false, low: 0x7a6a5a, high: 0x9a7f62, haze: 0.5 },
      { radius: 6300, height: 760, sharp: false, low: 0x8a5a30, high: 0xb8762f, haze: 0.3 },
      { radius: 5200, height: 430, sharp: false, low: 0x8a4a22, high: 0xc88a34, haze: 0.14 },
    ],
    soil: { from: [0.86, 0.86, 0.5], to: [1.3, 0.98, 0.56], bare: [0.62, 0.32, 0.12], amount: 0.75 },
    growth: [{ kind: 'fern', density: 0.9 }, { kind: 'dry', density: 0.45 }, { kind: 'grass', density: 0.5 }],
    runoff: 'gravel',
    balloons: 3,
  },
};
