import type { BodyKit, CarModel, CarSetup, CarStats, Livery, PaintFinish, RimColor, SpoilerStyle, WheelStyle } from './types';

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
const LIVERIES: readonly Livery[] = ['none', 'stripes', 'bicolor', 'racing', 'flames', 'camo'];
const KITS: readonly BodyKit[] = ['none', 'street', 'race', 'wide', 'extreme'];
export const WHEEL_STYLES: readonly WheelStyle[] = ['classic', 'sport', 'star', 'mesh', 'turbine'];
export const SPOILER_STYLES: readonly SpoilerStyle[] = ['none', 'duck', 'small', 'large', 'double'];
const FINISHES: readonly PaintFinish[] = ['gloss', 'matte', 'metal', 'pearl', 'chrome'];
const RIMS: readonly RimColor[] = ['silver', 'black', 'gold', 'white', 'red', 'body'];

/** Garde les réglages facultatifs corrects, et oublie les autres. */
function options(setup: Partial<CarSetup>): Partial<CarSetup> {
  const whole = (value: number | undefined, min: number, max: number) => (Number.isInteger(value) && value! >= min && value! <= max ? value : undefined);
  const color = (value: number | undefined) => whole(value, 0, 0xffffff);
  return {
    finish: FINISHES.find((v) => v === setup.finish),
    rim: RIMS.find((v) => v === setup.rim),
    accent: color(setup.accent),
    caliper: color(setup.caliper),
    neon: color(setup.neon),
    number: whole(setup.number, 1, 99),
  };
}

/** Complète un réglage ancien ou venu d'un autre joueur : un champ absent ou inconnu prend la valeur de départ. */
export function completeSetup(setup: Partial<CarSetup>): CarSetup {
  const pick = <T>(known: readonly T[], value: T | undefined, fallback: T): T => (value !== undefined && known.includes(value) ? value : fallback);
  return {
    ...DEFAULT_SETUP,
    ...setup,
    ...options(setup),
    model: pick(MODELS, setup.model, DEFAULT_SETUP.model),
    livery: pick(LIVERIES, setup.livery, DEFAULT_SETUP.livery),
    wheels: pick(WHEEL_STYLES, setup.wheels, DEFAULT_SETUP.wheels),
    spoiler: pick(SPOILER_STYLES, setup.spoiler, DEFAULT_SETUP.spoiler),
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
