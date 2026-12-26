import { MAX_UPGRADE_LEVEL } from './car';
import type { CarModel, CarSetup, SaveData, UpgradeKind } from './types';

/** Couleurs de carrosserie, toutes gratuites. */
export const COLORS: { value: number; label: string }[] = [
  { value: 0xe53935, label: 'Rouge' },
  { value: 0xfb8c00, label: 'Orange' },
  { value: 0xfdd835, label: 'Jaune' },
  { value: 0x43a047, label: 'Vert' },
  { value: 0x1e88e5, label: 'Bleu' },
  { value: 0x8e24aa, label: 'Violet' },
  { value: 0xf5f5f5, label: 'Blanc' },
  { value: 0x263238, label: 'Noir' },
  { value: 0x8a9196, label: 'Gris' },
  { value: 0xec407a, label: 'Rose' },
  { value: 0x00bcd4, label: 'Cyan' },
  { value: 0x9ccc2e, label: 'Citron vert' },
  { value: 0x6d1023, label: 'Bordeaux' },
  { value: 0x14245c, label: 'Bleu nuit' },
  { value: 0x4b5a35, label: 'Kaki' },
  { value: 0xc9b58c, label: 'Sable' },
];

/** Prix pour passer du niveau 0 à 1, puis de 1 à 2, puis de 2 à 3. */
const PRICES: Record<UpgradeKind, readonly number[]> = {
  engine: [400, 900, 1800],
  tires: [300, 700, 1400],
  brakes: [200, 500, 1000],
};

/** Voitures à acheter. Les autres sont gratuites. */
export const CAR_PRICES: Partial<Record<CarModel, number>> = { ronin: 500, titan: 1000, monoplace: 1500, nocturne: 2000 };

/** Réglages d'apparence sans effet sur ces voitures : leur dessin est complet d'origine. */
export const FIXED_LOOKS: Partial<Record<CarModel, readonly (keyof CarSetup)[]>> = {
  monoplace: ['spoiler'],
  nocturne: ['color', 'spoiler', 'livery', 'finish', 'accent'],
};

/** Pendant les essais, toutes les voitures sont ouvertes. Remettre à false pour qu'elles s'achètent. */
export const ALL_CARS_OPEN = true;

/** Voiture gratuite ou achetée. */
export const hasBought = (save: SaveData, model: CarModel): boolean => CAR_PRICES[model] === undefined || save.unlocked.includes(`car-${model}`);

/** Voiture que le joueur peut conduire. */
export const ownsCar = (save: SaveData, model: CarModel): boolean => ALL_CARS_OPEN || hasBought(save, model);

/** Achète une voiture et la choisit. Rend une nouvelle sauvegarde, ou null si c'est impossible. */
export function buyCar(save: SaveData, model: CarModel): SaveData | null {
  const price = CAR_PRICES[model];
  if (price === undefined || hasBought(save, model) || save.money < price) return null;
  return { ...save, money: save.money - price, unlocked: [...save.unlocked, `car-${model}`], setup: { ...save.setup, model } };
}

/** Gains de la 1re à la 11e place. */
const REWARDS: readonly number[] = [500, 380, 300, 250, 220, 190, 170, 150, 135, 120, 110];

/** Gain à partir de la 12e place. */
const FINISH_REWARD = 100;

/** Prix du niveau suivant, ou null au niveau maximal (ou si le niveau est invalide). */
export function upgradePrice(kind: UpgradeKind, currentLevel: number): number | null {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return null;
  return PRICES[kind][currentLevel] ?? null;
}

/** Achète le niveau suivant. Rend une nouvelle sauvegarde, ou null si c'est impossible. */
export function buyUpgrade(save: SaveData, kind: UpgradeKind): SaveData | null {
  const level = save.setup.upgrades[kind];
  const price = upgradePrice(kind, level);
  if (price === null || save.money < price) return null;
  return {
    ...save,
    money: save.money - price,
    setup: {
      ...save.setup,
      upgrades: { ...save.setup.upgrades, [kind]: level + 1 },
    },
  };
}

/** Choix d'apparence. */
export type Look = Omit<CarSetup, 'upgrades'>;

/** Change l'apparence, gratuitement. Un champ absent garde sa valeur ; undefined remet un réglage facultatif d'origine. */
export function setAppearance(
  save: SaveData,
  change: Partial<Look>,
): SaveData {
  const { setup } = save;
  return {
    ...save,
    setup: {
      ...setup,
      ...change,
      model: change.model ?? setup.model,
      color: change.color ?? setup.color,
      wheels: change.wheels ?? setup.wheels,
      spoiler: change.spoiler ?? setup.spoiler,
      livery: change.livery ?? setup.livery,
      kit: change.kit ?? setup.kit,
      upgrades: setup.upgrades,
    },
  };
}

/** Gain pour une place à l'arrivée (1 = premier). 0 si la place est invalide. */
export function raceReward(position: number): number {
  if (!Number.isInteger(position) || position < 1) return 0;
  return REWARDS[position - 1] ?? FINISH_REWARD;
}
