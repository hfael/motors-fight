import type { BodyKit, CarModel, CarSetup, CarStats, Livery } from './types';

export const MAX_UPGRADE_LEVEL = 3;

export const DEFAULT_SETUP: CarSetup = {
  model: 'rossa',
  color: 0xe53935,
  wheels: 'classic',
  spoiler: 'none',
  livery: 'none',
  kit: 'none',
  upgrades: { engine: 0, tires: 0, brakes: 0 },
};

const MODELS: readonly CarModel[] = ['kurve', 'rossa', 'toro', 'apex', 'ronin', 'titan', 'monoplace', 'nocturne'];
const LIVERIES: readonly Livery[] = ['none', 'stripes', 'bicolor', 'racing'];
const KITS: readonly BodyKit[] = ['none', 'street', 'race'];

/** Complète un réglage ancien ou venu d'un autre joueur : un champ absent ou inconnu prend la valeur de départ. */
export function completeSetup(setup: Partial<CarSetup>): CarSetup {
  const pick = <T>(known: readonly T[], value: T | undefined, fallback: T): T => (value !== undefined && known.includes(value) ? value : fallback);
  return {
    ...DEFAULT_SETUP,
    ...setup,
    model: pick(MODELS, setup.model, DEFAULT_SETUP.model),
    livery: pick(LIVERIES, setup.livery, DEFAULT_SETUP.livery),
    kit: pick(KITS, setup.kit, DEFAULT_SETUP.kit),
    upgrades: { ...DEFAULT_SETUP.upgrades, ...setup.upgrades },
  };
}

export function computeStats(setup: CarSetup): CarStats {
  const { engine, tires, brakes } = setup.upgrades;
  return {
    // 270 km/h d'origine (une unité par seconde vaut 0,45 km/h). La tenue en virage n'en dépend pas : il faut freiner.
    maxSpeed: 600 + engine * 45,
    acceleration: 230 + engine * 28,
    braking: 350 + brakes * 60,
    grip: 0.7 + tires * 0.08,
  };
}
