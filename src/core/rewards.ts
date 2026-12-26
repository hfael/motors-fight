import { ALL_CARS_OPEN, COLORS } from './garage';
import type { BodyKit, CarSetup, Livery, SaveData } from './types';

/** Élément d'apparence gagné sur un circuit. `id` est la valeur gardée dans SaveData.unlocked. */
export type Reward =
  | { id: string; label: string; kind: 'color'; value: number }
  | { id: string; label: string; kind: 'livery'; value: Livery }
  | { id: string; label: string; kind: 'kit'; value: BodyKit };

/** Récompenses de chaque circuit : une pour un podium, une pour une victoire. */
export const TRACK_REWARDS: Record<string, { podium: Reward; win: Reward }> = {
  littoral: {
    podium: { id: 'livery-stripes', label: 'Livrée à bandes', kind: 'livery', value: 'stripes' },
    win: { id: 'color-turquoise', label: 'Turquoise', kind: 'color', value: 0x14b8a6 },
  },
  'zone-industrielle': {
    podium: { id: 'color-graphite', label: 'Graphite', kind: 'color', value: 0x5b6470 },
    win: { id: 'kit-street', label: 'Kit route : lame avant et bas de caisse', kind: 'kit', value: 'street' },
  },
  provence: {
    podium: { id: 'livery-bicolor', label: 'Livrée bicolore', kind: 'livery', value: 'bicolor' },
    win: { id: 'livery-racing', label: 'Livrée course', kind: 'livery', value: 'racing' },
  },
  montagne: {
    podium: { id: 'color-gold', label: 'Or', kind: 'color', value: 0xd4a017 },
    win: { id: 'kit-race', label: "Kit course : ailettes et prise d'air de toit", kind: 'kit', value: 'race' },
  },
  desert: {
    podium: { id: 'color-terracotta', label: 'Terre cuite', kind: 'color', value: 0xb5532d },
    win: { id: 'color-champagne', label: 'Champagne', kind: 'color', value: 0xe6cf9e },
  },
  metropole: {
    podium: { id: 'color-ultraviolet', label: 'Ultraviolet', kind: 'color', value: 0x5a2be0 },
    win: { id: 'color-neon', label: 'Vert néon', kind: 'color', value: 0x3dff6e },
  },
  foret: {
    podium: { id: 'color-chestnut', label: 'Châtaigne', kind: 'color', value: 0x6b3a22 },
    win: { id: 'color-emerald', label: 'Émeraude', kind: 'color', value: 0x0f7a4f },
  },
};

export const REWARDS: Reward[] = Object.values(TRACK_REWARDS).flatMap(({ podium, win }) => [podium, win]);

/** Débloque ce que mérite une place à l'arrivée. `gained` ne contient que les nouveautés. */
export function unlockRewards(save: SaveData, trackId: string, position: number): { save: SaveData; gained: Reward[] } {
  const track = Object.hasOwn(TRACK_REWARDS, trackId) ? TRACK_REWARDS[trackId] : undefined;
  if (!track || !Number.isInteger(position) || position < 1) return { save, gained: [] };
  const earned = [...(position <= 3 ? [track.podium] : []), ...(position === 1 ? [track.win] : [])];
  const gained = earned.filter((r) => !save.unlocked.includes(r.id));
  if (gained.length === 0) return { save, gained };
  return { save: { ...save, unlocked: [...save.unlocked, ...gained.map((r) => r.id)] }, gained };
}

/** Vrai si le joueur peut utiliser cette valeur : elle est libre, ou déjà gagnée. */
export function isUnlocked(save: SaveData, kind: Reward['kind'], value: Reward['value']): boolean {
  const reward = REWARDS.find((r) => r.kind === kind && r.value === value);
  if (reward) return save.unlocked.includes(reward.id);
  // Une livrée ou un kit qui ne se gagne sur aucun circuit est libre.
  return kind === 'color' ? COLORS.some((c) => c.value === value) : true;
}

/** Comme isUnlocked, mais tout est ouvert pendant les essais. */
export const canUse = (save: SaveData, kind: Reward['kind'], value: Reward['value']): boolean => ALL_CARS_OPEN || isUnlocked(save, kind, value);

/** Pose un élément gagné sur la voiture, ou null s'il n'est pas débloqué. */
export function applyReward(save: SaveData, reward: Reward): SaveData | null {
  if (!save.unlocked.includes(reward.id)) return null;
  const change: Partial<CarSetup> = { [reward.kind]: reward.value };
  return { ...save, setup: { ...save.setup, ...change } };
}
