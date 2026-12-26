import type { CarModel } from './types';

export interface EngineProfile {
  idleRpm: number;
  launchRpm: number;
  maxRpm: number;
  /** Force de chaque cylindre dans l'ordre d'allumage. Leur nombre donne la note du moteur. */
  cylinders: readonly number[];
  /** Écart entre les deux échappements, en secondes. */
  bankDelay: number;
  /** Part de souffle dans chaque explosion, et saturation de l'échappement. */
  turbulence: number;
  drive: number;
  /** Résonances de l'échappement : fréquence, largeur (hertz) et force. */
  resonances: readonly (readonly [hz: number, width: number, gain: number])[];
  /** Ouverture du son à plein régime, en hertz : plus c'est haut, plus il est perçant. */
  brightness: number;
  volume: number;

  /** Fraction de la vitesse maximale atteinte au régime maximal, pour chaque rapport. */
  gears: readonly number[];
  /** Vitesse à laquelle le son monte les rapports. */
  climbRate: number;
  /** Durée de la coupure au passage d'un rapport, et volume restant pendant ce temps. */
  shiftTime: number;
  shiftCut: number;
  /** manual : levier dans sa grille. dual : claquement d'allumage. robot : passage brutal. */
  gearbox: 'manual' | 'dual' | 'robot';
  /** Sifflement des pignons, de 0 à 1. */
  whine: number;

  /** Souffle du turbo, de 0 (moteur atmosphérique) à 1. */
  turbo: number;
  /** Décharge du turbo : souffle long, ou battement « stututu ». */
  release: 'none' | 'whoosh' | 'flutter';
  /** Force de cette décharge, 1 pour une voiture courante. */
  releaseVolume: number;
  /** Sifflement de réacteur, de 0 (aucun) à 1. */
  turbine: number;
  /** Compresseur entraîné par le moteur : hurlement d'engrenages droits, de 0 à 1. */
  blower?: number;
  /** Coup sourd de la boîte quand le rapport s'enclenche, de 0 à 1. */
  clunk?: number;
  /** Antipatinage qui coupe l'allumage par saccades en première. */
  tractionControl?: boolean;
  /** Démarrage au début de la course : démarreur électrique, lanceur extérieur ou turbine. */
  starter?: 'crank' | 'launcher' | 'turbine';
  /** Retours d'échappement au lâcher de gaz : nombre et force. */
  pops: number;
  popVolume: number;
}

