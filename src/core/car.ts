import type { CarSetup, CarStats } from './types';

export const MAX_UPGRADE_LEVEL = 3;

export const DEFAULT_SETUP: CarSetup = {
  model: 'gt',
  color: 0xe53935,
  wheels: 'classic',
  spoiler: 'none',
  upgrades: { engine: 0, tires: 0, brakes: 0 },
};

export function computeStats(setup: CarSetup): CarStats {
  const { engine, tires, brakes } = setup.upgrades;
  return {
    maxSpeed: 420 + engine * 40,
    acceleration: 260 + engine * 35,
    braking: 420 + brakes * 70,
    grip: 0.7 + tires * 0.08,
  };
}
