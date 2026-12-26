import type { Theme } from '../core/scenery';

type Rgb = [number, number, number];

/** Une rangée de relief à l'horizon, de la plus lointaine à la plus proche. */
export interface Range {
  radius: number;
  height: number;
  /** Crêtes pointues, ou collines arrondies. */
  sharp: boolean;
  low: number;
  high: number;
  /** Couleur au sommet, neige ou falaise, et hauteur où elle commence, de 0 à 1. */
  cap?: [color: number, from: number];
  /** Part de brume, de 0 à 1. */
  haze: number;
}

/** Ce qui pousse au bord de la piste, avec sa densité et ses teintes. */
export interface Growth {
  kind: 'grass' | 'dry' | 'lavender' | 'poppy' | 'broom' | 'alpine';
  density: number;
}

/** Ambiance d'un paysage : couleurs, relief lointain, sol et dégagements. */
export interface Look {
  haze: number;
  ranges: Range[];
  /** Deux teintes du sol, mélangées en grandes taches, puis la terre nue et sa part. */
  soil: { from: Rgb; to: Rgb; bare: Rgb; amount: number };
  growth: Growth[];
  /** Dégagements : bandes peintes, gravier, ou bitume bordé de couleurs. */
  runoff: 'ricard' | 'gravel' | 'tarmac' | 'alpine';
  balloons: number;
}

export const LOOKS: Record<Theme, Look> = {
  coast: {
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
};