export const ENGINES: Record<CarModel, EngineProfile> = {
  /** Esprit Ferrari F40 : V8 biturbo à vilebrequin plat, boîte manuelle à 5 rapports longs. */
  rossa: {
    idleRpm: 1000, launchRpm: 3800, maxRpm: 7750,
    cylinders: [1, 0.86, 0.97, 0.8, 1.04, 0.9, 0.93, 0.84],
    bankDelay: 0.0004, turbulence: 0.55, drive: 1.6,
    resonances: [[105, 60, 0.9], [230, 110, 1], [470, 190, 0.85], [860, 320, 0.6], [1500, 600, 0.4], [2700, 1100, 0.22]],
    brightness: 7800, volume: 1,
    gears: [0.22, 0.4, 0.6, 0.8, 1.04], climbRate: 0.25,
    shiftTime: 0.2, shiftCut: 0.22, gearbox: 'manual', whine: 0.35,
    turbo: 1, release: 'whoosh', releaseVolume: 1, turbine: 0, pops: 7, popVolume: 1.2,
  },
  /** Esprit Porsche 911 GT3 RS (992) : 6 cylindres à plat atmosphérique, 9000 tours, double embrayage. */
  kurve: {
    idleRpm: 950, launchRpm: 4600, maxRpm: 9000,
    cylinders: [1, 0.74, 0.92, 1.06, 0.7, 0.9],
    bankDelay: 0.0007, turbulence: 0.5, drive: 2.4,
    resonances: [[140, 80, 0.6], [310, 130, 0.9], [640, 220, 1], [1150, 380, 0.95], [2100, 700, 0.75], [3700, 1300, 0.45]],
    brightness: 11000, volume: 0.95,
    gears: [0.16, 0.28, 0.41, 0.55, 0.7, 0.85, 1.04], climbRate: 0.3,
    shiftTime: 0.07, shiftCut: 0.4, gearbox: 'dual', whine: 0.8,
    turbo: 0, release: 'none', releaseVolume: 0, turbine: 0, pops: 8, popVolume: 1.2,
  },
  /** Esprit Lamborghini Aventador : V12 atmosphérique, 8500 tours, boîte robotisée aux passages secs. */
  toro: {
    idleRpm: 1050, launchRpm: 4200, maxRpm: 8500,
    cylinders: [1, 0.9, 0.96, 0.86, 1.02, 0.92, 0.98, 0.84, 0.95, 0.9, 1.03, 0.88],
    bankDelay: 0.00025, turbulence: 0.42, drive: 2,
    resonances: [[120, 70, 0.75], [270, 120, 0.9], [560, 200, 1], [980, 320, 0.95], [1750, 550, 0.7], [3000, 1000, 0.5], [4600, 1600, 0.25]],
    brightness: 10500, volume: 1,
    gears: [0.17, 0.29, 0.43, 0.57, 0.71, 0.86, 1.04], climbRate: 0.27,
    shiftTime: 0.13, shiftCut: 0.08, gearbox: 'robot', whine: 0.4,
    turbo: 0, release: 'none', releaseVolume: 0, turbine: 0, pops: 10, popVolume: 1.6,
  },
  /** Esprit McLaren 720S : V8 biturbo à vilebrequin plat, plus sourd, double embrayage. */
  apex: {
    idleRpm: 900, launchRpm: 3600, maxRpm: 8200,
    cylinders: [1, 0.78, 0.94, 0.82, 0.98, 0.74, 1.02, 0.8],
    bankDelay: 0.0009, turbulence: 0.65, drive: 1.9,
    resonances: [[85, 50, 1], [185, 90, 1], [380, 160, 0.9], [720, 280, 0.55], [1250, 500, 0.35], [2300, 900, 0.2]],
    brightness: 6200, volume: 1,
    gears: [0.17, 0.29, 0.43, 0.57, 0.71, 0.86, 1.04], climbRate: 0.29,
    shiftTime: 0.07, shiftCut: 0.35, gearbox: 'dual', whine: 0.3,
    turbo: 0.8, release: 'flutter', releaseVolume: 1, turbine: 0, pops: 6, popVolume: 1.1,
  },
  /** Esprit Nissan GT-R R35 : V6 biturbo, rauque, avec un « stututu » très présent. */
  ronin: {
    idleRpm: 800, launchRpm: 3600, maxRpm: 7100,
    // Ordre 1-2-3-4-5-6 : les coups passent d'un banc à l'autre, et chaque banc a son turbo et sa ligne d'échappement.
    // L'écart entre les deux bancs donne le râle creux d'un V6, une octave sous la note principale.
    cylinders: [1.02, 0.84, 0.97, 0.9, 1.05, 0.82],
    bankDelay: 0.0009, turbulence: 0.62, drive: 2.3,
    resonances: [[92, 50, 0.7], [182, 80, 0.6], [350, 130, 1.3], [560, 190, 1.2], [980, 330, 0.95], [1750, 600, 0.7], [3100, 1100, 0.4]],
    brightness: 8400, volume: 1,
    gears: [0.2, 0.34, 0.5, 0.67, 0.85, 1.04], climbRate: 0.27,
    shiftTime: 0.09, shiftCut: 0.3, gearbox: 'dual', whine: 0.95, clunk: 0.6, starter: 'crank',
    turbo: 1, release: 'flutter', releaseVolume: 1.4, turbine: 0, pops: 8, popVolume: 1.3,
  },
  /** Esprit Bugatti Veyron : W16 à quatre turbos, grondement grave et continu, énorme souffle. */
  titan: {
    idleRpm: 750, launchRpm: 3000, maxRpm: 6500,
    // Deux V8 côte à côte : de loin, il gronde comme un gros V8 américain.
    cylinders: [1.12, 0.6, 1, 0.84, 0.5, 1.06, 0.66, 0.9, 1.1, 0.64, 0.96, 0.8, 0.54, 1.08, 0.7, 0.92],
    bankDelay: 0.0006, turbulence: 0.6, drive: 1.8,
    resonances: [[58, 34, 1.1], [125, 60, 1.1], [255, 110, 1], [490, 190, 0.75], [900, 340, 0.45], [1900, 800, 0.22]],
    brightness: 5600, volume: 1.05,
    gears: [0.15, 0.26, 0.39, 0.54, 0.7, 0.86, 1.04], climbRate: 0.3,
    shiftTime: 0.08, shiftCut: 0.4, gearbox: 'dual', whine: 0.8, clunk: 1, starter: 'crank',
    turbo: 2, release: 'whoosh', releaseVolume: 1.8, turbine: 0, pops: 6, popVolume: 1.5,
  },
  /** Esprit Formule 1 des années 2000 : V10 atmosphérique qui hurle à 18000 tours. */
  monoplace: {
    idleRpm: 4000, launchRpm: 9500, maxRpm: 18000,
    cylinders: [1, 0.9, 0.97, 0.88, 1.03, 0.93, 0.99, 0.86, 1.01, 0.91],
    bankDelay: 0.00012, turbulence: 0.38, drive: 2.6,
    resonances: [[240, 120, 0.5], [520, 200, 0.8], [980, 320, 1], [1650, 480, 1], [2900, 800, 0.8], [4600, 1300, 0.5], [7000, 2200, 0.25]],
    brightness: 14000, volume: 0.85,
    gears: [0.24, 0.37, 0.5, 0.63, 0.77, 0.9, 1.04], climbRate: 0.32,
    shiftTime: 0.035, shiftCut: 0.25, gearbox: 'robot', whine: 1, tractionControl: true, starter: 'launcher',
    turbo: 0, release: 'none', releaseVolume: 0, turbine: 0, pops: 12, popVolume: 1.1,
  },
  /** Machine de justicier nocturne : gros V8 irrégulier et turbine de réacteur. */
  nocturne: {
    idleRpm: 650, launchRpm: 2700, maxRpm: 6000,
    // Vilebrequin en croix : les coups ne sont pas égaux, d'où le « glouglou » d'un V8 américain.
    cylinders: [1.1, 0.62, 1, 0.95, 0.55, 1.05, 0.7, 0.85],
    bankDelay: 0.0016, turbulence: 0.9, drive: 2.8,
    resonances: [[48, 28, 1.2], [98, 48, 1.2], [205, 90, 1], [400, 160, 0.65], [800, 320, 0.4], [1700, 700, 0.2]],
    brightness: 5000, volume: 1.05,
    gears: [0.22, 0.4, 0.6, 0.8, 1.04], climbRate: 0.26,
    shiftTime: 0.14, shiftCut: 0.15, gearbox: 'robot', whine: 0.25, blower: 0.8, starter: 'turbine',
    turbo: 0.9, release: 'whoosh', releaseVolume: 1.5, turbine: 1, pops: 12, popVolume: 1.9,
  },
};
