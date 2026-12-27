/** Types partagés par tout le jeu. Prévenir l'équipe avant de les modifier. */

export type UpgradeKind = 'engine' | 'tires' | 'brakes';
/** Silhouettes inspirées de voitures connues, sous des noms inventés. */
export type CarModel = 'kurve' | 'rossa' | 'toro' | 'apex' | 'ronin' | 'titan' | 'monoplace' | 'nocturne';
export type Livery = 'none' | 'stripes' | 'bicolor' | 'racing' | 'flames' | 'camo';
export type BodyKit = 'none' | 'street' | 'race' | 'wide' | 'extreme';
export type WheelStyle = 'classic' | 'sport' | 'star' | 'mesh' | 'turbine';
export type RimColor = 'silver' | 'black' | 'gold' | 'white' | 'red' | 'body';
export type PaintFinish = 'gloss' | 'matte' | 'metal' | 'pearl' | 'chrome';
export type SpoilerStyle = 'none' | 'duck' | 'small' | 'large' | 'double';

/** Ce que le joueur choisit au garage. Les niveaux vont de 0 à MAX_UPGRADE_LEVEL. */
export interface CarSetup {
  /** Change l'allure de la voiture, pas ses performances. */
  model: CarModel;
  color: number;
  wheels: WheelStyle;
  spoiler: SpoilerStyle;
  livery: Livery;
  kit: BodyKit;
  /** Réglages facultatifs : absents, la voiture garde son aspect d'origine. */
  finish?: PaintFinish;
  rim?: RimColor;
  /** Couleur de la décoration, des étriers et de l'éclairage sous la voiture. */
  accent?: number;
  caliper?: number;
  neon?: number;
  /** Numéro de course, de 1 à 99. */
  number?: number;
  upgrades: Record<UpgradeKind, number>;
}

/** Performances calculées à partir d'un CarSetup. Unités : pixels et secondes. */
export interface CarStats {
  maxSpeed: number;
  acceleration: number;
  braking: number;
  /** 0 = glace, 1 = adhérence parfaite. */
  grip: number;
}

/** Commandes d'une voiture, venant du clavier ou de l'ordinateur. */
export interface DriveInput {
  /** 0 à 1 */
  throttle: number;
  /** 0 à 1 */
  brake: number;
  /** -1 (gauche) à 1 (droite) */
  steer: number;
}

export interface CarState {
  x: number;
  y: number;
  /** Radians, 0 = vers la droite, sens horaire. */
  heading: number;
  vx: number;
  vy: number;
  /** Vitesse de rotation en radians par seconde, 0 si absente. */
  turn?: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Track {
  id: string;
  name: string;
  laps: number;
  /** Largeur de la route en pixels. */
  roadWidth: number;
  /** Ligne centrale fermée, dans le sens de la course. Le départ est au premier point. */
  centerline: Point[];
  /** Relief le long du tour : avancement de 0 à 1, puis hauteur. */
  relief: [progress: number, height: number][];
}

export interface RaceResult {
  /** 1 = vainqueur */
  position: number;
  totalMs: number;
  bestLapMs: number;
  reward: number;
}

export interface SaveData {
  version: 1;
  /** Pseudo du joueur, vide tant qu'il n'en a pas choisi. */
  pilot: string;
  money: number;
  setup: CarSetup;
  /** Meilleur tour par identifiant de circuit, en millisecondes. */
  bestLaps: Record<string, number>;
  /** Version des tracés sur lesquels les records ont été faits. */
  layout?: number;
  /** Éléments gagnés en course, voir rewards.ts. */
  unlocked: string[];
}
